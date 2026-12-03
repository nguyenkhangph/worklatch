// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { WorkLatchTest } from "./WorkLatch.t.sol";
import { WorkLatchEscrow } from "../src/WorkLatchEscrow.sol";
import { WorkLatchReactive } from "../src/WorkLatchReactive.sol";
import { MockUSDC } from "./mocks/MockUSDC.sol";

/// @notice v3: the same Reactive loop with jobs paid in an ERC-20 (USDC, 6 decimals).
///         Inherits the harness (relay / tick / deliver / loop) from WorkLatchTest; the
///         inherited ETH tests run again here too, which proves ETH jobs are unchanged.
contract WorkLatchTokenTest is WorkLatchTest {
    MockUSDC usdc;
    uint256 constant USD = 250e6; // 250 USDC

    function setUp() public override {
        super.setUp();
        usdc = new MockUSDC();
        usdc.mint(client, 10_000e6);
        vm.prank(client);
        usdc.approve(address(escrow), type(uint256).max);
        vm.recordLogs();
    }

    function _createT() internal returns (uint256 id) {
        vm.prank(freelancer);
        id = escrow.createJobWithToken(address(0), address(usdc), USD, DELIVER, REVIEW, "Logo, 3 concepts");
    }

    function _fundT(uint256 id) internal {
        vm.prank(client);
        escrow.fund(id);
    }

    function test_token_createRecordsToken() public {
        uint256 id = _createT();
        assertEq(escrow.jobToken(id), address(usdc));
        assertEq(escrow.getJob(id).amount, USD);
        assertEq(escrow.jobToken(_create()), address(0), "ETH jobs keep token 0");
    }

    function test_token_createRejectsZeroOrNonContract() public {
        vm.startPrank(freelancer);
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJobWithToken(address(0), address(0), USD, DELIVER, REVIEW, "x");
        vm.expectRevert(WorkLatchEscrow.BadParams.selector);
        escrow.createJobWithToken(address(0), stranger, USD, DELIVER, REVIEW, "x");
        vm.stopPrank();
    }

    function test_token_fundPullsExactAmount_noEthAccepted() public {
        uint256 id = _createT();
        vm.deal(client, 1 ether);
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.WrongAmount.selector, 0, 1));
        escrow.fund{ value: 1 }(id);

        _fundT(id);
        assertEq(usdc.balanceOf(address(escrow)), USD);
        assertEq(escrow.lockedToken(address(usdc)), USD);
        assertEq(escrow.totalLocked(), 0, "token escrow never counts as ETH");
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Funded));
    }

    function test_token_fundWithoutAllowanceReverts() public {
        uint256 id = _createT();
        vm.prank(client);
        usdc.approve(address(escrow), USD - 1);
        vm.prank(client);
        vm.expectRevert(WorkLatchEscrow.TransferFailed.selector);
        escrow.fund(id);
    }

    function test_token_feeOnTransferRefused() public {
        usdc.setFeeBps(100);
        uint256 id = _createT();
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(WorkLatchEscrow.WrongAmount.selector, USD, USD * 99 / 100));
        escrow.fund(id);
    }

    function test_token_silentClient_reactivePaysInUsdc() public {
        uint256 id = _createT();
        _fundT(id);
        relay();
        _submit(id);
        relay();
        vm.warp(block.timestamp + REVIEW);
        tick();
        loop();

        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(usdc.balanceOf(freelancer), USD * 9750 / 10_000);
        assertEq(usdc.balanceOf(feeTo), USD * 250 / 10_000);
        assertEq(usdc.balanceOf(address(escrow)), 0);
        assertEq(escrow.lockedToken(address(usdc)), 0);
        assertEq(rc.pendingCount(), 0);
        assertFalse(rc.cronActive());
    }

    function test_token_approve_paysAtOnce() public {
        uint256 id = _createT();
        _fundT(id);
        _submit(id);
        vm.prank(client);
        escrow.approve(id);
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        assertEq(usdc.balanceOf(freelancer), USD * 9750 / 10_000);
    }

    function test_token_noDelivery_refundsClientInUsdc() public {
        uint256 bal = usdc.balanceOf(client);
        uint256 id = _createT();
        _fundT(id);
        relay();
        vm.warp(block.timestamp + DELIVER);
        tick();
        loop();
        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Refunded));
        assertEq(usdc.balanceOf(client), bal);
    }

    function test_token_disputeSplit() public {
        uint256 id = _createT();
        _fundT(id);
        _submit(id);
        vm.prank(client);
        escrow.dispute(id, "half done");
        vm.prank(freelancer);
        escrow.proposeSplit(id, 6000);
        uint256 bal = usdc.balanceOf(client);
        vm.prank(client);
        escrow.acceptSplit(id, 6000);

        uint256 gross = USD * 6000 / 10_000;
        uint256 fee = gross * 250 / 10_000;
        assertEq(usdc.balanceOf(freelancer), gross - fee);
        assertEq(usdc.balanceOf(feeTo), fee);
        assertEq(usdc.balanceOf(client) - bal, USD - gross);
        assertEq(usdc.balanceOf(address(escrow)), 0);
    }

    function test_token_blacklistedFreelancer_callbackStillSettles_thenWithdraw() public {
        uint256 id = _createT();
        _fundT(id);
        _submit(id);
        vm.prank(client);
        escrow.approve(id);
        usdc.setBlacklisted(freelancer, true);
        loop(); // must not revert inside the callback

        assertEq(uint8(_status(id)), uint8(WorkLatchEscrow.Status.Released));
        uint256 owed = USD * 9750 / 10_000;
        assertEq(escrow.owedToken(address(usdc), freelancer), owed);
        assertEq(escrow.totalOwedToken(address(usdc)), owed);

        vm.prank(freelancer);
        vm.expectRevert(WorkLatchEscrow.TransferFailed.selector);
        escrow.withdrawToken(address(usdc));

        usdc.setBlacklisted(freelancer, false);
        vm.prank(freelancer);
        escrow.withdrawToken(address(usdc));
        assertEq(usdc.balanceOf(freelancer), owed);
        assertEq(escrow.totalOwedToken(address(usdc)), 0);
    }

    function test_token_noReturnValueTokenWorks() public {
        usdc.setNoReturn(true);
        uint256 id = _createT();
        _fundT(id);
        _submit(id);
        vm.prank(client);
        escrow.approve(id);
        loop();
        assertEq(usdc.balanceOf(freelancer), USD * 9750 / 10_000);
    }

    function test_token_gasBudgetUntouchedByTokenEscrow() public {
        uint256 budget = escrow.gasBudget();
        uint256 id = _createT();
        _fundT(id);
        assertEq(escrow.gasBudget(), budget);
    }

    function test_token_mixedJobsAccountedSeparately() public {
        uint256 e = _create();
        uint256 t = _createT();
        _fund(e);
        _fundT(t);
        assertEq(escrow.totalLocked(), AMOUNT);
        assertEq(escrow.lockedToken(address(usdc)), USD);
        relay();
        assertEq(rc.pendingCount(), 2);
        vm.warp(block.timestamp + DELIVER);
        tick();
        loop();
        assertEq(uint8(_status(e)), uint8(WorkLatchEscrow.Status.Refunded));
        assertEq(uint8(_status(t)), uint8(WorkLatchEscrow.Status.Refunded));
        assertEq(escrow.totalLocked(), 0);
        assertEq(escrow.lockedToken(address(usdc)), 0);
    }

    function testFuzz_token_splitConservesValue(uint16 bps, uint96 amt) public {
        bps = uint16(bound(bps, 0, 10_000));
        uint256 a = bound(amt, 1, 5_000e6);
        vm.prank(freelancer);
        uint256 id = escrow.createJobWithToken(client, address(usdc), a, DELIVER, REVIEW, "f");
        _fundT(id);
        _submit(id);
        vm.prank(client);
        escrow.dispute(id, "r");
        vm.prank(client);
        escrow.proposeSplit(id, bps);
        uint256 c0 = usdc.balanceOf(client);
        vm.prank(freelancer);
        escrow.acceptSplit(id, bps);
        assertEq(usdc.balanceOf(freelancer) + usdc.balanceOf(feeTo) + usdc.balanceOf(client) - c0, a);
        assertEq(usdc.balanceOf(address(escrow)), 0);
    }
}
