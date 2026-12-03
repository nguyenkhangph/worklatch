// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayer } from "@reactive/src/interfaces/IPayer.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";

/// @title WorkLatchEscrow
/// @notice Job escrow that settles itself. A freelancer creates a job and shares one link.
///         The client funds it once. After that, every outcome is executed by Reactive Network
///         callbacks, with no bot, keeper or server:
///
///           1. Client approves            -> Reactive pays the freelancer right away.
///           2. Client disputes in window  -> auto-pay is blocked, funds stay locked (no arbiter).
///           3. Client stays silent        -> review window ends, Reactive pays the freelancer.
///           4. Freelancer misses deadline -> Reactive refunds the client.
///
///         Lives on the destination chain (Base Sepolia by default). The callback entry points
///         (`release`, `refund`) never trust the automation blindly: they check the callback
///         proxy, the reactive sender, `block.timestamp` and the job status themselves.
///         v3: a job is paid in native ETH or in one ERC-20 (USDC), chosen by the freelancer
///         at creation (`createJobWithToken`). Events keep their v2 shape, so the same reactive
///         contract drives both kinds of job.
/// @dev    Timing uses `block.timestamp` only (Base Sepolia has 200 ms blocks, so block numbers
///         are useless as a clock). Escrowed ETH and the callback gas budget share one ETH
///         balance, so `pay()` may only spend `balance - totalLocked - totalOwed`: callback
///         fees can never eat a client's escrow. Token escrow is tracked per token in
///         `lockedToken` and never touches the gas budget.
contract WorkLatchEscrow is IPayer {
    // ------------------------------------------------------------------ types

    enum Status {
        None, // 0  job does not exist
        Open, // 1  created by freelancer, waiting for client funds
        Funded, // 2  client paid, delivery clock running
        Submitted, // 3  work submitted, review clock running
        Approved, // 4  client approved, waiting for the Reactive release callback
        Disputed, // 5  client disputed, auto-pay blocked, funds locked
        Released, // 6  freelancer paid (terminal)
        Refunded, // 7  client refunded (terminal)
        Cancelled // 8  freelancer cancelled before funding (terminal)
    }

    enum ReleaseReason {
        Approved, // client approved, executed by Reactive callback
        ReviewExpired, // client silent until review deadline, executed by Reactive callback
        ClientConceded, // client withdrew its dispute and released
        Fallback, // permissionless fallback long after the deadline (Reactive was down)
        Split // dispute closed by a split both sides agreed to
    }

    struct Job {
        address freelancer;
        address client; // address(0) until funded when the job is open to anyone
        uint256 amount; // wei
        uint64 deliverWindow; // seconds the freelancer has after funding
        uint64 reviewWindow; // seconds the client has after submission
        uint64 deliverDeadline; // unix time, set on funding
        uint64 reviewDeadline; // unix time, set on submission
        Status status;
        bytes32 termsHash; // keccak256 of the terms text shown in the job link
        bytes32 workHash; // keccak256 of the delivered file (or link), set on submission
    }

    // ----------------------------------------------------------------- events

    event JobCreated(
        uint256 indexed jobId,
        address indexed freelancer,
        address indexed client,
        uint256 amount,
        uint64 deliverWindow,
        uint64 reviewWindow,
        bytes32 termsHash,
        string terms
    );
    event JobCancelled(uint256 indexed jobId);
    /// @dev Reactive subscribes to this one. `deliverDeadline` is in the data.
    event JobFunded(
        uint256 indexed jobId, address indexed client, address indexed freelancer, uint256 amount, uint64 deliverDeadline
    );
    /// @dev Reactive subscribes to this one. `reviewDeadline` is in the data.
    event DeliverableSubmitted(uint256 indexed jobId, bytes32 indexed workHash, uint64 reviewDeadline, string workURI);
    /// @dev Reactive subscribes to this one and requests an immediate release.
    event JobApproved(uint256 indexed jobId);
    /// @dev Reactive subscribes to this one and stops watching the job.
    event JobDisputed(uint256 indexed jobId, string reason);
    /// @notice Client asked for changes. The job goes back to Funded with a fresh delivery
    ///         deadline; Reactive re-arms the refund timer from this event.
    event RevisionRequested(uint256 indexed jobId, uint8 revision, uint64 deliverDeadline, string note);
    event SplitProposed(uint256 indexed jobId, address indexed by, uint16 freelancerBps);
    event JobSplit(uint256 indexed jobId, uint16 freelancerBps, uint256 toFreelancer, uint256 toClient, uint256 fee);
    /// @dev Reactive subscribes to this one as the settlement confirmation.
    event JobReleased(
        uint256 indexed jobId, address indexed freelancer, uint256 payout, uint256 fee, ReleaseReason reason
    );
    /// @dev Reactive subscribes to this one as the settlement confirmation.
    event JobRefunded(uint256 indexed jobId, address indexed client, uint256 amount, bool viaReactive);
    /// @notice A callback arrived but the job was not settleable (too early, disputed, already paid).
    event CallbackIgnored(uint256 indexed jobId, Status status, uint64 nowTs);
    event GasFunded(address indexed from, uint256 amount);
    event ReactiveSet(address indexed reactive);
    event PaymentDeferred(address indexed to, uint256 amount);
    /// @notice v3: the job is paid in `token` (emitted right before JobCreated). Jobs
    ///         without this event are paid in native ETH.
    event JobToken(uint256 indexed jobId, address indexed token);
    event TokenPaymentDeferred(address indexed token, address indexed to, uint256 amount);

    // ----------------------------------------------------------------- errors

    error NotAuthorized();
    error BadStatus(Status current);
    error BadParams();
    error WrongAmount(uint256 expected, uint256 got);
    error TooLate();
    error TooEarly();
    error InsufficientGasBudget(uint256 required, uint256 available);
    error TransferFailed();
    error Reentrancy();

    // -------------------------------------------------------------- constants

    uint16 public constant MAX_FEE_BPS = 1_000; // 10 %
    uint64 public constant MAX_WINDOW = 365 days;
    uint8 public constant MAX_REVISIONS = 2;

    // -------------------------------------------------------------- immutables

    /// @notice Reactive callback proxy on this chain (Base Sepolia: 0x476F44b1...3585).
    address public immutable callbackProxy;
    /// @notice Deployer, only allowed to wire the reactive contract once.
    address public immutable deployer;
    /// @notice Platform / partner fee taken from the freelancer payout on release.
    uint16 public immutable feeBps;
    address public immutable feeRecipient;
    /// @notice Smallest review window a job may use (60 s for the demo deployment).
    uint64 public immutable minReviewWindow;
    /// @notice Delay after a deadline before anyone may settle without Reactive.
    uint64 public immutable fallbackDelay;

    // ------------------------------------------------------------------ state

    /// @notice The WorkLatchReactive contract on Lasna whose callbacks are accepted.
    address public reactive;
    uint256 public nextJobId = 1;
    /// @notice Sum of all escrowed (not yet settled) job amounts.
    uint256 public totalLocked;
    /// @notice Payouts that could not be pushed (recipient reverted), claimable with `withdraw()`.
    mapping(address => uint256) public owed;
    uint256 public totalOwed;
    mapping(uint256 => Job) internal _jobs;
    /// @notice Revisions the client has used on a job (at most MAX_REVISIONS).
    mapping(uint256 => uint8) public revisionsUsed;
    /// @notice Open split offer on a disputed job: who proposed it and the freelancer's share in bps.
    mapping(uint256 => address) public splitProposer;
    mapping(uint256 => uint16) public splitBps;
    /// @notice v3: ERC-20 the job is paid in, address(0) for native ETH.
    mapping(uint256 => address) public jobToken;
    /// @notice v3: sum of escrowed, unsettled amounts per ERC-20.
    mapping(address => uint256) public lockedToken;
    /// @notice v3: token payouts that could not be pushed, claimable with `withdrawToken()`.
    mapping(address => mapping(address => uint256)) public owedToken;
    mapping(address => uint256) public totalOwedToken;

    uint256 private _lock = 1;

    // --------------------------------------------------------------- modifiers

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @dev Both checks the Reactive docs require: the call comes through the callback proxy,
    ///      and the proxy-injected first argument is our reactive contract.
    modifier onlyReactiveCallback(address rvmSender) {
        if (msg.sender != callbackProxy || rvmSender != reactive || reactive == address(0)) revert NotAuthorized();
        _;
    }

    // ------------------------------------------------------------ constructor

    constructor(
        address callbackProxy_,
        uint16 feeBps_,
        address feeRecipient_,
        uint64 minReviewWindow_,
        uint64 fallbackDelay_
    ) payable {
        if (callbackProxy_ == address(0) || feeBps_ > MAX_FEE_BPS) revert BadParams();
        if (feeBps_ > 0 && feeRecipient_ == address(0)) revert BadParams();
        callbackProxy = callbackProxy_;
        deployer = msg.sender;
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        minReviewWindow = minReviewWindow_;
        fallbackDelay = fallbackDelay_;
        if (msg.value > 0) emit GasFunded(msg.sender, msg.value);
    }

    /// @notice One-time wiring to the reactive contract (it is deployed on Lasna after this one).
    function setReactive(address reactive_) external {
        if (msg.sender != deployer || reactive != address(0) || reactive_ == address(0)) revert NotAuthorized();
        reactive = reactive_;
        emit ReactiveSet(reactive_);
    }

    // ------------------------------------------------------------ freelancer

    /// @notice Freelancer creates a job. Share `?job=<id>` with the client.
    /// @param client_ Client address, or address(0) to let whoever opens the link fund it.
    /// @param terms Human-readable scope / acceptance criteria shown to the client.
    function createJob(address client_, uint256 amount, uint64 deliverWindow, uint64 reviewWindow, string calldata terms)
        external
        returns (uint256 jobId)
    {
        return _create(client_, address(0), amount, deliverWindow, reviewWindow, terms);
    }

    /// @notice Same as `createJob`, paid in an ERC-20 (e.g. USDC) instead of ETH.
    ///         The client approves the escrow for `amount` and then calls `fund`.
    function createJobWithToken(
        address client_,
        address token,
        uint256 amount,
        uint64 deliverWindow,
        uint64 reviewWindow,
        string calldata terms
    ) external returns (uint256 jobId) {
        if (token == address(0) || token.code.length == 0) revert BadParams();
        return _create(client_, token, amount, deliverWindow, reviewWindow, terms);
    }

    function _create(
        address client_,
        address token,
        uint256 amount,
        uint64 deliverWindow,
        uint64 reviewWindow,
        string calldata terms
    ) internal returns (uint256 jobId) {
        if (amount == 0 || deliverWindow == 0 || deliverWindow > MAX_WINDOW) revert BadParams();
        if (reviewWindow < minReviewWindow || reviewWindow > MAX_WINDOW) revert BadParams();
        if (client_ == msg.sender) revert BadParams();

        jobId = nextJobId++;
        bytes32 termsHash = keccak256(bytes(terms));
        _jobs[jobId] = Job({
            freelancer: msg.sender,
            client: client_,
            amount: amount,
            deliverWindow: deliverWindow,
            reviewWindow: reviewWindow,
            deliverDeadline: 0,
            reviewDeadline: 0,
            status: Status.Open,
            termsHash: termsHash,
            workHash: bytes32(0)
        });
        if (token != address(0)) {
            jobToken[jobId] = token;
            emit JobToken(jobId, token);
        }
        emit JobCreated(jobId, msg.sender, client_, amount, deliverWindow, reviewWindow, termsHash, terms);
    }

    /// @notice Freelancer withdraws an unfunded job.
    function cancel(uint256 jobId) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.freelancer) revert NotAuthorized();
        if (j.status != Status.Open) revert BadStatus(j.status);
        j.status = Status.Cancelled;
        emit JobCancelled(jobId);
    }

    /// @notice Freelancer submits the deliverable before the deadline.
    /// @param workHash keccak256 of the delivered file bytes (or of the link text). The client
    ///        can re-hash what they received in the UI and compare.
    function submit(uint256 jobId, bytes32 workHash, string calldata workURI) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.freelancer) revert NotAuthorized();
        if (j.status != Status.Funded) revert BadStatus(j.status);
        if (block.timestamp >= j.deliverDeadline) revert TooLate();
        if (workHash == bytes32(0)) revert BadParams();

        uint64 reviewDeadline = uint64(block.timestamp) + j.reviewWindow;
        j.workHash = workHash;
        j.reviewDeadline = reviewDeadline;
        j.status = Status.Submitted;
        emit DeliverableSubmitted(jobId, workHash, reviewDeadline, workURI);
    }

    /// @notice In a dispute the freelancer may give up and refund the client.
    function refundDisputed(uint256 jobId) external nonReentrant {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.freelancer) revert NotAuthorized();
        if (j.status != Status.Disputed) revert BadStatus(j.status);
        _refund(jobId, j, false);
    }

    // ---------------------------------------------------------------- client

    /// @notice Client funds the job once. The delivery clock starts now.
    ///         ETH job: send exactly `amount`. Token job: approve `amount` first, send no ETH.
    function fund(uint256 jobId) external payable nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Open) revert BadStatus(j.status);
        if (j.client != address(0) && msg.sender != j.client) revert NotAuthorized();
        if (msg.sender == j.freelancer) revert NotAuthorized();
        uint256 amount = j.amount;
        address token = jobToken[jobId];

        uint64 deliverDeadline = uint64(block.timestamp) + j.deliverWindow;
        j.client = msg.sender;
        j.deliverDeadline = deliverDeadline;
        j.status = Status.Funded;

        if (token == address(0)) {
            if (msg.value != amount) revert WrongAmount(amount, msg.value);
            totalLocked += amount;
        } else {
            if (msg.value != 0) revert WrongAmount(0, msg.value);
            uint256 before = _balanceOf(token);
            (bool ok, bytes memory ret) =
                token.call(abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)); // transferFrom
            if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
            uint256 got = _balanceOf(token) - before;
            if (got != amount) revert WrongAmount(amount, got); // fee-on-transfer tokens are refused
            lockedToken[token] += amount;
        }
        emit JobFunded(jobId, msg.sender, j.freelancer, amount, deliverDeadline);
    }

    /// @notice Client accepts the work. Reactive sees the event and pays the freelancer.
    function approve(uint256 jobId) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client) revert NotAuthorized();
        if (j.status != Status.Submitted) revert BadStatus(j.status);
        j.status = Status.Approved;
        emit JobApproved(jobId);
    }

    /// @notice Client blocks the automatic payout during the review window.
    /// @dev There is no arbitration: funds stay locked until the two sides agree
    ///      (`proposeSplit` + `acceptSplit`) or one side concedes
    ///      (`releaseDisputed` by the client or `refundDisputed` by the freelancer).
    function dispute(uint256 jobId, string calldata reason) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client) revert NotAuthorized();
        if (j.status != Status.Submitted) revert BadStatus(j.status);
        if (block.timestamp >= j.reviewDeadline) revert TooLate();
        j.status = Status.Disputed;
        emit JobDisputed(jobId, reason);
    }

    /// @notice Client asks for changes instead of disputing. Allowed inside the review window,
    ///         at most MAX_REVISIONS times. The job returns to Funded with a fresh delivery
    ///         deadline (now + deliverWindow); funds stay in escrow and the usual rules apply:
    ///         resubmit and the review clock starts again, miss it and the client is refunded.
    function requestRevision(uint256 jobId, string calldata note) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client) revert NotAuthorized();
        if (j.status != Status.Submitted) revert BadStatus(j.status);
        if (block.timestamp >= j.reviewDeadline) revert TooLate();
        uint8 used = revisionsUsed[jobId];
        if (used >= MAX_REVISIONS) revert BadParams();

        revisionsUsed[jobId] = used + 1;
        uint64 deliverDeadline = uint64(block.timestamp) + j.deliverWindow;
        j.deliverDeadline = deliverDeadline;
        j.reviewDeadline = 0;
        j.workHash = bytes32(0);
        j.status = Status.Funded;
        emit RevisionRequested(jobId, used + 1, deliverDeadline, note);
    }

    /// @notice Either side of a dispute offers a split: `freelancerBps` of the amount to the
    ///         freelancer (fee applies to that part only), the rest back to the client.
    ///         A new offer replaces the previous one.
    function proposeSplit(uint256 jobId, uint16 freelancerBps) external {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client && msg.sender != j.freelancer) revert NotAuthorized();
        if (j.status != Status.Disputed) revert BadStatus(j.status);
        if (freelancerBps > 10_000) revert BadParams();
        splitProposer[jobId] = msg.sender;
        splitBps[jobId] = freelancerBps;
        emit SplitProposed(jobId, msg.sender, freelancerBps);
    }

    /// @notice The other side accepts the open offer. `freelancerBps` must match it, so an
    ///         offer changed in the same block cannot be accepted by surprise.
    function acceptSplit(uint256 jobId, uint16 freelancerBps) external nonReentrant {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client && msg.sender != j.freelancer) revert NotAuthorized();
        if (j.status != Status.Disputed) revert BadStatus(j.status);
        address by = splitProposer[jobId];
        if (by == address(0) || by == msg.sender || splitBps[jobId] != freelancerBps) revert BadParams();

        uint256 amount = j.amount;
        address token = jobToken[jobId];
        j.status = Status.Released;
        _unlock(token, amount);
        delete splitProposer[jobId];
        delete splitBps[jobId];

        uint256 gross = (amount * freelancerBps) / 10_000;
        uint256 fee = (gross * feeBps) / 10_000;
        uint256 toClient = amount - gross;
        if (gross - fee > 0) _payOut(token, j.freelancer, gross - fee);
        if (fee > 0) _payOut(token, feeRecipient, fee);
        if (toClient > 0) _payOut(token, j.client, toClient);
        emit JobSplit(jobId, freelancerBps, gross - fee, toClient, fee);
        emit JobReleased(jobId, j.freelancer, gross - fee, fee, ReleaseReason.Split);
    }

    /// @notice In a dispute the client may change its mind and pay the freelancer.
    function releaseDisputed(uint256 jobId) external nonReentrant {
        Job storage j = _jobs[jobId];
        if (msg.sender != j.client) revert NotAuthorized();
        if (j.status != Status.Disputed) revert BadStatus(j.status);
        _release(jobId, j, ReleaseReason.ClientConceded);
    }

    // ------------------------------------------------------- reactive callbacks

    /// @notice Reactive callback: pay the freelancer if the job is approved, or submitted and
    ///         past its review deadline. Anything else is ignored (never reverts on timing),
    ///         so a duplicate or early callback is harmless.
    /// @param rvmSender Overwritten by the callback proxy with the requesting reactive contract.
    function release(address rvmSender, uint256 jobId) external onlyReactiveCallback(rvmSender) nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status == Status.Approved) {
            _release(jobId, j, ReleaseReason.Approved);
        } else if (j.status == Status.Submitted && block.timestamp >= j.reviewDeadline) {
            _release(jobId, j, ReleaseReason.ReviewExpired);
        } else {
            emit CallbackIgnored(jobId, j.status, uint64(block.timestamp));
        }
    }

    /// @notice Reactive callback: refund the client if nothing was submitted by the deadline.
    function refund(address rvmSender, uint256 jobId) external onlyReactiveCallback(rvmSender) nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status == Status.Funded && block.timestamp >= j.deliverDeadline) {
            _refund(jobId, j, true);
        } else {
            emit CallbackIgnored(jobId, j.status, uint64(block.timestamp));
        }
    }

    /// @notice Safety net only. If Reactive is down for `fallbackDelay` after a deadline,
    ///         anyone may apply the same rule by hand. In normal operation nobody calls this.
    function fallbackSettle(uint256 jobId) external nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status == Status.Approved) {
            if (block.timestamp < uint256(j.reviewDeadline) + fallbackDelay) revert TooEarly();
            _release(jobId, j, ReleaseReason.Fallback);
        } else if (j.status == Status.Submitted) {
            if (block.timestamp < uint256(j.reviewDeadline) + fallbackDelay) revert TooEarly();
            _release(jobId, j, ReleaseReason.Fallback);
        } else if (j.status == Status.Funded) {
            if (block.timestamp < uint256(j.deliverDeadline) + fallbackDelay) revert TooEarly();
            _refund(jobId, j, false);
        } else {
            revert BadStatus(j.status);
        }
    }

    // ------------------------------------------------------------ gas budget

    /// @inheritdoc IPayer
    /// @dev Called by the callback proxy to collect callback fees. Only the gas budget
    ///      (balance not owed to any job or recipient) can be spent.
    function pay(uint256 amount) external override {
        if (msg.sender != callbackProxy) revert NotAuthorized();
        _payProxy(amount);
    }

    /// @notice Settle any outstanding callback debt from the gas budget.
    function coverDebt() external {
        _payProxy(IPayable(payable(callbackProxy)).debt(address(this)));
    }

    /// @inheritdoc IPayer
    /// @dev Plain ETH sent here tops up the callback gas budget (never escrow).
    receive() external payable override {
        emit GasFunded(msg.sender, msg.value);
    }

    /// @notice Pull a payout that could not be pushed.
    function withdraw() external nonReentrant {
        uint256 amt = owed[msg.sender];
        if (amt == 0) revert BadParams();
        owed[msg.sender] = 0;
        totalOwed -= amt;
        (bool ok,) = payable(msg.sender).call{ value: amt }("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Pull a token payout that could not be pushed.
    function withdrawToken(address token) external nonReentrant {
        uint256 amt = owedToken[token][msg.sender];
        if (amt == 0) revert BadParams();
        owedToken[token][msg.sender] = 0;
        totalOwedToken[token] -= amt;
        if (!_tokenTransfer(token, msg.sender, amt)) revert TransferFailed();
    }

    // ----------------------------------------------------------------- views

    function getJob(uint256 jobId) external view returns (Job memory) {
        return _jobs[jobId];
    }

    /// @notice ETH available for callback fees.
    function gasBudget() public view returns (uint256) {
        uint256 reserved = totalLocked + totalOwed;
        uint256 bal = address(this).balance;
        return bal > reserved ? bal - reserved : 0;
    }

    /// @notice Callback debt owed to the proxy. If > 0, callbacks to this contract stop.
    function debt() external view returns (uint256) {
        return IPayable(payable(callbackProxy)).debt(address(this));
    }

    // -------------------------------------------------------------- internals

    function _release(uint256 jobId, Job storage j, ReleaseReason reason) internal {
        uint256 amount = j.amount;
        address token = jobToken[jobId];
        j.status = Status.Released;
        _unlock(token, amount);

        uint256 fee = (amount * feeBps) / 10_000;
        uint256 payout = amount - fee;
        _payOut(token, j.freelancer, payout);
        if (fee > 0) _payOut(token, feeRecipient, fee);
        emit JobReleased(jobId, j.freelancer, payout, fee, reason);
    }

    function _refund(uint256 jobId, Job storage j, bool viaReactive) internal {
        uint256 amount = j.amount;
        address token = jobToken[jobId];
        j.status = Status.Refunded;
        _unlock(token, amount);
        _payOut(token, j.client, amount);
        emit JobRefunded(jobId, j.client, amount, viaReactive);
    }

    function _unlock(address token, uint256 amount) internal {
        if (token == address(0)) totalLocked -= amount;
        else lockedToken[token] -= amount;
    }

    function _payOut(address token, address to, uint256 amount) internal {
        if (token == address(0)) {
            _send(to, amount);
        } else if (!_tokenTransfer(token, to, amount)) {
            // e.g. a USDC-blacklisted recipient: credit instead so the callback never gets stuck
            owedToken[token][to] += amount;
            totalOwedToken[token] += amount;
            emit TokenPaymentDeferred(token, to, amount);
        }
    }

    /// @dev Never reverts: returns false if the token reverted or returned false.
    function _tokenTransfer(address token, address to, uint256 amount) internal returns (bool) {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer
        return ok && (ret.length == 0 || (ret.length == 32 && abi.decode(ret, (bool))));
    }

    function _balanceOf(address token) internal view returns (uint256) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, address(this)));
        if (!ok || ret.length < 32) revert TransferFailed();
        return abi.decode(ret, (uint256));
    }

    /// @dev Push with a gas cap; if the recipient reverts, credit it instead so a callback
    ///      can never get stuck on a hostile or broken recipient.
    function _send(address to, uint256 amount) internal {
        (bool ok,) = payable(to).call{ value: amount, gas: 30_000 }("");
        if (!ok) {
            owed[to] += amount;
            totalOwed += amount;
            emit PaymentDeferred(to, amount);
        }
    }

    function _payProxy(uint256 amount) internal {
        if (amount == 0) return;
        uint256 avail = gasBudget();
        if (amount > avail) revert InsufficientGasBudget(amount, avail);
        (bool ok,) = payable(callbackProxy).call{ value: amount }("");
        if (!ok) revert TransferFailed();
    }
}
