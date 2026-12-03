// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Minimal 6-decimal ERC-20 with a USDC-style blacklist, an optional transfer fee
///         and an optional "no return value" mode (USDT-style), for the escrow tests.
contract MockUSDC {
    string public constant name = "Mock USDC";
    string public constant symbol = "USDC";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public blacklisted;
    uint256 public feeBps; // fee-on-transfer, 0 = normal token
    bool public noReturn;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function setBlacklisted(address a, bool b) external {
        blacklisted[a] = b;
    }

    function setFeeBps(uint256 b) external {
        feeBps = b;
    }

    function setNoReturn(bool b) external {
        noReturn = b;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        _move(msg.sender, to, a);
        return _ret();
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        require(allowance[f][msg.sender] >= a, "allowance");
        allowance[f][msg.sender] -= a;
        _move(f, to, a);
        return _ret();
    }

    function _move(address f, address to, uint256 a) internal {
        require(!blacklisted[f] && !blacklisted[to], "Blacklistable: account is blacklisted");
        require(balanceOf[f] >= a, "balance");
        balanceOf[f] -= a;
        uint256 fee = (a * feeBps) / 10_000;
        balanceOf[to] += a - fee;
    }

    function _ret() internal view returns (bool) {
        if (noReturn) {
            assembly {
                return(0, 0)
            }
        }
        return true;
    }
}
