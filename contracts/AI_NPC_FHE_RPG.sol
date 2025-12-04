pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";


contract AINPCFHERPG is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;
    uint256 public cooldownSeconds;
    bool public paused;

    struct Batch {
        uint256 batchId;
        bool isOpen;
        uint256 interactionCount;
    }

    uint256 public currentBatchId;
    mapping(uint256 => Batch) public batches;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }

    mapping(uint256 => DecryptionContext) public decryptionContexts;

    struct NPCInteraction {
        euint32 playerId;
        euint32 npcId;
        euint32 dialogueHistoryHash;
        euint32 attitudeScore;
    }

    mapping(uint256 => mapping(uint256 => NPCInteraction)) public interactions; // batchId -> interactionIndex -> NPCInteraction
    mapping(uint256 => uint256) public batchInteractionCounts; // batchId -> count

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event CooldownSet(uint256 oldCooldown, uint256 newCooldown);
    event Paused(address account);
    event Unpaused(address account);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event InteractionSubmitted(address indexed provider, uint256 indexed batchId, uint256 indexed interactionIndex);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256[] cleartexts);

    error NotOwner();
    error NotProvider();
    error PausedState();
    error CooldownActive();
    error BatchClosedOrFull();
    error InvalidBatch();
    error ReplayAttempt();
    error StateMismatch();
    error InvalidProof();
    error NotInitialized();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedState();
        _;
    }

    modifier checkSubmissionCooldown() {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    modifier checkDecryptionCooldown() {
        if (block.timestamp < lastDecryptionRequestTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        isProvider[owner] = true;
        cooldownSeconds = 60; // Default cooldown
        currentBatchId = 1; // Start with batch 1
        _openBatch(currentBatchId);
    }

    function transferOwnership(address newOwner) public onlyOwner {
        address oldOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }

    function addProvider(address provider) public onlyOwner {
        isProvider[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) public onlyOwner {
        delete isProvider[provider];
        emit ProviderRemoved(provider);
    }

    function setCooldown(uint256 newCooldownSeconds) public onlyOwner {
        uint256 oldCooldown = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSet(oldCooldown, newCooldownSeconds);
    }

    function pause() public onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() public onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function _openBatch(uint256 batchId) internal {
        batches[batchId] = Batch({batchId: batchId, isOpen: true, interactionCount: 0});
        emit BatchOpened(batchId);
    }

    function closeBatch(uint256 batchId) public onlyOwner {
        if (batchId != currentBatchId) revert InvalidBatch();
        Batch storage batch = batches[batchId];
        if (!batch.isOpen) revert BatchClosedOrFull();
        batch.isOpen = false;
        emit BatchClosed(batchId);
        currentBatchId++;
        _openBatch(currentBatchId);
    }

    function submitInteraction(
        euint32 playerId,
        euint32 npcId,
        euint32 dialogueHistoryHash,
        euint32 attitudeScore
    ) external onlyProvider whenNotPaused checkSubmissionCooldown {
        uint256 batchId = currentBatchId;
        Batch storage batch = batches[batchId];
        if (!batch.isOpen) revert BatchClosedOrFull(); // Should not happen if currentBatchId is managed correctly

        uint256 interactionIndex = batch.interactionCount;
        interactions[batchId][interactionIndex] = NPCInteraction({
            playerId: playerId,
            npcId: npcId,
            dialogueHistoryHash: dialogueHistoryHash,
            attitudeScore: attitudeScore
        });
        batch.interactionCount++;

        lastSubmissionTime[msg.sender] = block.timestamp;
        emit InteractionSubmitted(msg.sender, batchId, interactionIndex);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 value) internal {
        if (!value.isInitialized()) revert NotInitialized();
    }

    function _requireInitialized(euint32 value) internal view {
        if (!value.isInitialized()) revert NotInitialized();
    }

    function requestBatchDecryption(uint256 batchId) external onlyProvider whenNotPaused checkDecryptionCooldown {
        Batch storage batch = batches[batchId];
        if (batch.interactionCount == 0) revert InvalidBatch(); // Or handle empty batches differently

        uint256 numInteractions = batch.interactionCount;
        bytes32[] memory cts = new bytes32[](numInteractions * 4); // 4 euint32 per interaction

        for (uint256 i = 0; i < numInteractions; i++) {
            NPCInteraction storage interaction = interactions[batchId][i];
            _requireInitialized(interaction.playerId);
            _requireInitialized(interaction.npcId);
            _requireInitialized(interaction.dialogueHistoryHash);
            _requireInitialized(interaction.attitudeScore);

            cts[i * 4 + 0] = interaction.playerId.toBytes32();
            cts[i * 4 + 1] = interaction.npcId.toBytes32();
            cts[i * 4 + 2] = interaction.dialogueHistoryHash.toBytes32();
            cts[i * 4 + 3] = interaction.attitudeScore.toBytes32();
        }

        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        decryptionContexts[requestId] = DecryptionContext({
            batchId: batchId,
            stateHash: stateHash,
            processed: false
        });

        lastDecryptionRequestTime[msg.sender] = block.timestamp;
        emit DecryptionRequested(requestId, batchId);
    }

    function myCallback(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        DecryptionContext storage context = decryptionContexts[requestId];
        if (context.processed) revert ReplayAttempt();

        uint256 batchId = context.batchId;
        Batch storage batch = batches[batchId];
        if (batch.interactionCount == 0) revert InvalidBatch();

        uint256 numInteractions = batch.interactionCount;
        uint256 expectedCleartextsLength = numInteractions * 4 * 32; // 4 uints, 32 bytes each
        if (cleartexts.length != expectedCleartextsLength) revert InvalidProof(); // Basic check

        bytes32[] memory currentCts = new bytes32[](numInteractions * 4);
        for (uint256 i = 0; i < numInteractions; i++) {
            NPCInteraction storage interaction = interactions[batchId][i];
            currentCts[i * 4 + 0] = interaction.playerId.toBytes32();
            currentCts[i * 4 + 1] = interaction.npcId.toBytes32();
            currentCts[i * 4 + 2] = interaction.dialogueHistoryHash.toBytes32();
            currentCts[i * 4 + 3] = interaction.attitudeScore.toBytes32();
        }
        bytes32 currentStateHash = _hashCiphertexts(currentCts);

        if (currentStateHash != context.stateHash) revert StateMismatch();
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) revert InvalidProof();

        uint256[] memory decryptedValues = new uint256[](numInteractions * 4);
        for (uint256 i = 0; i < decryptedValues.length; i++) {
            decryptedValues[i] = uint256(uint32(bytes4(cleartexts[i * 32 : (i + 1) * 32])));
        }
        context.processed = true;
        emit DecryptionCompleted(requestId, batchId, decryptedValues);
    }
}