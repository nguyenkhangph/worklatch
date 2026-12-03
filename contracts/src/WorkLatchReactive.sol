// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";

/// @title WorkLatchReactive
/// @notice The automation half of WorkLatch, deployed on Reactive Lasna (chain 5318007).
///
///         It mirrors every funded job of one WorkLatchEscrow and decides, on its own, when to
///         send the `release` / `refund` callbacks:
///
///           JobFunded            -> watch: refund the client at `deliverDeadline`
///           DeliverableSubmitted -> watch: pay the freelancer at `reviewDeadline`
///           JobApproved          -> request `release` now
///           RevisionRequested    -> watch: refund the client at the new `deliverDeadline`
///           JobDisputed          -> stop watching (auto-pay blocked)
///           JobReleased/Refunded -> settlement confirmed, stop watching
///
///         A deadline passing emits no event, so the contract also listens to the Lasna Cron
///         heartbeat. It subscribes to Cron only while at least one job is pending and
///         unsubscribes when the last one settles, so an idle WorkLatch costs nothing.
///
///         A job stays pending until the escrow confirms settlement. If a callback is ignored
///         (clock skew between chains) or fails, the next Cron tick after `retryDelay` asks
///         again, up to `MAX_ATTEMPTS`.
contract WorkLatchReactive is AbstractReactive {
    // ----------------------------------------------------------------- consts

    /// @notice Cron events are emitted by the legacy system address on Lasna.
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;

    uint256 public constant CRON1_TOPIC = 0xf02d6ea5c22a71cffe930a4523fcb4f129be6c804db50e4202fb4e0b07ccb514;
    uint256 public constant CRON10_TOPIC = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;
    uint256 public constant CRON100_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    uint256 public constant CRON1000_TOPIC = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;

    uint256 public constant JOB_FUNDED_TOPIC = uint256(keccak256("JobFunded(uint256,address,address,uint256,uint64)"));
    uint256 public constant SUBMITTED_TOPIC = uint256(keccak256("DeliverableSubmitted(uint256,bytes32,uint64,string)"));
    uint256 public constant APPROVED_TOPIC = uint256(keccak256("JobApproved(uint256)"));
    uint256 public constant DISPUTED_TOPIC = uint256(keccak256("JobDisputed(uint256,string)"));
    uint256 public constant RELEASED_TOPIC = uint256(keccak256("JobReleased(uint256,address,uint256,uint256,uint8)"));
    uint256 public constant REFUNDED_TOPIC = uint256(keccak256("JobRefunded(uint256,address,uint256,bool)"));
    uint256 public constant REVISION_TOPIC = uint256(keccak256("RevisionRequested(uint256,uint8,uint64,string)"));

    /// @notice Gas for the whole destination tx. The callback proxy keeps ~240k of it for
    ///         itself (observed on Sepolia: 300k left only ~57k for release()), so 1M.
    uint64 public constant CALLBACK_GAS_LIMIT = 1_000_000;
    /// @notice Upper bound of callbacks requested per Cron tick (keeps react() gas bounded).
    uint256 public constant MAX_PER_TICK = 8;
    uint8 public constant MAX_ATTEMPTS = 10;

    // ------------------------------------------------------------------ types

    enum Action {
        None,
        Refund, // client funded, waiting for delivery
        Release // submitted (wait for review deadline) or approved (now)
    }

    struct Watch {
        Action action;
        uint8 attempts;
        uint64 dueAt; // unix time on which the action becomes valid
        uint64 nextAttemptAt; // earliest time for the next (re)try
        uint256 triggerTx; // origin tx hash that armed the current action
    }

    // ----------------------------------------------------------------- events

    event Watching(uint256 indexed jobId, Action action, uint64 dueAt, uint256 originTx);
    event Unwatched(uint256 indexed jobId, string reason, uint256 originTx);
    /// @notice Emitted inside the react() tx that asked for a callback. The UI reads this
    ///         to show the Lasna react() tx next to the origin and destination txs.
    event CallbackRequested(
        uint256 indexed jobId, Action indexed action, uint8 attempt, uint256 triggerTx, uint256 reactOriginTx
    );
    event GaveUp(uint256 indexed jobId, Action action);
    event CronSubscribed(uint256 topic);
    event CronUnsubscribed(uint256 topic);

    error OnlyOwner();

    // -------------------------------------------------------------- immutables

    address public immutable owner;
    uint256 public immutable destChainId;
    address public immutable escrow;
    uint256 public immutable cronTopic;
    uint64 public immutable retryDelay;

    // ------------------------------------------------------------------ state

    mapping(uint256 => Watch) public watches;
    uint256[] internal _pending;
    mapping(uint256 => uint256) internal _pendingIndex; // jobId => index + 1
    bool public cronActive;
    uint256 public callbacksRequested;
    uint256 public lastTickAt;

    // ------------------------------------------------------------ constructor

    /// @param destChainId_ Chain of the escrow (84532 for Base Sepolia).
    /// @param escrow_ WorkLatchEscrow address on that chain.
    /// @param cronTopic_ Heartbeat, e.g. CRON10_TOPIC (~10 s) for the demo.
    /// @param retryDelay_ Seconds between retries for the same job.
    constructor(uint256 destChainId_, address escrow_, uint256 cronTopic_, uint64 retryDelay_) payable {
        owner = msg.sender;
        destChainId = destChainId_;
        escrow = escrow_;
        cronTopic = cronTopic_;
        retryDelay = retryDelay_;

        _subscribeEscrow(JOB_FUNDED_TOPIC);
        _subscribeEscrow(SUBMITTED_TOPIC);
        _subscribeEscrow(APPROVED_TOPIC);
        _subscribeEscrow(DISPUTED_TOPIC);
        _subscribeEscrow(RELEASED_TOPIC);
        _subscribeEscrow(REFUNDED_TOPIC);
        _subscribeEscrow(REVISION_TOPIC);
    }

    // ---------------------------------------------------------------- react

    /// @notice Entry point for every subscribed log. Never reverts on unrelated input
    ///         (a reverting react() is still billed).
    function react(LogRecord calldata log_) external onlySystem {
        if (log_.topic0 == cronTopic) {
            if (log_.chainId == block.chainid) _onTick(log_.txHash);
            return;
        }
        if (log_.chainId != destChainId || log_.contractAddress != escrow) return;

        uint256 jobId = log_.topic1;
        uint256 t0 = log_.topic0;

        if (t0 == JOB_FUNDED_TOPIC) {
            (, uint64 deliverDeadline) = abi.decode(log_.data, (uint256, uint64));
            _watch(jobId, Action.Refund, deliverDeadline, log_.txHash);
        } else if (t0 == SUBMITTED_TOPIC) {
            (uint64 reviewDeadline,) = abi.decode(log_.data, (uint64, string));
            _watch(jobId, Action.Release, reviewDeadline, log_.txHash);
        } else if (t0 == REVISION_TOPIC) {
            (, uint64 deliverDeadline,) = abi.decode(log_.data, (uint8, uint64, string));
            _watch(jobId, Action.Refund, deliverDeadline, log_.txHash);
        } else if (t0 == APPROVED_TOPIC) {
            _watch(jobId, Action.Release, 0, log_.txHash);
            _request(jobId, log_.txHash);
        } else if (t0 == DISPUTED_TOPIC) {
            _unwatch(jobId, "disputed", log_.txHash);
        } else if (t0 == RELEASED_TOPIC) {
            _unwatch(jobId, "released", log_.txHash);
        } else if (t0 == REFUNDED_TOPIC) {
            _unwatch(jobId, "refunded", log_.txHash);
        }
    }

    // ------------------------------------------------------------- owner ops

    /// @notice Settles debt from this contract's balance (anyone may call).
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Re-sync the Cron subscription with the pending list (recovery only).
    function syncCron() external {
        if (msg.sender != owner) revert OnlyOwner();
        if (_pending.length > 0 && !cronActive) _cronOn();
        if (_pending.length == 0 && cronActive) _cronOff();
    }

    /// @notice Withdraw leftover lREACT.
    function withdraw(uint256 amount) external {
        if (msg.sender != owner) revert OnlyOwner();
        _pay(payable(owner), amount);
    }

    // ----------------------------------------------------------------- views

    function pendingJobs() external view returns (uint256[] memory) {
        return _pending;
    }

    function pendingCount() external view returns (uint256) {
        return _pending.length;
    }

    function debt() external view returns (uint256) {
        return SYSTEM.debt(address(this));
    }

    // -------------------------------------------------------------- internals

    function _onTick(uint256 tickTx) internal {
        lastTickAt = block.timestamp;
        uint256 sent;
        uint256 i;
        while (i < _pending.length && sent < MAX_PER_TICK) {
            uint256 jobId = _pending[i];
            Watch storage w = watches[jobId];
            if (block.timestamp >= w.dueAt && block.timestamp >= w.nextAttemptAt) {
                if (w.attempts >= MAX_ATTEMPTS) {
                    emit GaveUp(jobId, w.action);
                    _unwatch(jobId, "gave-up", tickTx); // swap-remove: re-check index i
                    continue;
                }
                _request(jobId, tickTx);
                sent++;
            }
            i++;
        }
    }

    function _watch(uint256 jobId, Action action, uint64 dueAt, uint256 originTx) internal {
        Watch storage w = watches[jobId];
        w.action = action;
        w.dueAt = dueAt;
        w.attempts = 0;
        w.nextAttemptAt = 0;
        w.triggerTx = originTx;
        if (_pendingIndex[jobId] == 0) {
            _pending.push(jobId);
            _pendingIndex[jobId] = _pending.length;
            if (!cronActive) _cronOn();
        }
        emit Watching(jobId, action, dueAt, originTx);
    }

    function _unwatch(uint256 jobId, string memory reason, uint256 originTx) internal {
        uint256 idx = _pendingIndex[jobId];
        if (idx != 0) {
            uint256 last = _pending[_pending.length - 1];
            _pending[idx - 1] = last;
            _pendingIndex[last] = idx;
            _pending.pop();
            delete _pendingIndex[jobId];
        }
        delete watches[jobId];
        emit Unwatched(jobId, reason, originTx);
        if (_pending.length == 0 && cronActive) _cronOff();
    }

    function _request(uint256 jobId, uint256 reactOriginTx) internal {
        Watch storage w = watches[jobId];
        w.attempts += 1;
        w.nextAttemptAt = uint64(block.timestamp) + retryDelay;
        callbacksRequested++;

        bytes memory payload = w.action == Action.Refund
            ? abi.encodeWithSignature("refund(address,uint256)", address(0), jobId)
            : abi.encodeWithSignature("release(address,uint256)", address(0), jobId);

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destChainId, recipient: escrow, gasLimit: CALLBACK_GAS_LIMIT, payload: payload
            })
        );
        emit CallbackRequested(jobId, w.action, w.attempts, w.triggerTx, reactOriginTx);
    }

    function _subscribeEscrow(uint256 topic0) internal {
        SYSTEM.subscribe(destChainId, escrow, topic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _cronOn() internal {
        cronActive = true;
        SYSTEM.subscribe(block.chainid, CRON_EMITTER, cronTopic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit CronSubscribed(cronTopic);
    }

    function _cronOff() internal {
        cronActive = false;
        SYSTEM.unsubscribe(block.chainid, CRON_EMITTER, cronTopic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit CronUnsubscribed(cronTopic);
    }
}
