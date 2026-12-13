// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// TEST-ONLY attacker used to demonstrate that SentientNodes.mintWithSignature()
// is protected
// against reentrancy. Compile with EVM version "paris" (same as the main contracts).
//
// Demo in Remix:
//   1. Deploy ReentrantMinter(<SentientNodes address>, <PortunusCoin address>).
//   2. Send it some PTC: PortunusCoin.transfer(<ReentrantMinter address>, 100000000000000000000).
//   3. Verify this contract as a student and obtain an oracle signature for its
//      address and metadata URI.
//   4. Call attack(uri, deadline, signature). It reverts with
//      ReentrancyGuardReentrantCall, proving that the nested mint is blocked.

import {IERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/IERC20.sol";

interface ISentientNodes {
    function mintWithSignature(string calldata metadataURI, uint256 deadline, bytes calldata signature)
        external
        returns (uint256);
}

contract ReentrantMinter {
    ISentientNodes private immutable nft;
    IERC20 private immutable ptc;
    bool private attacked;
    string private attackURI;
    uint256 private attackDeadline;
    bytes private attackSignature;

    constructor(address nft_, address ptc_) {
        nft = ISentientNodes(nft_);
        ptc = IERC20(ptc_);
    }

    function attack(string calldata metadataURI, uint256 deadline, bytes calldata signature) external {
        ptc.approve(address(nft), type(uint256).max);
        attackURI = metadataURI;
        attackDeadline = deadline;
        attackSignature = signature;
        nft.mintWithSignature(metadataURI, deadline, signature);
    }

    /// Called by _safeMint: tries to re-enter before the first call has finished.
    function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4) {
        if (!attacked) {
            attacked = true;
            nft.mintWithSignature(attackURI, attackDeadline, attackSignature);
        }
        return this.onERC721Received.selector;
    }
}
