// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";

/// @notice Stand-in for the Reactive system contract (0x8888...8888) in Foundry tests.
///         Records subscriptions and callback requests so tests can replay them.
contract MockSystem {
    struct Sub {
        uint256 chainId;
        address contract_;
        uint256 topic0;
    }

    struct Cb {
        address requester;
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    Sub[] public subs;
    Cb[] internal _cbs;
    mapping(address => uint256) public debtOf;

    function subscribe(uint256 chainId_, address contract_, uint256 topic0_, uint256, uint256, uint256) external {
        subs.push(Sub(chainId_, contract_, topic0_));
    }

    function unsubscribe(uint256 chainId_, address contract_, uint256 topic0_, uint256, uint256, uint256) external {
        for (uint256 i = 0; i < subs.length; i++) {
            Sub memory s = subs[i];
            if (s.chainId == chainId_ && s.contract_ == contract_ && s.topic0 == topic0_) {
                subs[i] = subs[subs.length - 1];
                subs.pop();
                return;
            }
        }
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory c) external {
        require(c.gasLimit >= 100_000, "gas limit below network minimum");
        _cbs.push(Cb(msg.sender, c.chainId, c.recipient, c.gasLimit, c.payload));
    }

    function debt(address c) external view returns (uint256) {
        return debtOf[c];
    }

    function setDebt(address c, uint256 d) external {
        debtOf[c] = d;
    }

    function isSubscribed(uint256 chainId_, address contract_, uint256 topic0_) external view returns (bool) {
        for (uint256 i = 0; i < subs.length; i++) {
            if (subs[i].chainId == chainId_ && subs[i].contract_ == contract_ && subs[i].topic0 == topic0_) return true;
        }
        return false;
    }

    function subCount() external view returns (uint256) {
        return subs.length;
    }

    function cbCount() external view returns (uint256) {
        return _cbs.length;
    }

    function cb(uint256 i) external view returns (Cb memory) {
        return _cbs[i];
    }

    receive() external payable { }
}
