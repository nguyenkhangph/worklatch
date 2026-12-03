// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { WorkLatchEscrow } from "../src/WorkLatchEscrow.sol";

/// @notice Regression for the first Sepolia run: the proxy forwarded only ~57.5k gas to
///         release() and every callback ran out of gas. Measures what release() needs.
contract GasBudgetTest is Test {
    address proxy = makeAddr("proxy");
    address rc = makeAddr("reactive");
    address fl = makeAddr("freelancer");
    address cl = makeAddr("client");
    WorkLatchEscrow e;

    function setUp() public {
        e = new WorkLatchEscrow(proxy, 250, makeAddr("fee"), 60, 1 days);
        e.setReactive(rc);
        vm.deal(cl, 1 ether);
        vm.prank(fl);
        e.createJob(address(0), 0.001 ether, 120, 60, "t");
        vm.prank(cl);
        e.fund{ value: 0.001 ether }(1);
        vm.prank(fl);
        e.submit(1, keccak256("w"), "ipfs://w");
        vm.warp(block.timestamp + 60);
    }

    function test_releaseFailsWith57kLikeOnSepolia() public {
        vm.prank(proxy);
        (bool ok,) = address(e).call{ gas: 57_542 }(abi.encodeCall(e.release, (rc, 1)));
        assertFalse(ok);
    }

    function test_releaseFitsComfortablyIn200k() public {
        vm.prank(proxy);
        uint256 g = gasleft();
        (bool ok,) = address(e).call{ gas: 200_000 }(abi.encodeCall(e.release, (rc, 1)));
        emit log_named_uint("gas used by release()", g - gasleft());
        assertTrue(ok);
        assertEq(uint8(e.getJob(1).status), uint8(WorkLatchEscrow.Status.Released));
    }
}
