// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Compile in Remix with EVM version "paris": Ganache 2.7 runs the Merge hardfork,
// which does not support the newer PUSH0 / MCOPY / TSTORE opcodes.

// Imports are pinned to an exact OpenZeppelin release so the contract always
// compiles the same way in Remix, regardless of future library updates.
import {ERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts@5.4.0/access/Ownable.sol";

/**
 * @title  PortunusCOIN (PTC)
 * @notice University Rewards token. Students earn PTC for academic achievements
 *         (or claim it from the public faucet on testnet) and spend it to mint
 *         SentientNodes AI-art NFT badges.
 *
 * @dev    Tokenomics:
 *         - The total supply is FIXED at 1,000,000 PTC. Everything is minted once
 *           in the constructor and there is no public mint function, so nobody
 *           (not even the owner) can ever inflate the supply.
 *         - 500,000 PTC go to the deployer (the university treasury).
 *         - 500,000 PTC are held by this contract: 250,000 PTC for the verified
 *           student faucet and 250,000 PTC for merit rewards. The two budgets
 *           are accounted independently so a faucet drain cannot consume merit
 *           funds. Extra tokens sent to this contract must be explicitly
 *           allocated by the university owner.
 */
contract PortunusCoin is ERC20, Ownable {
    // ---------------------------------------------------------------------
    // Constants & state
    // ---------------------------------------------------------------------

    /// @notice Fixed total supply: 1,000,000 PTC (18 decimals).
    uint256 public constant INITIAL_SUPPLY = 1_000_000 * 10 ** 18;

    /// @notice Total tokens held by this contract for the two university programmes.
    uint256 public constant PROGRAM_RESERVE = 500_000 * 10 ** 18;
    uint256 public constant INITIAL_FAUCET_RESERVE = 250_000 * 10 ** 18;
    uint256 public constant INITIAL_MERIT_RESERVE = 250_000 * 10 ** 18;

    /// @notice Amount sent per faucet claim (default 100 PTC).
    uint256 public faucetAmount = 100 * 10 ** 18;

    /// @notice Minimum time between two claims from the same address (default 24h).
    uint256 public faucetCooldown = 1 days;

    /// @notice Timestamp of each address's last faucet claim.
    mapping(address => uint256) public lastClaimAt;
    mapping(address => bool) public isVerifiedStudent;

    /// @notice Independently accounted budgets. A faucet drain cannot consume merit rewards.
    uint256 public faucetReserveAmount = INITIAL_FAUCET_RESERVE;
    uint256 public meritReserveAmount = INITIAL_MERIT_RESERVE;

    // ---------------------------------------------------------------------
    // Events & errors
    // ---------------------------------------------------------------------

    event FaucetClaimed(address indexed claimer, uint256 amount);
    event StudentRewarded(address indexed student, uint256 amount, string reason);
    event FaucetSettingsUpdated(uint256 amount, uint256 cooldown);
    event StudentVerificationUpdated(address indexed student, bool verified);
    event ReservesAllocated(uint256 faucetAmount, uint256 meritAmount);

    /// @dev Custom errors are cheaper than revert strings and show up decoded in Remix.
    error FaucetCooldownActive(uint256 nextClaimAt);
    error InsufficientReserve(uint256 available, uint256 requested);
    error InvalidFaucetSettings();
    error StudentNotVerified(address student);
    error InvalidReward();

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    /// @dev The deployer becomes the owner (e.g. the professor or project admin).
    constructor() ERC20("PortunusCOIN", "PTC") Ownable(msg.sender) {
        _mint(msg.sender, INITIAL_SUPPLY - PROGRAM_RESERVE);
        _mint(address(this), PROGRAM_RESERVE);
    }

    // ---------------------------------------------------------------------
    // Public faucet
    // ---------------------------------------------------------------------

    /**
     * @notice Claim free test tokens. Limited to one claim per address per cooldown.
     * @dev    Follows checks-effects-interactions: the claim timestamp is written
     *         before tokens move. _transfer is internal, so no external call happens.
     */
    function claimFaucet() external {
        if (!isVerifiedStudent[msg.sender]) revert StudentNotVerified(msg.sender);
        uint256 nextClaim = lastClaimAt[msg.sender] + faucetCooldown;
        if (block.timestamp < nextClaim) revert FaucetCooldownActive(nextClaim);

        uint256 available = faucetReserveAmount;
        if (available < faucetAmount) revert InsufficientReserve(available, faucetAmount);

        lastClaimAt[msg.sender] = block.timestamp;
        faucetReserveAmount = available - faucetAmount;
        _transfer(address(this), msg.sender, faucetAmount);

        emit FaucetClaimed(msg.sender, faucetAmount);
    }

    // ---------------------------------------------------------------------
    // Owner (university) functions
    // ---------------------------------------------------------------------

    /**
     * @notice Reward a student from the reserve, with an on-chain reason
     *         (e.g. "Top grade - Blockchain midterm"). The reason is stored in
     *         the event log, giving a public, tamper-proof record of the reward.
     * @param amount Amount in base units (1 PTC = 10^18 base units).
     */
    function rewardStudent(address student, uint256 amount, string calldata reason) external onlyOwner {
        if (!isVerifiedStudent[student]) revert StudentNotVerified(student);
        if (amount == 0 || bytes(reason).length == 0) revert InvalidReward();
        uint256 available = meritReserveAmount;
        if (available < amount) revert InsufficientReserve(available, amount);

        meritReserveAmount = available - amount;
        _transfer(address(this), student, amount);

        emit StudentRewarded(student, amount, reason);
    }

    /// @notice Change how much the faucet gives and how often (amount in base units, cooldown in seconds).
    function setFaucetSettings(uint256 newAmount, uint256 newCooldown) external onlyOwner {
        if (newAmount > 10_000 * 10 ** 18) revert InvalidFaucetSettings();
        if (newCooldown < 1 minutes || newCooldown > 30 days) revert InvalidFaucetSettings();

        faucetAmount = newAmount;
        faucetCooldown = newCooldown;

        emit FaucetSettingsUpdated(newAmount, newCooldown);
    }

    /// @notice Register or revoke a student's university wallet.
    function setStudentVerification(address student, bool verified) external onlyOwner {
        if (student == address(0)) revert ERC20InvalidReceiver(address(0));
        isVerifiedStudent[student] = verified;
        emit StudentVerificationUpdated(student, verified);
    }

    /// @notice Allocate PTC that was deliberately transferred into this contract.
    function allocateReserves(uint256 faucetAllocation, uint256 meritAllocation) external onlyOwner {
        uint256 unallocated = balanceOf(address(this)) - faucetReserveAmount - meritReserveAmount;
        uint256 requested = faucetAllocation + meritAllocation;
        if (unallocated < requested) revert InsufficientReserve(unallocated, requested);
        faucetReserveAmount += faucetAllocation;
        meritReserveAmount += meritAllocation;
        emit ReservesAllocated(faucetAllocation, meritAllocation);
    }

    // ---------------------------------------------------------------------
    // Views (handy for Remix and front-ends)
    // ---------------------------------------------------------------------

    /// @notice PTC budget available exclusively to the verified-student faucet.
    function faucetReserve() external view returns (uint256) {
        return faucetReserveAmount;
    }

    /// @notice PTC budget reserved exclusively for merit rewards.
    function meritReserve() external view returns (uint256) {
        return meritReserveAmount;
    }

    /// @notice Unix timestamp from which `account` can claim again (0 or past = now).
    function nextClaimTime(address account) external view returns (uint256) {
        return lastClaimAt[account] + faucetCooldown;
    }
}
