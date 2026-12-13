// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Compile in Remix with EVM version "paris": Ganache 2.7 runs the Merge hardfork,
// which does not support the newer PUSH0 / MCOPY / TSTORE opcodes.

import {ERC721} from "@openzeppelin/contracts@5.4.0/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts@5.4.0/token/ERC721/extensions/ERC721URIStorage.sol";
import {Ownable} from "@openzeppelin/contracts@5.4.0/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts@5.4.0/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts@5.4.0/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts@5.4.0/utils/cryptography/ECDSA.sol";

interface IStudentRegistry {
    function isVerifiedStudent(address student) external view returns (bool);
}

/**
 * @title  SentientNodes (SNODE)
 * @notice AI-generated art NFT badges for the University Rewards program.
 *         Minting costs a fixed amount of PortunusCOIN (PTC).
 *
 * @dev    Mint flow (two transactions, standard ERC-20 "approve + pull" pattern):
 *           1. PortunusCoin.approve(<this contract>, mintPrice)
 *           2. SentientNodes.mintWithSignature("ipfs://<metadata CID>", deadline, signature)
 *         The artwork and metadata JSON live on IPFS; only the URI is stored
 *         on-chain. Because an IPFS CID is a hash of the content, the URI
 *         commits to the exact image and metadata that were generated.
 *
 *         Dynamic metadata: the owner or the designated AI oracle can "evolve" a
 *         node by pointing it at newly generated metadata. ERC721URIStorage emits
 *         the ERC-4906 MetadataUpdate event, so wallets and marketplaces refresh.
 */
contract SentientNodes is ERC721, ERC721URIStorage, Ownable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Constants & state
    // ---------------------------------------------------------------------

    /// @notice Hard cap on the collection size (scarcity).
    uint256 public constant MAX_SUPPLY = 1_000;
    uint256 public constant MAX_MINT_PRICE = 10_000 * 10 ** 18;
    uint256 public constant MAX_EVOLUTION_LEVEL = 3;

    /// @notice The ERC-20 token accepted as payment (PortunusCOIN). Fixed at deployment.
    IERC20 public immutable paymentToken;
    IStudentRegistry public immutable studentRegistry;

    /// @notice Price per mint, in PTC base units (50 PTC = 50 * 10^18).
    uint256 public mintPrice;

    /// @notice Receives mint payments. The university can later fund programme
    ///         reserves explicitly through PortunusCoin.allocateReserves().
    address public treasury;

    /// @notice Off-chain AI service allowed to evolve NFT metadata.
    address public aiOracle;

    /// @dev Token IDs start at 1 so that "0" never refers to a real NFT.
    uint256 private _nextTokenId = 1;
    bytes32 public constant MINT_TYPEHASH = keccak256(
        "MintBadge(address student,bytes32 metadataURIHash,uint256 nonce,uint256 deadline)"
    );
    mapping(address => uint256) public nonces;
    mapping(bytes32 => bool) public metadataUsed;
    mapping(uint256 => uint256) public nodeLevel;

    // ---------------------------------------------------------------------
    // Events & errors
    // ---------------------------------------------------------------------

    event NodeMinted(address indexed minter, uint256 indexed tokenId, string metadataURI, uint256 pricePaid);
    event NodeEvolved(uint256 indexed tokenId, string newMetadataURI);
    event MintPriceUpdated(uint256 newPrice);
    event TreasuryUpdated(address newTreasury);
    event AIOracleUpdated(address newOracle);

    error MaxSupplyReached();
    error InvalidMetadataURI();
    error ZeroAddress();
    error NotAuthorized();
    error SoulboundToken();
    error StudentNotVerified(address student);
    error InvalidSignature();
    error SignatureExpired(uint256 deadline);
    error MetadataAlreadyUsed();
    error InvalidMintPrice();
    error MaximumEvolutionReached(uint256 tokenId);

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    /**
     * @param paymentToken_ Address of the deployed PortunusCoin contract.
     * @param mintPrice_    Price in base units, e.g. 50000000000000000000 for 50 PTC.
     */
    constructor(address paymentToken_, uint256 mintPrice_)
        ERC721("SentientNodes", "SNODE")
        Ownable(msg.sender)
        EIP712("SentientNodes", "1")
    {
        if (paymentToken_ == address(0)) revert ZeroAddress();
        if (mintPrice_ == 0 || mintPrice_ > MAX_MINT_PRICE) revert InvalidMintPrice();

        paymentToken = IERC20(paymentToken_);
        studentRegistry = IStudentRegistry(paymentToken_);
        mintPrice = mintPrice_;
        treasury = msg.sender;
        aiOracle = msg.sender;
    }

    // ---------------------------------------------------------------------
    // Minting
    // ---------------------------------------------------------------------

    /**
     * @notice Pay `mintPrice` PTC and mint a new SentientNode.
     * @param  metadataURI IPFS URI of the AI-generated metadata JSON ("ipfs://<CID>").
     * @return tokenId     ID of the newly minted NFT.
     *
     * @dev    Security:
     *         - Checks-effects-interactions: the token ID counter is advanced
     *           before any external call.
     *         - nonReentrant: _safeMint calls onERC721Received on contract
     *           receivers, which could otherwise re-enter mintWithSignature().
     *         - safeTransferFrom reverts on failure, so an NFT is never minted
     *           without payment.
     */
    function mintWithSignature(
        string calldata metadataURI,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant returns (uint256 tokenId) {
        // Checks
        tokenId = _nextTokenId;
        if (tokenId > MAX_SUPPLY) revert MaxSupplyReached();
        if (!_isIpfsURI(metadataURI)) revert InvalidMetadataURI();
        if (!studentRegistry.isVerifiedStudent(msg.sender)) revert StudentNotVerified(msg.sender);
        if (block.timestamp > deadline) revert SignatureExpired(deadline);

        bytes32 uriHash = keccak256(bytes(metadataURI));
        if (metadataUsed[uriHash]) revert MetadataAlreadyUsed();
        uint256 nonce = nonces[msg.sender];
        bytes32 structHash = keccak256(abi.encode(MINT_TYPEHASH, msg.sender, uriHash, nonce, deadline));
        address signer = ECDSA.recover(_hashTypedDataV4(structHash), signature);
        if (signer != aiOracle) revert InvalidSignature();

        // Effects
        _nextTokenId = tokenId + 1;
        nonces[msg.sender] = nonce + 1;
        metadataUsed[uriHash] = true;
        nodeLevel[tokenId] = 1;

        // Interactions: pull PTC from the minter (requires prior approve()).
        paymentToken.safeTransferFrom(msg.sender, treasury, mintPrice);

        _safeMint(msg.sender, tokenId);
        _setTokenURI(tokenId, metadataURI);

        emit NodeMinted(msg.sender, tokenId, metadataURI, mintPrice);
    }

    // ---------------------------------------------------------------------
    // Dynamic metadata (AI oracle)
    // ---------------------------------------------------------------------

    /**
     * @notice Point an existing NFT at new AI-generated metadata, e.g. when the
     *         student earns a new achievement and the artwork "levels up".
     * @dev    Callable by the owner or the AI oracle. _setTokenURI emits the
     *         ERC-4906 MetadataUpdate event.
     */
    function evolveNode(uint256 tokenId, string calldata newMetadataURI) external {
        if (msg.sender != aiOracle && msg.sender != owner()) revert NotAuthorized();
        _requireOwned(tokenId); // reverts if the token does not exist
        if (!_isIpfsURI(newMetadataURI)) revert InvalidMetadataURI();
        if (nodeLevel[tokenId] >= MAX_EVOLUTION_LEVEL) revert MaximumEvolutionReached(tokenId);

        nodeLevel[tokenId] += 1;
        _setTokenURI(tokenId, newMetadataURI);

        emit NodeEvolved(tokenId, newMetadataURI);
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setMintPrice(uint256 newPrice) external onlyOwner {
        if (newPrice == 0 || newPrice > MAX_MINT_PRICE) revert InvalidMintPrice();
        mintPrice = newPrice;
        emit MintPriceUpdated(newPrice);
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        treasury = newTreasury;
        emit TreasuryUpdated(newTreasury);
    }

    /// @notice Set to address(0) to disable the oracle (owner can still evolve nodes).
    function setAIOracle(address newOracle) external onlyOwner {
        aiOracle = newOracle;
        emit AIOracleUpdated(newOracle);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Number of NFTs minted so far.
    function totalMinted() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    // ---------------------------------------------------------------------
    // Internal helpers
    // ---------------------------------------------------------------------

    /// @dev The local pipeline writes CIDv1 raw SHA-256 CIDs. Enforcing that
    ///      exact representation prevents arbitrary strings such as `ipfs://x`
    ///      from being committed as badge metadata.
    function _isIpfsURI(string calldata uri) private pure returns (bool) {
        bytes calldata b = bytes(uri);
        // "ipfs://" (7 bytes) + a 59-character CIDv1 raw multibase string.
        if (b.length != 66 || bytes7(b) != bytes7("ipfs://") || b[7] != "b") return false;
        for (uint256 i = 8; i < b.length; ++i) {
            bytes1 c = b[i];
            if (!((c >= "a" && c <= "z") || (c >= "2" && c <= "7"))) return false;
        }
        return true;
    }

    // ---------------------------------------------------------------------
    // Required overrides (ERC721 and ERC721URIStorage both define these)
    // ---------------------------------------------------------------------

    /// @dev Academic badges are soulbound (non-transferable). Only minting (_safeMint from address(0)) is allowed.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert SoulboundToken();
        }
        return super._update(to, tokenId, auth);
    }

    function tokenURI(uint256 tokenId) public view override(ERC721, ERC721URIStorage) returns (string memory) {
        return super.tokenURI(tokenId);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, ERC721URIStorage)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
