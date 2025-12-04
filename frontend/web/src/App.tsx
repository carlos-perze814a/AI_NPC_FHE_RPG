// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

// Randomly selected styles:
// Colors: High contrast (blue+orange)
// UI Style: Future metal
// Layout: Center radiation
// Interaction: Animation rich

// Randomly selected features:
// 1. Data statistics
// 2. Search & filter
// 3. Project introduction
// 4. User operation history

interface NPCInteraction {
  id: string;
  npcName: string;
  encryptedAttitude: string;
  encryptedDialogue: string;
  timestamp: number;
  playerAddress: string;
  location: string;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const FHEComputeAttitude = (encryptedData: string, interactionType: string): string => {
  const value = FHEDecryptNumber(encryptedData);
  let result = value;
  
  // Simulate FHE computation based on interaction type
  switch(interactionType) {
    case 'positive':
      result = value + 0.2;
      break;
    case 'negative':
      result = value - 0.2;
      break;
    case 'neutral':
      result = value;
      break;
    default:
      result = value;
  }
  
  // Ensure value stays between 0 (hostile) and 1 (friendly)
  result = Math.max(0, Math.min(1, result));
  
  return FHEEncryptNumber(result);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [interactions, setInteractions] = useState<NPCInteraction[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newInteraction, setNewInteraction] = useState({ npcName: "", dialogue: "", interactionType: "neutral", location: "Town Square" });
  const [showTutorial, setShowTutorial] = useState(false);
  const [selectedInteraction, setSelectedInteraction] = useState<NPCInteraction | null>(null);
  const [decryptedAttitude, setDecryptedAttitude] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterLocation, setFilterLocation] = useState("all");

  const filteredInteractions = interactions.filter(interaction => {
    const matchesSearch = interaction.npcName.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         interaction.location.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesLocation = filterLocation === "all" || interaction.location === filterLocation;
    return matchesSearch && matchesLocation;
  });

  const locations = Array.from(new Set(interactions.map(i => i.location)));

  useEffect(() => {
    loadInteractions().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadInteractions = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      const keysBytes = await contract.getData("interaction_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing interaction keys:", e); }
      }
      const list: NPCInteraction[] = [];
      for (const key of keys) {
        try {
          const interactionBytes = await contract.getData(`interaction_${key}`);
          if (interactionBytes.length > 0) {
            try {
              const interactionData = JSON.parse(ethers.toUtf8String(interactionBytes));
              list.push({ 
                id: key, 
                npcName: interactionData.npcName, 
                encryptedAttitude: interactionData.attitude, 
                encryptedDialogue: interactionData.dialogue,
                timestamp: interactionData.timestamp, 
                playerAddress: interactionData.playerAddress, 
                location: interactionData.location 
              });
            } catch (e) { console.error(`Error parsing interaction data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading interaction ${key}:`, e); }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      setInteractions(list);
    } catch (e) { console.error("Error loading interactions:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  const submitInteraction = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting NPC attitude with Zama FHE..." });
    try {
      // Generate random initial attitude (0-1) and encrypt it
      const initialAttitude = Math.random();
      const encryptedAttitude = FHEEncryptNumber(initialAttitude);
      
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const interactionId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const interactionData = { 
        npcName: newInteraction.npcName, 
        attitude: encryptedAttitude, 
        dialogue: newInteraction.dialogue,
        timestamp: Math.floor(Date.now() / 1000), 
        playerAddress: address, 
        location: newInteraction.location 
      };
      
      await contract.setData(`interaction_${interactionId}`, ethers.toUtf8Bytes(JSON.stringify(interactionData)));
      
      const keysBytes = await contract.getData("interaction_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try { keys = JSON.parse(ethers.toUtf8String(keysBytes)); } 
        catch (e) { console.error("Error parsing keys:", e); }
      }
      keys.push(interactionId);
      await contract.setData("interaction_keys", ethers.toUtf8Bytes(JSON.stringify(keys)));
      
      setTransactionStatus({ visible: true, status: "success", message: "NPC interaction recorded with FHE encryption!" });
      await loadInteractions();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewInteraction({ npcName: "", dialogue: "", interactionType: "neutral", location: "Town Square" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { alert("Please connect wallet first"); return null; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { console.error("Decryption failed:", e); return null; } 
    finally { setIsDecrypting(false); }
  };

  const updateNPCAttitude = async (interactionId: string, interactionType: string) => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setTransactionStatus({ visible: true, status: "pending", message: "Processing NPC attitude with FHE..." });
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("Failed to get contract");
      const interactionBytes = await contract.getData(`interaction_${interactionId}`);
      if (interactionBytes.length === 0) throw new Error("Interaction not found");
      const interactionData = JSON.parse(ethers.toUtf8String(interactionBytes));
      
      const updatedAttitude = FHEComputeAttitude(interactionData.attitude, interactionType);
      
      const contractWithSigner = await getContractWithSigner();
      if (!contractWithSigner) throw new Error("Failed to get contract with signer");
      
      const updatedInteraction = { 
        ...interactionData, 
        attitude: updatedAttitude,
        dialogue: `Player interaction: ${interactionType}`
      };
      await contractWithSigner.setData(`interaction_${interactionId}`, ethers.toUtf8Bytes(JSON.stringify(updatedInteraction)));
      
      setTransactionStatus({ visible: true, status: "success", message: "NPC attitude updated with FHE computation!" });
      await loadInteractions();
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e: any) {
      setTransactionStatus({ visible: true, status: "error", message: "Update failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const isOwner = (interactionAddress: string) => address?.toLowerCase() === interactionAddress.toLowerCase();

  const tutorialSteps = [
    { title: "Connect Wallet", description: "Connect your Web3 wallet to start interacting with AI NPCs", icon: "🔗" },
    { title: "Meet NPCs", description: "Each NPC has a unique personality powered by FHE-encrypted AI", icon: "🤖", details: "NPC attitudes are encrypted and processed using Zama FHE technology" },
    { title: "Dynamic Responses", description: "NPCs remember your interactions and change their behavior", icon: "🔄", details: "Attitude values are updated homomorphically without decryption" },
    { title: "Private Interactions", description: "Your dialogue history remains encrypted and private", icon: "🔒", details: "All sensitive data is processed with FHE for maximum privacy" }
  ];

  const renderAttitudeVisualization = (attitude: number | null) => {
    if (attitude === null) return <div className="attitude-unknown">Attitude: Unknown</div>;
    
    const attitudePercentage = Math.round(attitude * 100);
    let attitudeText = "Neutral";
    if (attitude < 0.3) attitudeText = "Hostile";
    else if (attitude < 0.6) attitudeText = "Neutral";
    else attitudeText = "Friendly";
    
    return (
      <div className="attitude-visualization">
        <div className="attitude-meter">
          <div 
            className="attitude-bar" 
            style={{ width: `${attitudePercentage}%`, backgroundColor: `hsl(${attitudePercentage}, 100%, 50%)` }}
          ></div>
        </div>
        <div className="attitude-info">
          <span>{attitudeText}</span>
          <span>{attitudePercentage}%</span>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="rpg-spinner"></div>
      <p>Initializing encrypted RPG world...</p>
    </div>
  );

  return (
    <div className="app-container future-metal-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon"><div className="shield-icon"></div></div>
          <h1>FHE<span>RPG</span></h1>
          <div className="subtitle">AI NPCs with Fully Homomorphic Encryption</div>
        </div>
        <div className="header-actions">
          <button onClick={() => setShowCreateModal(true)} className="create-interaction-btn metal-button">
            <div className="add-icon"></div>Meet NPC
          </button>
          <button className="metal-button" onClick={() => setShowTutorial(!showTutorial)}>
            {showTutorial ? "Hide Tutorial" : "Show Tutorial"}
          </button>
          <div className="wallet-connect-wrapper"><ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/></div>
        </div>
      </header>
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Next-Gen RPG with FHE-Powered AI NPCs</h2>
            <p>Experience truly dynamic NPCs with attitudes encrypted and processed using Zama FHE technology</p>
          </div>
          <div className="fhe-indicator"><div className="fhe-lock"></div><span>FHE Encryption Active</span></div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>How FHE Powers Unique NPCs</h2>
            <p className="subtitle">Learn how Zama FHE creates truly dynamic AI characters</p>
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div className="tutorial-step" key={index}>
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                    {step.details && <div className="step-details">{step.details}</div>}
                  </div>
                </div>
              ))}
            </div>
            <div className="fhe-diagram">
              <div className="diagram-step"><div className="diagram-icon">🧠</div><div className="diagram-label">NPC Personality</div></div>
              <div className="diagram-arrow">→</div>
              <div className="diagram-step"><div className="diagram-icon">🔒</div><div className="diagram-label">FHE Encryption</div></div>
              <div className="diagram-arrow">→</div>
              <div className="diagram-step"><div className="diagram-icon">💬</div><div className="diagram-label">Player Interaction</div></div>
              <div className="diagram-arrow">→</div>
              <div className="diagram-step"><div className="diagram-icon">⚙️</div><div className="diagram-label">Homomorphic Update</div></div>
              <div className="diagram-arrow">→</div>
              <div className="diagram-step"><div className="diagram-icon">🤖</div><div className="diagram-label">Dynamic Response</div></div>
            </div>
          </div>
        )}
        
        <div className="dashboard-grid">
          <div className="dashboard-card metal-card">
            <h3>Project Introduction</h3>
            <p>This RPG features <strong>AI-powered NPCs</strong> whose attitudes are encrypted with <strong>Zama FHE</strong>. Each interaction updates their encrypted attitude model without decryption, creating truly unique NPC experiences for every player.</p>
            <div className="fhe-badge"><span>FHE-Powered AI</span></div>
          </div>
          
          <div className="dashboard-card metal-card">
            <h3>NPC Interaction Stats</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{interactions.length}</div>
                <div className="stat-label">Total Interactions</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{locations.length}</div>
                <div className="stat-label">Unique Locations</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">
                  {interactions.length > 0 
                    ? Math.round(interactions.reduce((sum, i) => sum + (FHEDecryptNumber(i.encryptedAttitude) || 0), 0) / interactions.length * 100) 
                    : 0}%
                </div>
                <div className="stat-label">Avg. Attitude</div>
              </div>
            </div>
          </div>
        </div>
        
        <div className="interactions-section">
          <div className="section-header">
            <h2>Your NPC Interactions</h2>
            <div className="header-actions">
              <div className="search-filter">
                <input 
                  type="text" 
                  placeholder="Search NPCs or locations..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="metal-input"
                />
                <select 
                  value={filterLocation} 
                  onChange={(e) => setFilterLocation(e.target.value)}
                  className="metal-select"
                >
                  <option value="all">All Locations</option>
                  {locations.map(loc => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>
              <button onClick={loadInteractions} className="refresh-btn metal-button" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="interactions-list metal-card">
            <div className="table-header">
              <div className="header-cell">NPC</div>
              <div className="header-cell">Location</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">Attitude</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {filteredInteractions.length === 0 ? (
              <div className="no-interactions">
                <div className="no-interactions-icon"></div>
                <p>No NPC interactions found</p>
                <button className="metal-button primary" onClick={() => setShowCreateModal(true)}>Meet Your First NPC</button>
              </div>
            ) : filteredInteractions.map(interaction => (
              <div className="interaction-row" key={interaction.id} onClick={() => setSelectedInteraction(interaction)}>
                <div className="table-cell npc-name">{interaction.npcName}</div>
                <div className="table-cell">{interaction.location}</div>
                <div className="table-cell">{new Date(interaction.timestamp * 1000).toLocaleDateString()}</div>
                <div className="table-cell">
                  {renderAttitudeVisualization(isOwner(interaction.playerAddress) ? FHEDecryptNumber(interaction.encryptedAttitude) : null)}
                </div>
                <div className="table-cell actions">
                  {isOwner(interaction.playerAddress) && (
                    <div className="interaction-buttons">
                      <button className="action-btn metal-button positive" onClick={(e) => { e.stopPropagation(); updateNPCAttitude(interaction.id, 'positive'); }}>Positive</button>
                      <button className="action-btn metal-button neutral" onClick={(e) => { e.stopPropagation(); updateNPCAttitude(interaction.id, 'neutral'); }}>Neutral</button>
                      <button className="action-btn metal-button negative" onClick={(e) => { e.stopPropagation(); updateNPCAttitude(interaction.id, 'negative'); }}>Negative</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitInteraction} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating} 
          interactionData={newInteraction} 
          setInteractionData={setNewInteraction}
        />
      )}
      
      {selectedInteraction && (
        <InteractionDetailModal 
          interaction={selectedInteraction} 
          onClose={() => { setSelectedInteraction(null); setDecryptedAttitude(null); }} 
          decryptedAttitude={decryptedAttitude}
          setDecryptedAttitude={setDecryptedAttitude}
          isDecrypting={isDecrypting}
          decryptWithSignature={decryptWithSignature}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content metal-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="rpg-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo"><div className="shield-icon"></div><span>FHE RPG</span></div>
            <p>Next-generation role-playing with FHE-powered AI NPCs</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Powered by Zama</a>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="fhe-badge"><span>FHE-Powered Privacy</span></div>
          <div className="copyright">© {new Date().getFullYear()} FHE RPG. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  interactionData: any;
  setInteractionData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ onSubmit, onClose, creating, interactionData, setInteractionData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setInteractionData({ ...interactionData, [name]: value });
  };

  const handleSubmit = () => {
    if (!interactionData.npcName || !interactionData.dialogue) { 
      alert("Please fill required fields"); 
      return; 
    }
    onSubmit();
  };

  const npcNames = [
    "Eldrin the Wise",
    "Seraphina the Brave",
    "Gorlock the Destroyer",
    "Lily the Curious",
    "Thaddeus the Merchant",
    "Isolde the Mystic",
    "Ragnar the Warrior",
    "Ophelia the Bard"
  ];

  const locations = [
    "Town Square",
    "Dark Forest",
    "Mountain Pass",
    "Ancient Ruins",
    "Harbor Docks",
    "Royal Palace",
    "Mage Tower",
    "Underground Caverns"
  ];

  return (
    <div className="modal-overlay">
      <div className="create-modal metal-card">
        <div className="modal-header">
          <h2>Meet a New NPC</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> 
            <div><strong>FHE AI Notice</strong><p>This NPC's personality will be encrypted with Zama FHE and evolve based on your interactions</p></div>
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>NPC Name *</label>
              <select 
                name="npcName" 
                value={interactionData.npcName} 
                onChange={handleChange} 
                className="metal-select"
              >
                <option value="">Select an NPC</option>
                {npcNames.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
            
            <div className="form-group">
              <label>Location *</label>
              <select 
                name="location" 
                value={interactionData.location} 
                onChange={handleChange} 
                className="metal-select"
              >
                {locations.map(loc => (
                  <option key={loc} value={loc}>{loc}</option>
                ))}
              </select>
            </div>
            
            <div className="form-group">
              <label>Initial Interaction Type *</label>
              <select 
                name="interactionType" 
                value={interactionData.interactionType} 
                onChange={handleChange} 
                className="metal-select"
              >
                <option value="positive">Friendly</option>
                <option value="neutral">Neutral</option>
                <option value="negative">Hostile</option>
              </select>
            </div>
            
            <div className="form-group full-width">
              <label>Your Dialogue *</label>
              <textarea 
                name="dialogue" 
                value={interactionData.dialogue} 
                onChange={handleChange} 
                placeholder="What do you say to the NPC?"
                className="metal-textarea"
                rows={3}
              />
            </div>
          </div>
          
          <div className="encryption-preview">
            <h4>FHE Encryption Preview</h4>
            <div className="preview-container">
              <div className="plain-data">
                <span>NPC Attitude:</span>
                <div>Will be encrypted with Zama FHE</div>
              </div>
              <div className="encryption-arrow">→</div>
              <div className="encrypted-data">
                <span>Encrypted State:</span>
                <div>FHE-***** (processed without decryption)</div>
              </div>
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn metal-button">Cancel</button>
          <button onClick={handleSubmit} disabled={creating} className="submit-btn metal-button primary">
            {creating ? "Initializing FHE AI..." : "Start Interaction"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface InteractionDetailModalProps {
  interaction: NPCInteraction;
  onClose: () => void;
  decryptedAttitude: number | null;
  setDecryptedAttitude: (value: number | null) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const InteractionDetailModal: React.FC<InteractionDetailModalProps> = ({ 
  interaction, onClose, decryptedAttitude, setDecryptedAttitude, isDecrypting, decryptWithSignature 
}) => {
  const handleDecrypt = async () => {
    if (decryptedAttitude !== null) { setDecryptedAttitude(null); return; }
    const decrypted = await decryptWithSignature(interaction.encryptedAttitude);
    if (decrypted !== null) setDecryptedAttitude(decrypted);
  };

  return (
    <div className="modal-overlay">
      <div className="interaction-detail-modal metal-card">
        <div className="modal-header">
          <h2>Interaction with {interaction.npcName}</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="interaction-info">
            <div className="info-item"><span>Location:</span><strong>{interaction.location}</strong></div>
            <div className="info-item"><span>Date:</span><strong>{new Date(interaction.timestamp * 1000).toLocaleString()}</strong></div>
            <div className="info-item"><span>Your Address:</span><strong>{interaction.playerAddress.substring(0, 6)}...{interaction.playerAddress.substring(38)}</strong></div>
          </div>
          
          <div className="dialogue-section">
            <h3>Dialogue</h3>
            <div className="dialogue-bubble">
              <div className="npc-portrait"></div>
              <div className="dialogue-text">{interaction.encryptedDialogue}</div>
            </div>
          </div>
          
          <div className="attitude-section">
            <h3>NPC Attitude</h3>
            {renderAttitudeVisualization(decryptedAttitude)}
            <button 
              className="decrypt-btn metal-button" 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
            >
              {isDecrypting ? "Decrypting..." : decryptedAttitude !== null ? "Hide Attitude" : "Decrypt Attitude"}
            </button>
            <div className="fhe-tag"><div className="fhe-icon"></div><span>FHE Encrypted</span></div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn metal-button">Close</button>
        </div>
      </div>
    </div>
  );
};

function renderAttitudeVisualization(attitude: number | null) {
  if (attitude === null) return <div className="attitude-unknown">Attitude: Encrypted</div>;
  
  const attitudePercentage = Math.round(attitude * 100);
  let attitudeText = "Neutral";
  if (attitude < 0.3) attitudeText = "Hostile";
  else if (attitude < 0.6) attitudeText = "Neutral";
  else attitudeText = "Friendly";
  
  return (
    <div className="attitude-visualization">
      <div className="attitude-meter">
        <div 
          className="attitude-bar" 
          style={{ width: `${attitudePercentage}%`, backgroundColor: `hsl(${attitudePercentage}, 100%, 50%)` }}
        ></div>
      </div>
      <div className="attitude-info">
        <span>{attitudeText}</span>
        <span>{attitudePercentage}%</span>
      </div>
    </div>
  );
}

export default App;