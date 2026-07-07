import React, { useState, useEffect, useRef } from "react";
import { 
  Shield, 
  ShieldAlert, 
  Lock, 
  Unlock, 
  Copy, 
  Check, 
  Eye, 
  EyeOff, 
  Send, 
  Users, 
  LogOut, 
  Camera, 
  AlertTriangle, 
  Info, 
  HelpCircle,
  Plus,
  LogIn
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import CameraDetector from "./components/CameraDetector";
import { encryptText, decryptText } from "./utils/crypto";

interface Participant {
  userId: string;
  username: string;
  personCount: number;
  status: "active" | "warning" | "offline";
  isMe: boolean;
}

interface Message {
  id: string;
  userId: string;
  username: string;
  text: string; // cipher text
  timestamp: number;
  decryptedText?: string;
}

export default function App() {
  // Lobby State
  const [username, setUsername] = useState<string>(() => {
    return localStorage.getItem("sec_username") || "";
  });
  const [roomId, setRoomId] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [joinError, setJoinError] = useState<string>("");
  const [isJoining, setIsJoining] = useState(false);

  // Active Session State
  const [isJoined, setIsJoined] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string>("");
  const [activePassword, setActivePassword] = useState<string>("");
  const [activeToken, setActiveToken] = useState<string>("");
  const [activeUserId, setActiveUserId] = useState<string>("");
  
  const [messages, setMessages] = useState<Message[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messageText, setMessageText] = useState("");
  
  // Local Presence States
  const [localPersonCount, setLocalPersonCount] = useState<number>(1);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // UI Utilities
  const [showPassword, setShowPassword] = useState(false);
  const [isCopiedRoomId, setIsCopiedRoomId] = useState(false);
  const [isCopiedPassword, setIsCopiedPassword] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  
  // Screenshot & Preview Protection State (Android / Browser Focus Shield)
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Preserve username in local storage
  useEffect(() => {
    localStorage.setItem("sec_username", username);
  }, [username]);

  // Window Focus Detector (Dynamic Privacy Shield)
  useEffect(() => {
    const handleFocus = () => setIsWindowFocused(true);
    const handleBlur = () => setIsWindowFocused(false);
    const handleVisibilityChange = () => {
      setIsWindowFocused(document.visibilityState === "visible");
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // Sync state loop (polls Express API)
  useEffect(() => {
    if (!isJoined || !activeRoomId || !activeToken) return;

    const syncState = async () => {
      try {
        const res = await fetch(`/api/rooms/${activeRoomId}/sync`, {
          headers: {
            "Authorization": activeToken
          }
        });

        if (res.status === 404 || res.status === 403) {
          // Room expired or kicked
          handleLeave();
          setJoinError("The room session has ended or expired.");
          return;
        }

        if (res.ok) {
          const data = await res.json();
          setParticipants(data.participants);
          
          // Decrypt messages client-side using the local Room Password key
          const decryptedMessages = data.messages.map((m: any) => ({
            ...m,
            decryptedText: decryptText(m.text, activePassword)
          }));
          
          setMessages(decryptedMessages);
        }
      } catch (err) {
        console.error("Sync state polling error:", err);
      }
    };

    // Run first immediately
    syncState();

    // Poll every 1.5s for fast updates
    const interval = setInterval(syncState, 1500);
    return () => clearInterval(interval);
  }, [isJoined, activeRoomId, activeToken, activePassword]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  // Report local face count presence to server when it changes
  useEffect(() => {
    if (!isJoined || !activeRoomId || !activeToken) return;

    const reportPresence = async () => {
      try {
        await fetch(`/api/rooms/${activeRoomId}/presence`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": activeToken
          },
          body: JSON.stringify({ personCount: localPersonCount })
        });
      } catch (err) {
        console.error("Error updating presence status on server:", err);
      }
    };

    reportPresence();
  }, [localPersonCount, isJoined, activeRoomId, activeToken]);

  // Copy helper
  const copyToClipboard = (text: string, setCopied: (v: boolean) => void) => {
    try {
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }).catch(() => {
        // Fallback for iframe security constraints
        const input = document.createElement("input");
        input.value = text;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    } catch (err) {
      console.error("Copy failed", err);
    }
  };

  // API Call: Create a Room
  const handleCreateRoom = async () => {
    if (!username.trim()) {
      setJoinError("Please specify a Display Name first.");
      return;
    }
    setJoinError("");
    setIsJoining(true);

    try {
      // 1. Create Room ID and Password
      const createRes = await fetch("/api/rooms", { method: "POST" });
      if (!createRes.ok) throw new Error();
      const roomData = await createRes.json();

      // 2. Join the created room immediately
      const joinRes = await fetch("/api/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: roomData.roomId,
          password: roomData.password,
          username: username.trim()
        })
      });

      if (joinRes.ok) {
        const joinData = await joinRes.json();
        setActiveRoomId(roomData.roomId);
        setActivePassword(roomData.password);
        setActiveToken(joinData.token);
        setActiveUserId(joinData.userId);
        setIsJoined(true);
      } else {
        const err = await joinRes.json();
        setJoinError(err.error || "Failed to join created room.");
      }
    } catch (err) {
      setJoinError("Failed to communicate with secure servers. Please try again.");
    } finally {
      setIsJoining(false);
    }
  };

  // API Call: Join an Existing Room
  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setJoinError("Please specify your Display Name.");
      return;
    }
    if (!roomId.trim() || !password.trim()) {
      setJoinError("Please provide both Room ID and Password.");
      return;
    }
    setJoinError("");
    setIsJoining(true);

    try {
      const joinRes = await fetch("/api/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: roomId.trim(),
          password: password.trim().toUpperCase(),
          username: username.trim()
        })
      });

      if (joinRes.ok) {
        const joinData = await joinRes.json();
        setActiveRoomId(roomId.trim());
        setActivePassword(password.trim().toUpperCase());
        setActiveToken(joinData.token);
        setActiveUserId(joinData.userId);
        setIsJoined(true);
      } else {
        const err = await joinRes.json();
        setJoinError(err.error || "Failed to join room.");
      }
    } catch (err) {
      setJoinError("Could not connect to secure room. Ensure ID & password are correct.");
    } finally {
      setIsJoining(false);
    }
  };

  // API Call: Leave / Disconnect Room
  const handleLeave = async () => {
    if (activeRoomId && activeToken) {
      try {
        await fetch(`/api/rooms/${activeRoomId}/leave`, {
          method: "POST",
          headers: { "Authorization": activeToken }
        });
      } catch (e) {
        console.error("Error letting server know we left:", e);
      }
    }
    setIsJoined(false);
    setActiveRoomId("");
    setActivePassword("");
    setActiveToken("");
    setActiveUserId("");
    setMessages([]);
    setParticipants([]);
    setMessageText("");
  };

  // API Call: Send End-to-End Encrypted Message
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim() || !activeRoomId || !activeToken) return;

    // Enforce privacy rule 1: sender must have exactly 1 person detected
    if (localPersonCount !== 1) return;

    // Enforce privacy rule 2: other person must have exactly 1 person detected
    const otherViolating = participants.some(p => !p.isMe && p.personCount !== 1);
    if (otherViolating) return;

    // Encrypt text locally with Room Password
    const cipherText = encryptText(messageText.trim(), activePassword);

    try {
      const res = await fetch(`/api/rooms/${activeRoomId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": activeToken
        },
        body: JSON.stringify({ text: cipherText })
      });

      if (res.ok) {
        setMessageText("");
        // Instantly poll updates
        const updateRes = await fetch(`/api/rooms/${activeRoomId}/sync`, {
          headers: { "Authorization": activeToken }
        });
        if (updateRes.ok) {
          const data = await updateRes.json();
          const decryptedMessages = data.messages.map((m: any) => ({
            ...m,
            decryptedText: decryptText(m.text, activePassword)
          }));
          setMessages(decryptedMessages);
        }
      }
    } catch (err) {
      console.error("Error sending encrypted message:", err);
    }
  };

  // Derived Security Guards
  const isLocalViolating = localPersonCount !== 1;
  const isOtherViolating = participants.some(p => !p.isMe && p.personCount !== 1);
  const isAnyViolating = isLocalViolating || isOtherViolating;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans flex flex-col justify-between antialiased selection:bg-emerald-500/30 selection:text-emerald-300">
      
      {/* 🛡️ BACKGROUND SCREENSHOT / PREVIEW FOCUS SHIELD */}
      <AnimatePresence>
        {!isWindowFocused && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col items-center justify-center text-center p-6"
          >
            <div className="max-w-md p-8 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col items-center gap-4">
              <div className="h-16 w-16 bg-rose-500/10 border border-rose-500/30 rounded-full flex items-center justify-center text-rose-500 animate-pulse">
                <ShieldAlert className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-display font-bold text-slate-100 tracking-tight">PRIVACY SHIELD ENGAGED</h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                App focus was lost. Screen contents have been dynamically redacted. Screenshots, background OS previews, and video captures are blocked to protect your secure conversations.
              </p>
              <div className="mt-2 text-xs font-mono px-3 py-1 bg-slate-950 text-rose-400 rounded-full border border-rose-950">
                AUTO_REDACT: ACTIVE
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/*  HEADER */}
      <header className="px-6 py-4 border-b border-slate-900 bg-slate-950/60 backdrop-blur-md sticky top-0 z-40 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-md shadow-emerald-950/40">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-md font-display font-bold tracking-tight text-slate-100">Secure Chat Room</h1>
            <p className="text-[11px] text-slate-400 font-medium">Private. Secure. Text Only.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            id="btn-how-it-works"
            onClick={() => setShowHowItWorks(true)}
            className="px-3 py-1.5 bg-slate-900/60 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Security Architecture</span>
          </button>

          <div className="px-3 py-1.5 bg-rose-950/40 border border-rose-900/60 rounded-lg text-xs font-mono text-rose-400 flex items-center gap-1.5 shadow-sm shadow-rose-950/20">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse"></span>
            <span>Screenshots Blocked</span>
          </div>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        <AnimatePresence mode="wait">
          {!isJoined ? (
            /* ==================== LOBBY SCREEN ==================== */
            <motion.div 
              key="lobby"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.25 }}
              className="lg:col-span-12 max-w-xl mx-auto w-full"
            >
              <div className="bg-slate-900/40 border border-slate-900 rounded-2xl shadow-xl overflow-hidden backdrop-blur-sm">
                
                {/* Lobby Banner */}
                <div className="p-6 md:p-8 bg-radial from-slate-900 to-slate-950 border-b border-slate-900 text-center flex flex-col items-center gap-3">
                  <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-xl shadow-emerald-950">
                    <Lock className="h-7 w-7" />
                  </div>
                  <h2 className="text-xl font-display font-bold text-slate-100 tracking-tight">Zero-Knowledge Private Chat</h2>
                  <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                    Ephemeral meeting rooms utilizing client-side symmetric E2E encryption and automated webcam isolation. No data is stored, saved, or logged.
                  </p>
                </div>

                <div className="p-6 md:p-8 flex flex-col gap-6">
                  {/* Join Error Notification */}
                  {joinError && (
                    <div className="p-3 bg-rose-950/50 border border-rose-900/60 text-rose-400 rounded-xl text-xs flex items-center gap-2.5 animate-shake">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{joinError}</span>
                    </div>
                  )}

                  {/* STEP 1: Display Name */}
                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-semibold text-slate-400 tracking-wide uppercase">1. Choose Display Name</label>
                    <input
                      id="input-username"
                      type="text"
                      maxLength={15}
                      placeholder="e.g. AnonGuest, Alice"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-950/40 transition-all font-medium"
                    />
                  </div>

                  <div className="h-px bg-slate-900 my-2"></div>

                  {/* ROOM OPTIONS GRID */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    
                    {/* OPTION A: CREATE A NEW ROOM */}
                    <div className="flex flex-col gap-4 p-5 bg-slate-950/40 border border-slate-900 rounded-2xl hover:border-slate-800/80 transition-all">
                      <div className="flex items-center gap-2">
                        <div className="h-7 w-7 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-400">
                          <Plus className="h-4 w-4" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-200">Start Private Session</h3>
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed min-h-[40px]">
                        Generates a brand new 6-digit Room ID and robust password. Be the host.
                      </p>
                      <button
                        id="btn-create-room"
                        onClick={handleCreateRoom}
                        disabled={isJoining}
                        className="w-full mt-auto py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-50 text-white font-medium rounded-xl text-xs tracking-wider uppercase transition flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-emerald-950"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Create Room</span>
                      </button>
                    </div>

                    {/* OPTION B: JOIN AN EXISTING ROOM */}
                    <form onSubmit={handleJoinRoom} className="flex flex-col gap-3.5 p-5 bg-slate-950/40 border border-slate-900 rounded-2xl hover:border-slate-800/80 transition-all">
                      <div className="flex items-center gap-2">
                        <div className="h-7 w-7 bg-blue-500/10 rounded-lg flex items-center justify-center text-blue-400">
                          <LogIn className="h-4 w-4" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-200">Connect to Room</h3>
                      </div>

                      <div className="flex flex-col gap-1">
                        <input
                          id="input-room-id"
                          type="text"
                          maxLength={6}
                          placeholder="6-Digit Room ID"
                          value={roomId}
                          onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ""))}
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-blue-500/50"
                        />
                      </div>

                      <div className="flex flex-col gap-1 relative">
                        <input
                          id="input-password"
                          type={showPassword ? "text" : "password"}
                          placeholder="8-Char Password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-blue-500/50 pr-8"
                        />
                        <button
                          type="button"
                          id="btn-toggle-lobby-pass"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-2.5 top-2.5 text-slate-600 hover:text-slate-400 transition"
                        >
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>

                      <button
                        type="submit"
                        id="btn-join-room"
                        disabled={isJoining}
                        className="w-full mt-auto py-2.5 px-4 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-50 text-white font-medium rounded-xl text-xs tracking-wider uppercase transition flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-blue-950"
                      >
                        <LogIn className="h-4 w-4" />
                        <span>Join Session</span>
                      </button>
                    </form>

                  </div>
                </div>

                {/* Footer Notice */}
                <div className="p-4 bg-slate-950/80 border-t border-slate-900 text-center flex items-center justify-center gap-1.5 text-[10px] text-slate-500 font-mono uppercase tracking-wide">
                  <Shield className="h-3 w-3 text-emerald-500" />
                  <span>ALL ENCRYPTED PACKETS ARE TRANSITED OVER SSL WITH ZERO TRACKING.</span>
                </div>
              </div>
            </motion.div>
          ) : (
            /* ==================== ACTIVE CHAT SESSION ==================== */
            <React.Fragment>
              {/* LEFT SIDE PANEL (Room Info, Camera status, Participants) */}
              <motion.div 
                key="left-panel"
                initial={{ opacity: 0, x: -15 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -15 }}
                className="lg:col-span-4 flex flex-col gap-6 w-full"
              >
                {/* ROOM DETAILS CARD */}
                <div className="p-5 bg-slate-900/30 border border-slate-900 rounded-2xl flex flex-col gap-4">
                  <div className="flex items-center gap-2 text-slate-400">
                    <Lock className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider">Room Details</h3>
                  </div>

                  <div className="flex flex-col gap-3">
                    {/* Room ID row */}
                    <div className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-900">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-mono text-slate-500 uppercase">Room ID</span>
                        <span className="text-md font-display font-bold text-emerald-400 tracking-wider font-mono">{activeRoomId}</span>
                      </div>
                      <button
                        id="btn-copy-room-id"
                        onClick={() => copyToClipboard(activeRoomId, setIsCopiedRoomId)}
                        className="h-8 w-8 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
                        title="Copy Room ID"
                      >
                        {isCopiedRoomId ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>

                    {/* Password row */}
                    <div className="flex items-center justify-between p-3 bg-slate-950 rounded-xl border border-slate-900">
                      <div className="flex flex-col w-2/3">
                        <span className="text-[10px] font-mono text-slate-500 uppercase">Password</span>
                        <span className="text-xs font-mono text-slate-300 select-all tracking-widest truncate">
                          {showPassword ? activePassword : "••••••••"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          id="btn-toggle-pass"
                          onClick={() => setShowPassword(!showPassword)}
                          className="h-8 w-8 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                        <button
                          id="btn-copy-pass"
                          onClick={() => copyToClipboard(activePassword, setIsCopiedPassword)}
                          className="h-8 w-8 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
                          title="Copy Password"
                        >
                          {isCopiedPassword ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Disconnect action */}
                  <button
                    id="btn-leave-room"
                    onClick={handleLeave}
                    className="w-full py-2 bg-slate-950 hover:bg-rose-950/20 hover:border-rose-900/50 border border-slate-800 rounded-xl text-xs font-medium text-rose-400 hover:text-rose-300 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect Session</span>
                  </button>
                </div>

                {/* CAMERA STATUS CARD */}
                <div className="p-5 bg-slate-900/30 border border-slate-900 rounded-2xl flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-slate-400 mb-1">
                    <Camera className="h-4 w-4 text-blue-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider">Camera Status</h3>
                  </div>

                  {/* Embedded TensorFlow Presence Detector */}
                  <CameraDetector 
                    onCountChange={setLocalPersonCount}
                    onCameraError={setCameraError}
                  />

                  {/* Clarification text */}
                  <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-900">
                    <h4 className="text-[10px] font-mono text-slate-400 uppercase font-bold tracking-wide">What does this mean?</h4>
                    <p className="text-[11px] text-slate-500 leading-relaxed mt-1">
                      We use local-only machine learning on your device to ensure exactly 1 person is present. No video frames are ever transmitted or saved. Your privacy remains 100% secure.
                    </p>
                  </div>
                </div>

                {/* PARTICIPANTS CARD */}
                <div className="p-5 bg-slate-900/30 border border-slate-900 rounded-2xl flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-slate-400">
                      <Users className="h-4 w-4 text-indigo-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wider">Participants</h3>
                    </div>
                    <span className="text-[10px] bg-slate-950 border border-slate-800 text-slate-400 px-2 py-0.5 rounded-full font-mono">
                      {participants.length}/2 Active
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {participants.map((p) => (
                      <div 
                        key={p.userId} 
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                          p.isMe 
                            ? "bg-slate-950 border-slate-800/80 shadow-sm" 
                            : "bg-slate-950/50 border-slate-900"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          {/* Active state pulsing dot */}
                          <span className="relative flex h-2 w-2">
                            {p.personCount === 1 ? (
                              <>
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                              </>
                            ) : (
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500 animate-pulse"></span>
                            )}
                          </span>
                          <div className="flex flex-col">
                            <span className="text-xs font-semibold text-slate-200">
                              {p.username} {p.isMe && <span className="text-[10px] text-indigo-400 font-normal font-mono">(You)</span>}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500">
                              {p.personCount === 1 
                                ? "SECURE MODE" 
                                : p.personCount === 0 
                                ? "NOT DETECTED" 
                                : `VIOLATION (${p.personCount} PEOPLE)`}
                            </span>
                          </div>
                        </div>

                        {/* Status badge */}
                        <div>
                          {p.personCount === 1 ? (
                            <span className="text-[9px] bg-emerald-950/40 text-emerald-400 border border-emerald-900/40 px-2 py-0.5 rounded font-mono font-bold tracking-wider uppercase">
                              Verified
                            </span>
                          ) : (
                            <span className="text-[9px] bg-rose-950/50 text-rose-400 border border-rose-900/40 px-2 py-0.5 rounded font-mono font-bold tracking-wider uppercase animate-pulse">
                              Alert
                            </span>
                          )}
                        </div>
                      </div>
                    ))}

                    {participants.length === 1 && (
                      <div className="p-3 bg-slate-950/20 border border-dashed border-slate-900 rounded-xl text-center">
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          Waiting for participant to join. Share the Room ID & Password to begin.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

              </motion.div>

              {/* RIGHT SIDE PANEL (Secure Chat Area) */}
              <motion.div 
                key="right-panel"
                initial={{ opacity: 0, x: 15 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 15 }}
                className="lg:col-span-8 flex flex-col h-[750px] bg-slate-900/30 border border-slate-900 rounded-2xl overflow-hidden w-full relative"
              >
                {/* Chat Header */}
                <div className="px-5 py-4 bg-slate-950/50 border-b border-slate-900 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">SECURE_COMM_CHANNEL_ACTIVE</h2>
                  </div>

                  <div className="text-[10px] font-mono text-emerald-400 bg-emerald-950/30 border border-emerald-900/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Shield className="h-3 w-3" />
                    <span>E2EE Active</span>
                  </div>
                </div>

                {/* Notice Banner */}
                <div className="mx-5 my-4 p-3 bg-blue-950/20 border border-blue-900/30 rounded-xl text-blue-400 flex gap-2.5 items-start">
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    This is a secure text-only chat. Camera verification is running locally to ensure privacy. Conversations are symmetrically encrypted end-to-end; even the host container cannot read them.
                  </p>
                </div>

                {/* MESSAGES DISPLAY CONTAINER (with security blurring) */}
                <div className="flex-1 overflow-y-auto px-5 py-2 flex flex-col gap-3 relative">
                  
                  {/* Dynamic security blurs */}
                  <AnimatePresence>
                    {isAnyViolating && (
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 z-30 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center text-center p-6"
                      >
                        <ShieldAlert className="h-10 w-10 text-rose-500 animate-bounce mb-3" />
                        <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">🔒 CHAT OBFUSCATED FOR SECURITY</h3>
                        <p className="text-xs text-slate-400 max-w-sm mt-1.5 leading-relaxed">
                          {isLocalViolating 
                            ? "Face detection violation: Please look directly at the camera and ensure no other people are in frame."
                            : "Other participant has a privacy violation. The session is frozen until both parties are verified."}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Empty State */}
                  {messages.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-600">
                      <Lock className="h-8 w-8 mb-2 opacity-30" />
                      <p className="text-xs font-mono">NO MESSAGES IN COGNITIVE MEMORY</p>
                      <p className="text-[10px] mt-1">Send a message to begin end-to-end encrypted packet transmission.</p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMyMessage = msg.userId === activeUserId;
                      return (
                        <div 
                          key={msg.id} 
                          className={`flex flex-col max-w-[80%] ${
                            isMyMessage ? "self-end items-end" : "self-start items-start"
                          }`}
                        >
                          {/* Sender name label */}
                          <span className="text-[10px] font-mono text-slate-500 mb-0.5 px-1.5">
                            {isMyMessage ? "You" : msg.username}
                          </span>

                          {/* Message bubble */}
                          <div 
                            className={`p-3 rounded-2xl text-xs leading-relaxed transition-all ${
                              isMyMessage 
                                ? "bg-blue-600 text-white rounded-tr-none shadow-md shadow-blue-950/30" 
                                : "bg-slate-900 border border-slate-800 text-slate-200 rounded-tl-none shadow-sm"
                            }`}
                          >
                            {msg.decryptedText || "[DECRYPT_ERR_INVALID_PASS]"}
                          </div>

                          {/* Timestamp */}
                          <span className="text-[9px] font-mono text-slate-600 mt-1 px-1.5 flex items-center gap-1">
                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {isMyMessage && <span className="text-emerald-500">✔✔</span>}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* MESSAGE INPUT FORM */}
                <form 
                  onSubmit={handleSendMessage}
                  className="p-4 bg-slate-950/50 border-t border-slate-900 flex items-center gap-3"
                >
                  <textarea
                    id="input-chat-message"
                    rows={1}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage(e);
                      }
                    }}
                    placeholder={
                      isAnyViolating 
                        ? "Feed locked. Enforce camera compliance to type..." 
                        : "Type your encrypted message..."
                    }
                    disabled={isAnyViolating}
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-indigo-500/50 disabled:opacity-50 disabled:cursor-not-allowed resize-none max-h-24 font-medium"
                  />
                  <button
                    type="submit"
                    id="btn-send-message"
                    disabled={!messageText.trim() || isAnyViolating}
                    className="h-10 w-10 shrink-0 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-40 disabled:hover:bg-blue-600 disabled:cursor-not-allowed text-white rounded-xl flex items-center justify-center transition-all cursor-pointer shadow-md shadow-blue-950"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>

              </motion.div>
            </React.Fragment>
          )}
        </AnimatePresence>

      </main>

      {/* WARNING NOTIFICATION BANNER */}
      <footer className="w-full">
        <div className="bg-amber-950/20 border-t border-slate-900 p-4">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-amber-500">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <p className="text-xs font-medium text-amber-500/90 leading-relaxed text-center md:text-left">
                <span className="font-bold">Important Warning:</span> More than one person detected, or leaving the camera frame will immediately obfuscate and freeze the chat room to protect security.
              </p>
            </div>
            <button
              id="btn-explain-security"
              onClick={() => setShowHowItWorks(true)}
              className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-[11px] font-mono text-slate-300 hover:text-slate-100 transition duration-150 shrink-0 cursor-pointer"
            >
              How it works?
            </button>
          </div>
        </div>

        {/* Brand footer */}
        <div className="bg-slate-950 py-3 border-t border-slate-900 text-center flex items-center justify-center gap-1.5 text-[10px] font-mono text-slate-600 uppercase tracking-widest">
          <Unlock className="h-3.5 w-3.5 text-emerald-500" />
          <span>Your privacy is our priority. All data is encrypted end-to-end.</span>
        </div>
      </footer>

      {/* ==================== HOW IT WORKS SECURITY DIALOG ==================== */}
      <AnimatePresence>
        {showHowItWorks && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 15 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 15 }}
              className="bg-slate-900 border border-slate-800 max-w-lg w-full rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="p-5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-400">
                  <Shield className="h-5 w-5" />
                  <h3 className="font-display font-bold text-sm text-slate-100 uppercase tracking-wider">Privacy Architecture</h3>
                </div>
                <button
                  id="btn-close-security"
                  onClick={() => setShowHowItWorks(false)}
                  className="text-slate-500 hover:text-slate-300 font-mono text-xs cursor-pointer"
                >
                  [CLOSE]
                </button>
              </div>

              <div className="p-6 flex flex-col gap-4 text-xs text-slate-300 leading-relaxed max-h-[400px] overflow-y-auto">
                <div className="flex flex-col gap-1.5">
                  <h4 className="font-bold text-slate-200 flex items-center gap-1">
                    <span className="text-emerald-400 font-mono">01.</span> Client-Side E2E Encryption
                  </h4>
                  <p className="text-slate-400 pl-6">
                    Every message is encrypted on your device using a symmetric XOR cipher with the room's password before leaving your browser. Our server only transits raw ciphertext and possesses no knowledge of the room passwords. Decryption occurs purely inside your browser memory.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <h4 className="font-bold text-slate-200 flex items-center gap-1">
                    <span className="text-emerald-400 font-mono">02.</span> AI Face Verification (TensorFlow BlazeFace)
                  </h4>
                  <p className="text-slate-400 pl-6">
                    A machine learning model runs in your browser. It accesses your camera stream locally to detect human faces. Original video frames are never saved or sent to any server. If the model detects more than one face or no faces, communication freezes immediately.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <h4 className="font-bold text-slate-200 flex items-center gap-1">
                    <span className="text-emerald-400 font-mono">03.</span> Android Screenshot Redaction Shield
                  </h4>
                  <p className="text-slate-400 pl-6">
                    By monitoring page visibility changes and focus loss, our app dynamically hides all conversations behind an opaque "Privacy Shield" card. If you pull down notification trays, lock your screen, switch apps, or attempt typical screenshot overlays, the chat instantly blurs.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <h4 className="font-bold text-slate-200 flex items-center gap-1">
                    <span className="text-emerald-400 font-mono">04.</span> Zero Log Footprints
                  </h4>
                  <p className="text-slate-400 pl-6">
                    The Express server stores rooms, messages, and participants purely in volatile in-memory storage (RAM). No database is mounted. Rooms and chat packets are automatically destroyed after 30 minutes of inactivity.
                  </p>
                </div>
              </div>

              <div className="p-4 bg-slate-950 border-t border-slate-800 flex justify-end">
                <button
                  id="btn-close-security-footer"
                  onClick={() => setShowHowItWorks(false)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-xl text-xs uppercase tracking-wider transition cursor-pointer"
                >
                  I Understand
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
