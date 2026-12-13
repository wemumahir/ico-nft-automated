// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title  PortunusICO
 * @notice Fixed-rate token crowdsale for PortunusCOIN (PTC) on Polygon Amoy / EVM.
 *         Buyers send native coin (POL / ETH) via buyTokens() and immediately receive
 *         `msg.value * rate` PTC base units from the contract's funded inventory.
 */
contract PortunusICO is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    uint256 public immutable rate;      // PTC base units per 1 wei paid (e.g. 1000 => 1 POL buys 1000 PTC)
    uint256 public immutable hardCap;   // Maximum wei accepted by the sale

    uint256 public totalRaised;
    uint256 public totalTokensSold;
    bool public saleOpen = true;

    event TokensPurchased(address indexed buyer, uint256 paidWei, uint256 tokensBought);
    event SaleClosed(uint256 totalRaisedWei, uint256 totalTokensSold);
    event FundsWithdrawn(address indexed recipient, uint256 amountWei);
    event UnsoldTokensWithdrawn(address indexed recipient, uint256 amountTokens);

    error SaleIsClosed();
    error SaleStillOpen();
    error ZeroPurchaseAmount();
    error HardCapExceeded(uint256 remainingWei, uint256 requestedWei);
    error InsufficientTokenInventory(uint256 availableTokens, uint256 requiredTokens);
    error InvalidConstructorArgs();
    error InvalidRecipient();
    error TransferFailed();

    constructor(
        address tokenAddress,
        uint256 tokensPerNativeCoin,
        uint256 hardCapWei
    ) Ownable(msg.sender) {
        if (tokenAddress == address(0) || tokensPerNativeCoin == 0 || hardCapWei == 0) {
            revert InvalidConstructorArgs();
        }
        token = IERC20(tokenAddress);
        rate = tokensPerNativeCoin;
        hardCap = hardCapWei;
    }

    receive() external payable {
        _purchase(msg.sender, msg.value);
    }

    function buyTokens() external payable nonReentrant {
        _purchase(msg.sender, msg.value);
    }

    function remainingCap() external view returns (uint256) {
        return hardCap - totalRaised;
    }

    function availableTokens() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    function closeSale() external onlyOwner {
        if (!saleOpen) revert SaleIsClosed();
        saleOpen = false;
        emit SaleClosed(totalRaised, totalTokensSold);
    }

    function withdrawFunds(address payable recipient) external onlyOwner nonReentrant {
        if (recipient == address(0)) revert InvalidRecipient();
        uint256 balance = address(this).balance;
        if (balance == 0) revert ZeroPurchaseAmount();
        (bool ok, ) = recipient.call{value: balance}("");
        if (!ok) revert TransferFailed();
        emit FundsWithdrawn(recipient, balance);
    }

    function withdrawUnsoldTokens(address recipient) external onlyOwner {
        if (saleOpen) revert SaleStillOpen();
        if (recipient == address(0)) revert InvalidRecipient();
        uint256 remaining = token.balanceOf(address(this));
        if (remaining == 0) revert InsufficientTokenInventory(0, 1);
        token.safeTransfer(recipient, remaining);
        emit UnsoldTokensWithdrawn(recipient, remaining);
    }

    function _purchase(address buyer, uint256 weiAmount) internal {
        if (!saleOpen) revert SaleIsClosed();
        if (weiAmount == 0) revert ZeroPurchaseAmount();
        uint256 remaining = hardCap - totalRaised;
        if (weiAmount > remaining) revert HardCapExceeded(remaining, weiAmount);

        uint256 tokensToBuy = weiAmount * rate;
        uint256 inventory = token.balanceOf(address(this));
        if (inventory < tokensToBuy) {
            revert InsufficientTokenInventory(inventory, tokensToBuy);
        }

        totalRaised += weiAmount;
        totalTokensSold += tokensToBuy;
        token.safeTransfer(buyer, tokensToBuy);

        emit TokensPurchased(buyer, weiAmount, tokensToBuy);
    }
}
