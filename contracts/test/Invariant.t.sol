// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { WorkLatchEscrow } from "../src/WorkLatchEscrow.sol";

contract InvProxy {
    function debt(address) external pure returns (uint256) {
        return 0;
    }

    receive() external payable { }
}

/// @notice Drives the escrow with random sequences of user actions, Reactive callbacks
///         (on time, early, duplicated), fallbacks, concessions and clock jumps.
contract EscrowHandler is Test {
    WorkLatchEscrow public escrow;
    address public proxy;
    address public reactive;

    address[3] internal freelancers = [address(0xF1), address(0xF2), address(0xF3)];
    address[3] internal clients = [address(0xC1), address(0xC2), address(0xC3)];

    uint256[] public ids;
    uint256 public ghostFunded; // total ever escrowed
    uint256 public ghostSettled; // total ever released or refunded (incl. fee)
    mapping(uint256 => WorkLatchEscrow.Status) public terminalSeen;

    constructor(WorkLatchEscrow e, address proxy_, address reactive_) {
        escrow = e;
        proxy = proxy_;
        reactive = reactive_;
        for (uint256 i = 0; i < 3; i++) {
            vm.deal(clients[i], 1_000 ether);
        }
    }

    function idsLength() external view returns (uint256) {
        return ids.length;
    }

    function _id(uint256 seed) internal view returns (uint256) {
        return ids[seed % ids.length];
    }

    /// @dev First job at or after `seed` (wrapping) in `want`, so random sequences actually
    ///      reach deep states instead of mostly hitting jobs in the wrong status.
    function _find(uint256 seed, WorkLatchEscrow.Status want) internal view returns (bool, uint256) {
        uint256 n = ids.length;
        for (uint256 k = 0; k < n; k++) {
            uint256 id = ids[(seed % n + k) % n];
            if (escrow.getJob(id).status == want) return (true, id);
        }
        return (false, 0);
    }

    function create(uint256 who, uint96 amount, uint32 deliver, uint32 review) external {
        amount = uint96(bound(amount, 1, 10 ether));
        deliver = uint32(bound(deliver, 1, 30 days));
        review = uint32(bound(review, 60, 30 days));
        vm.prank(freelancers[who % 3]);
        ids.push(escrow.createJob(clients[who % 3], amount, deliver, review, "job"));
    }

    function fund(uint256 seed) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Open);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Open) return;
        vm.prank(j.client);
        escrow.fund{ value: j.amount }(id);
        ghostFunded += j.amount;
    }

    function submit(uint256 seed) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Funded);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Funded || block.timestamp >= j.deliverDeadline) return;
        vm.prank(j.freelancer);
        escrow.submit(id, keccak256(abi.encode(id)), "");
    }

    function approve(uint256 seed) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Submitted);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Submitted) return;
        vm.prank(j.client);
        escrow.approve(id);
    }

    function dispute(uint256 seed) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Submitted);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Submitted || block.timestamp >= j.reviewDeadline) return;
        vm.prank(j.client);
        escrow.dispute(id, "no");
    }

    function concede(uint256 seed, bool byClient) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Disputed);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Disputed) return;
        if (byClient) {
            vm.prank(j.client);
            escrow.releaseDisputed(id);
        } else {
            vm.prank(j.freelancer);
            escrow.refundDisputed(id);
        }
        _settled(id, j.amount);
    }

    function requestRevision(uint256 seed) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Submitted);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Submitted || block.timestamp >= j.reviewDeadline) return;
        if (escrow.revisionsUsed(id) >= escrow.MAX_REVISIONS()) return;
        vm.prank(j.client);
        escrow.requestRevision(id, "change");
    }

    function split(uint256 seed, uint16 bps, bool clientProposes) external {
        if (ids.length == 0) return;
        (bool found, uint256 id) = _find(seed, WorkLatchEscrow.Status.Disputed);
        if (!found) return;
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        if (j.status != WorkLatchEscrow.Status.Disputed) return;
        bps = uint16(bound(bps, 0, 10_000));
        (address a, address b) = clientProposes ? (j.client, j.freelancer) : (j.freelancer, j.client);
        vm.prank(a);
        escrow.proposeSplit(id, bps);
        vm.prank(b);
        escrow.acceptSplit(id, bps);
        _settled(id, j.amount);
    }

    /// @dev Reactive callbacks may arrive at any time, any number of times.
    function callback(uint256 seed, bool release) external {
        if (ids.length == 0) return;
        uint256 id = _id(seed);
        uint256 locked = escrow.totalLocked();
        vm.prank(proxy);
        if (release) escrow.release(reactive, id);
        else escrow.refund(reactive, id);
        if (escrow.totalLocked() < locked) _settled(id, locked - escrow.totalLocked());
    }

    function fallbackSettle(uint256 seed) external {
        if (ids.length == 0) return;
        uint256 id = _id(seed);
        uint256 locked = escrow.totalLocked();
        try escrow.fallbackSettle(id) {
            _settled(id, locked - escrow.totalLocked());
        } catch { }
    }

    function proxyCollects(uint256 amount) external {
        amount = bound(amount, 0, escrow.gasBudget());
        vm.prank(proxy);
        escrow.pay(amount);
    }

    function warp(uint32 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 40 days));
    }

    function _settled(uint256 id, uint256 amount) internal {
        ghostSettled += amount;
        WorkLatchEscrow.Status s = escrow.getJob(id).status;
        assertTrue(s == WorkLatchEscrow.Status.Released || s == WorkLatchEscrow.Status.Refunded);
        assertEq(uint8(terminalSeen[id]), 0, "settled twice");
        terminalSeen[id] = s;
    }
}

contract EscrowInvariantTest is Test {
    WorkLatchEscrow escrow;
    EscrowHandler handler;
    InvProxy proxy;
    address constant REACTIVE = address(0xEAC7);

    function setUp() public {
        vm.warp(1_800_000_000);
        proxy = new InvProxy();
        escrow = new WorkLatchEscrow(address(proxy), 250, address(0xFEE), 60, 1 days);
        escrow.setReactive(REACTIVE);
        vm.deal(address(escrow), 1 ether); // gas budget
        handler = new EscrowHandler(escrow, address(proxy), REACTIVE);
        targetContract(address(handler));
    }

    /// Escrowed and owed money is always fully backed; callback fees can never touch it.
    function invariant_solvent() public view {
        assertGe(address(escrow).balance, escrow.totalLocked() + escrow.totalOwed());
    }

    /// totalLocked equals the sum of amounts of jobs that are funded and not yet settled.
    function invariant_lockedMatchesActiveJobs() public view {
        uint256 sum;
        uint256 n = handler.idsLength();
        for (uint256 i = 0; i < n; i++) {
            WorkLatchEscrow.Job memory j = escrow.getJob(handler.ids(i));
            if (
                j.status == WorkLatchEscrow.Status.Funded || j.status == WorkLatchEscrow.Status.Submitted
                    || j.status == WorkLatchEscrow.Status.Approved || j.status == WorkLatchEscrow.Status.Disputed
            ) sum += j.amount;
        }
        assertEq(escrow.totalLocked(), sum);
    }

    /// Every wei that came in is either still locked or was settled exactly once.
    function invariant_conservation() public view {
        assertEq(handler.ghostFunded(), escrow.totalLocked() + handler.ghostSettled());
    }

    /// A settled job never changes state again.
    function invariant_terminalStatesStick() public view {
        uint256 n = handler.idsLength();
        for (uint256 i = 0; i < n; i++) {
            uint256 id = handler.ids(i);
            WorkLatchEscrow.Status seen = handler.terminalSeen(id);
            if (uint8(seen) != 0) assertEq(uint8(escrow.getJob(id).status), uint8(seen));
        }
    }
}
