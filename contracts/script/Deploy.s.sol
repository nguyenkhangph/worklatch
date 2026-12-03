// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WorkLatchEscrow } from "../src/WorkLatchEscrow.sol";
import { WorkLatchReactive } from "../src/WorkLatchReactive.sol";

/// @notice Step 1, on the destination chain (Base Sepolia by default).
///   forge script script/Deploy.s.sol:DeployEscrow --rpc-url base_sepolia --broadcast
contract DeployEscrow is Script {
    /// @dev dev.reactive.network/origins-and-destinations
    address internal constant BASE_SEPOLIA_PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;

    function run() external returns (WorkLatchEscrow escrow) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address proxy = vm.envOr("CALLBACK_PROXY", BASE_SEPOLIA_PROXY);
        uint16 feeBps = uint16(vm.envOr("FEE_BPS", uint256(0)));
        address feeTo = vm.envOr("FEE_RECIPIENT", address(0));
        uint64 minReview = uint64(vm.envOr("MIN_REVIEW_SECONDS", uint256(60)));
        uint64 fallbackDelay = uint64(vm.envOr("FALLBACK_DELAY_SECONDS", uint256(1 days)));
        uint256 gasBudget = vm.envOr("ESCROW_GAS_BUDGET_WEI", uint256(0.02 ether));

        vm.startBroadcast(pk);
        escrow = new WorkLatchEscrow{ value: gasBudget }(proxy, feeBps, feeTo, minReview, fallbackDelay);
        vm.stopBroadcast();
        console.log("WorkLatchEscrow:", address(escrow));
    }
}

/// @notice Step 2, on Reactive Lasna (5318007).
///   ESCROW_ADDRESS=0x... forge script script/Deploy.s.sol:DeployReactive --rpc-url lasna --broadcast
contract DeployReactive is Script {
    uint256 internal constant CRON10 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;
    uint256 internal constant CRON100 = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;

    function run() external returns (WorkLatchReactive rc) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address escrow = vm.envAddress("ESCROW_ADDRESS");
        uint256 destChain = vm.envOr("DEST_CHAIN_ID", uint256(84532));
        uint256 cron = vm.envOr("CRON_INTERVAL", uint256(10)) == 100 ? CRON100 : CRON10;
        uint64 retry = uint64(vm.envOr("RETRY_SECONDS", uint256(30)));
        uint256 funding = vm.envOr("REACTIVE_FUND_WEI", uint256(0.5 ether)); // lREACT kept in the contract for coverDebt()

        vm.startBroadcast(pk);
        rc = new WorkLatchReactive{ value: funding }(destChain, escrow, cron, retry);
        vm.stopBroadcast();
        console.log("WorkLatchReactive:", address(rc));
    }
}
