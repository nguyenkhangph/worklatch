// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test, Vm } from "forge-std/Test.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { WorkLatchEscrow } from "../src/WorkLatchEscrow.sol";
import { WorkLatchReactive } from "../src/WorkLatchReactive.sol";
import { MockSystem } from "./mocks/MockSystem.sol";

contract MockProxy {
    mapping(address => uint256) public debtOf;

    function debt(address c) external view returns (uint256) {
        return debtOf[c];
    }

    function setDebt(address c, uint256 d) external {
        debtOf[c] = d;
    }

    receive() external payable { }
}

contract RevertingReceiver {
    receive() external payable {
        revert("nope");
    }

    function create(WorkLatchEscrow e, uint256 amount) external returns (uint256) {
        return e.createJob(address(0), amount, 1 days, 60, "terms");
    }

    function submit(WorkLatchEscrow e, uint256 id) external {
        e.submit(id, keccak256("w"), "ipfs://w");
    }

    function withdraw(WorkLatchEscrow e) external {
        e.withdraw();
    }
}

/// @notice End-to-end tests. One Foundry chain plays both sides: the escrow "lives" on
///         chain 84532 (LogRecords carry that chain id) and the reactive contract on Lasna.
///         Logs from the escrow are replayed into react() as the system contract, and the
///         callbacks the reactive contract requests are delivered through the mock proxy,
///         with the first payload argument overwritten exactly like the real proxy does.
contract WorkLatchTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 constant DEST_CHAIN = 84532;

    WorkLatchEscrow escrow;
    WorkLatchReactive rc;
    MockSystem sys;
    MockProxy proxy;

    address freelancer = makeAddr("freelancer");
    address client = makeAddr("client");
    address stranger = makeAddr("stranger");
    address feeTo = makeAddr("feeTo");

    uint256 constant AMOUNT = 1 ether;
    uint64 constant DELIVER = 1 hours;
    uint64 constant REVIEW = 90; // demo window
    uint64 constant RETRY = 30;

    uint256 deliveredCbs; // callbacks already delivered from the mock queue

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        MockSystem impl = new MockSystem();
        vm.etch(SYSTEM, address(impl).code);
        sys = MockSystem(payable(SYSTEM));
        proxy = new MockProxy();

        escrow = new WorkLatchEscrow(address(proxy), 250, feeTo, 60, 1 days); // 2.5 % fee
        rc = new WorkLatchReactive(DEST_CHAIN, address(escrow), rc_cron(), RETRY);
        escrow.setReactive(address(rc));

        vm.deal(client, 10 ether);
        vm.deal(address(escrow), 0.1 ether); // gas budget
        vm.recordLogs();
    }

    function rc_cron() internal pure returns (uint256) {
        return 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687; // Cron10
    }

    // ------------------------------------------------------------- harness

    /// @dev Forward every escrow log emitted since the last call into react().
    function relay() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(escrow)) continue;
            IReactive.LogRecord memory r = _toRecord(logs[i], DEST_CHAIN, i);
            vm.prank(SYSTEM);
            rc.react(r);
        }
    }

    function tick() internal {
        IReactive.LogRecord memory r;
        r.chainId = block.chainid;
        r.contractAddress = 0x0000000000000000000000000000000000fffFfF;
        r.topic0 = rc_cron();
        r.txHash = uint256(keccak256(abi.encode("tick", block.timestamp)));
        vm.prank(SYSTEM);
        rc.react(r);
    }

    /// @dev Deliver pending callbacks the way the callback proxy does.
    function deliver() internal {
        uint256 n = sys.cbCount();
        for (; deliveredCbs < n; deliveredCbs++) {
            MockSystem.Cb memory c = sys.cb(deliveredCbs);
            assertEq(c.chainId, DEST_CHAIN);
            assertEq(c.recipient, address(escrow));
            assertGe(c.gasLimit, 100_000);
            bytes memory p = c.payload;
            // overwrite first argument (bytes 4..36) with the requesting reactive contract
            bytes32 sender = bytes32(uint256(uint160(c.requester)));
            assembly {
                mstore(add(p, 36), sender)
            }
            vm.prank(address(proxy));
            (bool ok,) = address(escrow).call{ gas: c.gasLimit }(p);
            assertTrue(ok, "callback reverted");
        }
    }

    /// @dev One full Reactive loop: origin logs -> react() -> callbacks -> confirmation logs.
    function loop() internal {
        relay();
        deliver();
        relay();
    }

    function _toRecord(Vm.Log memory l, uint256 chainId, uint256 idx)
        internal
        pure
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = chainId;
        r.contractAddress = l.emitter;
        r.topic0 = uint256(l.topics[0]);
        if (l.topics.length > 1) r.topic1 = uint256(l.topics[1]);
        if (l.topics.length > 2) r.topic2 = uint256(l.topics[2]);
        if (l.topics.length > 3) r.topic3 = uint256(l.topics[3]);
        r.data = l.data;
        r.opCode = l.topics.length;
        r.txHash = uint256(keccak256(abi.encode(l.topics[0], idx)));
        r.logIndex = idx;
    }

    function _create() internal returns (uint256 id) {
        vm.prank(freelancer);
        id = escrow.createJob(address(0), AMOUNT, DELIVER, REVIEW, "Landing page, 3 sections, Figma + code");
    }

    function _fund(uint256 id) internal {
        vm.prank(client);
        escrow.fund{ value: AMOUNT }(id);
    }

    function _submit(uint256 id) internal {
        vm.prank(freelancer);
        escrow.submit(id, keccak256("final.zip bytes"), "ipfs://bafy-final");
    }

    function _status(uint256 id) internal view returns (WorkLatchEscrow.Status) {
        return escrow.getJob(id).status;
    }

    // --------------------------------------------------------------- wiring

    function test_topicConstantsMatchEscrowEvents() public view {
        assertEq(rc.JOB_FUNDED_TOPIC(), uint256(WorkLatchEscrow.JobFunded.selector));
        assertEq(rc.SUBMITTED_TOPIC(), uint256(WorkLatchEscrow.DeliverableSubmitted.selector));
        assertEq(rc.APPROVED_TOPIC(), uint256(WorkLatchEscrow.JobApproved.selector));
        assertEq(rc.DISPUTED_TOPIC(), uint256(WorkLatchEscrow.JobDisputed.selector));
        assertEq(rc.RELEASED_TOPIC(), uint256(WorkLatchEscrow.JobReleased.selector));
        assertEq(rc.REFUNDED_TOPIC(), uint256(WorkLatchEscrow.JobRefunded.selector));
        assertEq(rc.REVISION_TOPIC(), uint256(WorkLatchEscrow.RevisionRequested.selector));
    }

    function test_constructorSubscribesEscrowOnly_noCronWhileIdle() public view {
        assertEq(sys.subCount(), 7);
        assertTrue(sys.isSubscribed(DEST_CHAIN, address(escrow), rc.JOB_FUNDED_TOPIC()));
        assertTrue(sys.isSubscribed(DEST_CHAIN, address(escrow), rc.SUBMITTED_TOPIC()));
        assertFalse(rc.cronActive());
    }

    function test_setReactiveOnlyOnce() public {
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.setReactive(stranger);
    }

    // ------------------------------------------------- branch: silent client

    function test_silentClient_autoPaysAfterReviewWindow() public {
        uint256 id = _create();
        _fund(id);
        relay();
        assertTrue(rc.cronActive(), "cron on while a job is pending");
        assertEq(rc.pendingCount(), 1);

        _submit(id);
        relay();
        (WorkLatchReactive.Action a,,,,) = rc.watches(id);
        assertEq(uint8(a), uint8(WorkLatchReactive.Action.Release));

        // ticks before the deadline do nothing
        vm.warp(block.timestamp + REVIEW - 10);
        tick();
        assertEq(sys.cbCount(), 0);

        vm.warp(block.timestamp + 10);
        uint256 before = freelancer.balance;
        tick();
        assertEq(sys.cbCount(), 1);
        loop();

        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(freelancer.balance - before, AMOUNT * 9750 / 10_000);
        assertEq(feeTo.balance, AMOUNT * 250 / 10_000);
        assertEq(escrow.totalLocked(), 0);
        assertEq(rc.pendingCount(), 0);
        assertFalse(rc.cronActive(), "cron off when nothing is pending");
    }

    // ------------------------------------------------------ branch: approve

    function test_approve_paysImmediatelyWithoutCron() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        relay();

        vm.prank(client);
        escrow.approve(id);
        uint256 before = freelancer.balance;
        loop(); // JobApproved -> react -> release callback -> JobReleased -> unwatch

        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertGt(freelancer.balance, before);
        assertFalse(rc.cronActive());
    }

    // ------------------------------------------------------ branch: dispute

    function test_dispute_blocksAutoPay() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        relay();

        vm.prank(client);
        escrow.dispute(id, "missing mobile layout");
        relay();
        assertEq(rc.pendingCount(), 0);
        assertFalse(rc.cronActive());

        vm.warp(block.timestamp + REVIEW + 1 hours);
        tick();
        assertEq(sys.cbCount(), 0, "no callback for a disputed job");
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Disputed));
        assertEq(escrow.totalLocked(), AMOUNT);
    }

    function test_dispute_evenAForgedCallbackCannotRelease() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        escrow.dispute(id, "x");
        vm.warp(block.timestamp + REVIEW + 1);

        vm.prank(address(proxy));
        escrow.release(address(rc), id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Disputed));
    }

    function test_dispute_onlyInsideWindow() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + REVIEW);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.TooLate.selector);
        escrow.dispute(id, "late");
    }

    function test_dispute_concessions() public {
        uint256 a = _create();
        _fund(a);
        _submit(a);
        vm.prank(client);
        escrow.dispute(a, "x");
        vm.prank(client);
        escrow.releaseDisputed(a);
        assertEq(uint8(_status(a)), uint8(WorkLatchEscrow.Status.Released));

        uint256 b = _create();
        _fund(b);
        _submit(b);
        vm.prank(client);
        escrow.dispute(b, "x");
        uint256 before = client.balance;
        vm.prank(freelancer);
        escrow.refundDisputed(b);
        assertEq(client.balance - before, AMOUNT);
        assertEq(escrow.totalLocked(), 0);
    }

    // ---------------------------------------------- branch: missed deadline

    function test_missedDeadline_refundsClient() public {
        uint256 id = _create();
        _fund(id);
        relay();
        uint256 before = client.balance;

        vm.warp(block.timestamp + DELIVER);
        tick();
        loop();

        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Refunded));
        assertEq(client.balance - before, AMOUNT);
        assertFalse(rc.cronActive());

        vm.prank(freelancer);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Refunded));
        escrow.submit(id, keccak256("late"), "");
    }

    function test_submitAfterDeadlineReverts() public {
        uint256 id = _create();
        _fund(id);
        vm.warp(block.timestamp + DELIVER);
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.TooLate.selector);
        escrow.submit(id, keccak256("w"), "");
    }

    // ---------------------------------------- not due yet / clock skew / retry

    function test_earlyCallbackIsIgnored_thenRetried() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        relay();

        // Lasna clock runs ahead of the destination: reactive fires, escrow says "too early"
        vm.warp(block.timestamp + REVIEW);
        tick();
        uint64 realReviewDeadline = escrow.getJob(id).reviewDeadline;
        vm.warp(realReviewDeadline - 5); // destination clock is 5 s behind
        relay();
        deliver();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Submitted), "ignored, not paid");
        relay();
        assertEq(rc.pendingCount(), 1, "still pending until confirmed");

        // next tick within retry delay: no duplicate
        vm.warp(block.timestamp + 10);
        tick();
        assertEq(sys.cbCount(), 1);

        vm.warp(block.timestamp + RETRY);
        tick();
        assertEq(sys.cbCount(), 2);
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(rc.pendingCount(), 0);
    }

    function test_releaseCallbackBeforeDeadlineIgnored() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(address(proxy));
        escrow.release(address(rc), id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Submitted));

        vm.prank(address(proxy));
        escrow.refund(address(rc), id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Submitted));
    }

    function test_duplicateCallbackDoesNotDoublePay() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + REVIEW);
        vm.startPrank(address(proxy));
        escrow.release(address(rc), id);
        uint256 bal = freelancer.balance;
        escrow.release(address(rc), id);
        vm.stopPrank();
        assertEq(freelancer.balance, bal);
    }

    function test_givesUpAfterMaxAttempts() public {
        uint256 id = _create();
        _fund(id);
        relay();
        vm.warp(block.timestamp + DELIVER);
        for (uint256 i = 0; i < rc.MAX_ATTEMPTS(); i++) {
            tick(); // callbacks never delivered (e.g. destination out of gas)
            vm.warp(block.timestamp + RETRY);
        }
        assertEq(sys.cbCount(), rc.MAX_ATTEMPTS());
        tick();
        assertEq(rc.pendingCount(), 0);
        assertFalse(rc.cronActive());
    }

    // ------------------------------------------------------- caller checks

    function test_strangerCannotCallCallbacks() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + REVIEW);

        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.release(address(rc), id);
    }

    function test_proxyWithWrongReactiveSenderRejected() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + REVIEW);

        vm.prank(address(proxy));
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.release(stranger, id); // another reactive contract
    }

    function test_reactOnlyFromSystem() public {
        IReactive.LogRecord memory r;
        r.topic0 = rc_cron();
        r.chainId = block.chainid;
        vm.prank(stranger);
        vm.expectRevert();
        rc.react(r);
    }

    function test_reactIgnoresForeignLogs() public {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = stranger; // not our escrow
        r.topic0 = rc.JOB_FUNDED_TOPIC();
        r.topic1 = 1;
        r.data = abi.encode(uint256(1), uint64(1));
        vm.prank(SYSTEM);
        rc.react(r);
        assertEq(rc.pendingCount(), 0);
    }

    function test_onlyClientApprovesOrDisputes() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.startPrank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.approve(id);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.dispute(id, "x");
        vm.stopPrank();
    }

    function test_namedClientOnlyCanFund() public {
        vm.prank(freelancer);
        uint256 id = escrow.createJob(client, AMOUNT, DELIVER, REVIEW, "t");
        vm.deal(stranger, 2 ether);
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.fund{ value: AMOUNT }(id);

        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.WrongAmount.selector, AMOUNT, 0.5 ether));
        escrow.fund{ value: 0.5 ether }(id);
    }

    function test_reviewWindowMinimum() public {
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(address(0), AMOUNT, DELIVER, 30, "t");
    }

    // --------------------------------------------------- gas budget safety

    function test_proxyCannotSpendEscrowedFunds() public {
        uint256 id = _create();
        _fund(id);
        assertEq(escrow.gasBudget(), 0.1 ether);

        vm.prank(address(proxy));
        vm.expectRevert(
            abi.encodeWithSelector(WorkLatchEscrow.InsufficientGasBudget.selector, 0.5 ether, 0.1 ether)
        );
        escrow.pay(0.5 ether);

        vm.prank(address(proxy));
        escrow.pay(0.05 ether);
        assertEq(address(proxy).balance, 0.05 ether);
        assertEq(escrow.totalLocked(), AMOUNT);
        assertEq(id, 1);
    }

    function test_coverDebt() public {
        proxy.setDebt(address(escrow), 0.01 ether);
        escrow.coverDebt();
        assertEq(address(proxy).balance, 0.01 ether);
    }

    function test_strangerCannotCallPay() public {
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.pay(1);
    }

    // ------------------------------------------------------------ fallback

    function test_fallbackSettleOnlyLongAfterDeadline() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + REVIEW);
        vm.expectRevert(WorkLatchEscrow.TooEarly.selector);
        escrow.fallbackSettle(id);

        vm.warp(block.timestamp + 1 days);
        vm.prank(stranger);
        escrow.fallbackSettle(id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
    }

    function test_revertingRecipientDoesNotBlockCallback() public {
        RevertingReceiver bad = new RevertingReceiver();
        uint256 id = bad.create(escrow, AMOUNT);
        _fund(id);
        bad.submit(escrow, id);
        vm.warp(block.timestamp + REVIEW);

        vm.prank(address(proxy));
        escrow.release(address(rc), id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(escrow.owed(address(bad)), AMOUNT * 9750 / 10_000);
        // owed funds are reserved, not gas budget
        assertEq(escrow.gasBudget(), 0.1 ether);
    }

    // --------------------------------------------------- several jobs at once

    function test_manyJobs_cronStaysOnUntilLastSettles() public {
        uint256 a = _create();
        uint256 b = _create();
        _fund(a);
        _fund(b);
        _submit(a);
        relay();
        assertEq(rc.pendingCount(), 2);

        vm.warp(block.timestamp + REVIEW);
        tick();
        loop();
        assertEq(uint8(_status(a)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(rc.pendingCount(), 1);
        assertTrue(rc.cronActive(), "b still pending");

        vm.warp(block.timestamp + DELIVER);
        tick();
        loop();
        assertEq(uint8(_status(b)), uint8(WorkLatchEscrow.Status.Refunded));
        assertFalse(rc.cronActive());
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_settlementConservesValue(uint96 amt, uint64 review, bool approve, bool silent) public {
        amt = uint96(bound(amt, 1, 5 ether));
        review = uint64(bound(review, 60, 30 days));
        vm.prank(freelancer);
        uint256 id = escrow.createJob(address(0), amt, DELIVER, review, "t");
        vm.prank(client);
        escrow.fund{ value: amt }(id);
        relay();
        uint256 total = client.balance + freelancer.balance + feeTo.balance;

        if (silent) {
            vm.warp(block.timestamp + DELIVER);
        } else {
            _submit(id);
            relay();
            if (approve) {
                vm.prank(client);
                escrow.approve(id);
            } else {
                vm.warp(block.timestamp + review);
            }
        }
        relay();
        tick();
        loop();

        assertEq(escrow.totalLocked(), 0);
        assertEq(client.balance + freelancer.balance + feeTo.balance, total + amt);
        assertEq(rc.pendingCount(), 0);
    }

    // ------------------------------------------------------- more edges

    function test_createJobRejectsBadParams() public {
        vm.startPrank(freelancer);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(address(0), 0, DELIVER, REVIEW, "zero amount");
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(address(0), AMOUNT, 0, REVIEW, "zero deliver window");
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(address(0), AMOUNT, 366 days, REVIEW, "deliver window too long");
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(address(0), AMOUNT, DELIVER, 366 days, "review window too long");
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJob(freelancer, AMOUNT, DELIVER, REVIEW, "self as client");
        vm.stopPrank();
    }

    function test_constructorRejectsBadConfig() public {
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        new WorkLatchEscrow(address(0), 0, address(0), 60, 1 days);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        new WorkLatchEscrow(address(proxy), 1_001, feeTo, 60, 1 days);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        new WorkLatchEscrow(address(proxy), 100, address(0), 60, 1 days);
    }

    function test_cancelOnlyOpenAndOnlyFreelancer() public {
        uint256 id = _create();
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.cancel(id);

        vm.prank(freelancer);
        escrow.cancel(id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Cancelled));

        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Cancelled));
        escrow.fund{ value: AMOUNT }(id);

        uint256 funded = _create();
        _fund(funded);
        vm.prank(freelancer);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Funded));
        escrow.cancel(funded);
    }

    function test_fundOnceAndNotByFreelancer() public {
        uint256 id = _create();
        vm.deal(freelancer, 2 ether);
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.fund{ value: AMOUNT }(id);

        _fund(id);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Funded));
        escrow.fund{ value: AMOUNT }(id);
        assertEq(escrow.totalLocked(), AMOUNT);
    }

    function test_submitOnlyFreelancerAndNonEmptyHash() public {
        uint256 id = _create();
        _fund(id);
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.submit(id, keccak256("w"), "");
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.submit(id, bytes32(0), "");
    }

    function test_workHashAndDeadlinesRecorded() public {
        uint256 id = _create();
        uint256 t0 = block.timestamp;
        _fund(id);
        assertEq(escrow.getJob(id).deliverDeadline, t0 + DELIVER);
        vm.warp(t0 + 100);
        _submit(id);
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        assertEq(j.workHash, keccak256("final.zip bytes"));
        assertEq(j.reviewDeadline, t0 + 100 + REVIEW);
        assertEq(j.termsHash, keccak256(bytes("Landing page, 3 sections, Figma + code")));
    }

    function test_approveAfterReviewDeadlineStillPays() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        relay();
        vm.warp(block.timestamp + REVIEW + 5);
        vm.prank(client);
        escrow.approve(id);
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(rc.pendingCount(), 0);
    }

    function test_refundCallbackIgnoredOnceSubmitted() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.warp(block.timestamp + DELIVER + 1);
        vm.prank(address(proxy));
        escrow.refund(address(rc), id);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Submitted));
        assertEq(escrow.totalLocked(), AMOUNT);
    }

    function test_fallbackRefundsMissedDeliveryAndRejectsSettledJobs() public {
        uint256 id = _create();
        _fund(id);
        vm.warp(block.timestamp + DELIVER);
        vm.expectRevert(WorkLatchEscrow.TooEarly.selector);
        escrow.fallbackSettle(id);

        vm.warp(block.timestamp + 1 days);
        uint256 before = client.balance;
        vm.prank(stranger);
        escrow.fallbackSettle(id);
        assertEq(client.balance - before, AMOUNT);

        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Refunded));
        escrow.fallbackSettle(id);

        uint256 d = _create();
        _fund(d);
        _submit(d);
        vm.prank(client);
        escrow.dispute(d, "x");
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Disputed));
        escrow.fallbackSettle(d);
    }

    function test_cronBatchesAtMostEightJobsPerTick() public {
        uint256 n = 11;
        vm.deal(client, 20 ether);
        for (uint256 i = 0; i < n; i++) {
            _fund(_create());
        }
        relay();
        assertEq(rc.pendingCount(), n);

        vm.warp(block.timestamp + DELIVER);
        tick();
        assertEq(sys.cbCount(), rc.MAX_PER_TICK());
        loop();
        assertEq(rc.pendingCount(), n - rc.MAX_PER_TICK());
        assertTrue(rc.cronActive());

        tick();
        assertEq(sys.cbCount(), n);
        loop();
        assertEq(rc.pendingCount(), 0);
        assertEq(escrow.totalLocked(), 0);
        assertFalse(rc.cronActive());
    }

    function test_withdrawOwedAndNothingToWithdraw() public {
        RevertingReceiver bad = new RevertingReceiver();
        uint256 id = bad.create(escrow, AMOUNT);
        _fund(id);
        bad.submit(escrow, id);
        vm.warp(block.timestamp + REVIEW);
        vm.prank(address(proxy));
        escrow.release(address(rc), id);
        uint256 owedAmt = escrow.owed(address(bad));
        assertGt(owedAmt, 0);
        assertEq(escrow.totalOwed(), owedAmt);

        // the receiver still reverts, so the pull fails and the credit stays
        vm.expectRevert(WorkLatchEscrow.TransferFailed.selector);
        bad.withdraw(escrow);
        assertEq(escrow.owed(address(bad)), owedAmt);

        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.withdraw();
    }

    function test_plainEthTopsUpGasBudgetOnly() public {
        uint256 before = escrow.gasBudget();
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(escrow).call{ value: 0.2 ether }("");
        assertTrue(ok);
        assertEq(escrow.gasBudget(), before + 0.2 ether);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_concedeNotAllowedOutsideDispute() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Submitted));
        escrow.releaseDisputed(id);
        vm.prank(freelancer);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Submitted));
        escrow.refundDisputed(id);
        vm.prank(client);
        escrow.dispute(id, "x");
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.releaseDisputed(id);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.refundDisputed(id);
    }

    // ------------------------------------------------------- v2: revisions

    function test_revision_resetsDeadlineAndReactiveRearmsRefund() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        relay();

        vm.warp(block.timestamp + 30);
        vm.prank(client);
        escrow.requestRevision(id, "logo needs a dark version");
        WorkLatchEscrow.Job memory j = escrow.getJob(id);
        assertEq(uint8(j.status), uint8(WorkLatchEscrow.Status.Funded));
        assertEq(j.deliverDeadline, block.timestamp + DELIVER);
        assertEq(j.workHash, bytes32(0));
        assertEq(escrow.revisionsUsed(id), 1);
        relay();
        (WorkLatchReactive.Action a,, uint64 dueAt,,) = rc.watches(id);
        assertEq(uint8(a), uint8(WorkLatchReactive.Action.Refund));
        assertEq(dueAt, j.deliverDeadline);

        // the old review deadline passing pays nothing
        vm.warp(block.timestamp + REVIEW + 1);
        tick();
        assertEq(sys.cbCount(), 0);

        // freelancer resubmits, client stays silent, Reactive pays
        _submit(id);
        relay();
        vm.warp(block.timestamp + REVIEW);
        uint256 before = freelancer.balance;
        tick();
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertGt(freelancer.balance, before);
        assertFalse(rc.cronActive());
    }

    function test_revision_ignoredThenClientRefunded() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        escrow.requestRevision(id, "x");
        relay();
        uint256 before = client.balance;
        vm.warp(block.timestamp + DELIVER);
        tick();
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Refunded));
        assertEq(client.balance - before, AMOUNT);
    }

    function test_revision_limitsAndCallers() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.requestRevision(id, "x");
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.requestRevision(id, "x");

        for (uint256 i = 0; i < escrow.MAX_REVISIONS(); i++) {
            vm.prank(client);
            escrow.requestRevision(id, "again");
            _submit(id);
        }
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.requestRevision(id, "third time");

        vm.warp(block.timestamp + REVIEW);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.TooLate.selector);
        escrow.requestRevision(id, "late");
    }

    function test_revision_onlyWhileSubmitted() public {
        uint256 id = _create();
        _fund(id);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Funded));
        escrow.requestRevision(id, "nothing to revise");
    }

    // ---------------------------------------------------------- v2: splits

    function _disputed() internal returns (uint256 id) {
        id = _create();
        _fund(id);
        _submit(id);
        relay();
        vm.prank(client);
        escrow.dispute(id, "half done");
        relay();
    }

    function test_split_settlesBothSidesWithFeeOnFreelancerPart() public {
        uint256 id = _disputed();
        vm.prank(freelancer);
        escrow.proposeSplit(id, 6_000);
        uint256 f0 = freelancer.balance;
        uint256 c0 = client.balance;
        vm.prank(client);
        escrow.acceptSplit(id, 6_000);

        uint256 gross = AMOUNT * 6_000 / 10_000;
        uint256 fee = gross * 250 / 10_000;
        assertEq(freelancer.balance - f0, gross - fee);
        assertEq(client.balance - c0, AMOUNT - gross);
        assertEq(feeTo.balance, fee);
        assertEq(escrow.totalLocked(), 0);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        relay(); // JobReleased reaches Reactive: nothing pending, no callbacks
        assertEq(sys.cbCount(), 0);
        assertFalse(rc.cronActive());
    }

    function test_split_counterOfferReplacesAndMustMatch() public {
        uint256 id = _disputed();
        vm.prank(client);
        escrow.proposeSplit(id, 2_000);
        vm.prank(freelancer);
        escrow.proposeSplit(id, 5_000); // counter-offer
        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.acceptSplit(id, 5_000); // cannot accept own offer
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.acceptSplit(id, 2_000); // stale amount
        vm.prank(client);
        escrow.acceptSplit(id, 5_000);
        assertEq(escrow.splitProposer(id), address(0));
    }

    function test_split_guards() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Submitted));
        escrow.proposeSplit(id, 5_000);
        vm.prank(client);
        escrow.dispute(id, "x");
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.proposeSplit(id, 5_000);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.proposeSplit(id, 10_001);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.acceptSplit(id, 5_000); // nothing proposed
    }

    function test_split_zeroAndFullShares() public {
        uint256 a = _disputed();
        vm.prank(client);
        escrow.proposeSplit(a, 0);
        uint256 c0 = client.balance;
        vm.prank(freelancer);
        escrow.acceptSplit(a, 0);
        assertEq(client.balance - c0, AMOUNT);

        uint256 b = _disputed();
        vm.prank(freelancer);
        escrow.proposeSplit(b, 10_000);
        uint256 f0 = freelancer.balance;
        vm.prank(client);
        escrow.acceptSplit(b, 10_000);
        assertEq(freelancer.balance - f0, AMOUNT * 9_750 / 10_000);
        assertEq(escrow.totalLocked(), 0);
    }

    // ------------------------------------------------------- v2: combos

    function test_revision_thenApprovePaysImmediately() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        escrow.requestRevision(id, "tweak");
        _submit(id);
        relay();
        uint256 before = freelancer.balance;
        vm.prank(client);
        escrow.approve(id);
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(freelancer.balance - before, AMOUNT * 9_750 / 10_000);
        assertFalse(rc.cronActive());
    }

    function test_revision_thenDispute_thenSplit() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        vm.prank(client);
        escrow.requestRevision(id, "tweak");
        _submit(id);
        vm.prank(client);
        escrow.dispute(id, "still wrong");
        relay();
        assertEq(rc.pendingCount(), 0);
        vm.prank(client);
        escrow.proposeSplit(id, 3_000);
        vm.prank(freelancer);
        escrow.acceptSplit(id, 3_000);
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(escrow.totalLocked(), 0);
    }

    function test_revision_keepsFundsAndGasBudgetUntouched() public {
        uint256 id = _create();
        _fund(id);
        _submit(id);
        uint256 budget = escrow.gasBudget();
        uint256 bal = address(escrow).balance;
        vm.prank(client);
        escrow.requestRevision(id, "x");
        assertEq(escrow.totalLocked(), AMOUNT);
        assertEq(escrow.gasBudget(), budget);
        assertEq(address(escrow).balance, bal);
    }

    function test_revision_fallbackUsesTheNewDeadline() public {
        uint256 id = _create();
        _fund(id);
        vm.warp(block.timestamp + DELIVER - 10);
        _submit(id);
        vm.prank(client);
        escrow.requestRevision(id, "x");
        uint64 newDeadline = escrow.getJob(id).deliverDeadline;
        // a day later the new deadline + delay has not passed yet
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(WorkLatchEscrow.TooEarly.selector);
        escrow.fallbackSettle(id);
        vm.warp(uint256(newDeadline) + 1 days);
        uint256 before = client.balance;
        escrow.fallbackSettle(id);
        assertEq(client.balance - before, AMOUNT);
    }

    function test_split_cannotBeAcceptedTwiceOrByStranger() public {
        uint256 id = _disputed();
        vm.prank(freelancer);
        escrow.proposeSplit(id, 5_000);
        vm.prank(stranger);
        vm.expectRevert(WorkLatchEscrow.NotAuthorized.selector);
        escrow.acceptSplit(id, 5_000);
        vm.prank(client);
        escrow.acceptSplit(id, 5_000);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.BadStatus.selector, WorkLatchEscrow.Status.Released));
        escrow.acceptSplit(id, 5_000);
        vm.prank(address(proxy));
        escrow.release(address(rc), id); // a late Reactive callback changes nothing
        assertEq(escrow.totalLocked(), 0);
    }

    function test_split_lateCallbacksAfterSplitAreIgnored() public {
        uint256 id = _disputed();
        vm.prank(client);
        escrow.proposeSplit(id, 5_000);
        vm.prank(freelancer);
        escrow.acceptSplit(id, 5_000);
        uint256 f = freelancer.balance;
        uint256 c = client.balance;
        vm.startPrank(address(proxy));
        escrow.release(address(rc), id);
        escrow.refund(address(rc), id);
        vm.stopPrank();
        assertEq(freelancer.balance, f);
        assertEq(client.balance, c);
    }

    function testFuzz_splitConservesValue(uint16 bps) public {
        bps = uint16(bound(bps, 0, 10_000));
        uint256 id = _disputed();
        uint256 total = client.balance + freelancer.balance + feeTo.balance + address(escrow).balance;
        vm.prank(freelancer);
        escrow.proposeSplit(id, bps);
        vm.prank(client);
        escrow.acceptSplit(id, bps);
        assertEq(client.balance + freelancer.balance + feeTo.balance + address(escrow).balance, total);
        assertEq(escrow.totalLocked(), 0);
    }
}
