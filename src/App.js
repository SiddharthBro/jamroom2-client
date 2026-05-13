// ============================================================
// JAMROOM 2 — MAIN REACT APP
// This single file contains ALL screens and logic for the frontend.
// ============================================================

import React, { useState, useEffect, useRef, useCallback } from "react";
import ReactPlayer from "react-player/youtube"; // YouTube player component
import { io } from "socket.io-client";          // Real-time socket client

// ============================================================
// SERVER URL — change this one line to switch between local and deployed
// It reads from the .env file (REACT_APP_SERVER_URL)
// If not set, falls back to localhost
// ============================================================
const SERVER_URL =
  process.env.REACT_APP_SERVER_URL || "http://localhost:3001";

// ============================================================
// SCREEN CONSTANTS — which screen to show
// ============================================================
const SCREEN_LANDING = "landing";
const SCREEN_NAME = "name";
const SCREEN_APP = "app";

// ============================================================
// MAIN APP COMPONENT
// ============================================================
export default function App() {
  // --- Which screen are we on? ---
  const [screen, setScreen] = useState(SCREEN_LANDING);

  // --- User state ---
  const [username, setUsername] = useState("");
  const [tempName, setTempName] = useState(""); // Input field value

  // --- Room state ---
  const [roomCode, setRoomCode] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState(""); // For the join form
  const [isHost, setIsHost] = useState(false);
  const [users, setUsers] = useState([]);
  const [pendingAction, setPendingAction] = useState(null); // "create" or "join"

  // --- Video/player state ---
  const [videoUrl, setVideoUrl] = useState("");
  const [urlInput, setUrlInput] = useState(""); // Host's URL input field
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [playerReady, setPlayerReady] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false); // For autoplay restriction
  const [videoError, setVideoError] = useState("");

  // --- Chat state ---
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");

  // --- Refs ---
  const playerRef = useRef(null);     // Reference to ReactPlayer
  const socketRef = useRef(null);     // Reference to the socket connection
  const chatEndRef = useRef(null);    // For auto-scrolling chat
  const isSeeking = useRef(false);    // Prevent feedback loops during seek

  // ============================================================
  // CONNECT TO SOCKET.IO SERVER
  // This runs once when the component first mounts
  // ============================================================
  useEffect(() => {
    // Create the socket connection to our server
    const socket = io(SERVER_URL, {
      transports: ["websocket", "polling"], // Try websocket first, fall back to polling
    });
    socketRef.current = socket;

    // ---- Socket Event Listeners ----

    // Server confirmed our room was created (we're the host)
    socket.on("room_created", ({ roomCode, isHost }) => {
      setRoomCode(roomCode);
      setIsHost(isHost);
      setScreen(SCREEN_APP);
    });

    // Server confirmed we joined a room (we're a listener)
    socket.on("room_joined", ({ roomCode, isHost, state }) => {
      setRoomCode(roomCode);
      setIsHost(isHost);
      // Load the current video state from the server
      if (state.url) setVideoUrl(state.url);
      setPlaying(state.playing);
      setScreen(SCREEN_APP);
    });

    // Server says someone loaded a new track
    socket.on("track_loaded", ({ url }) => {
      setVideoUrl(url);
      setPlaying(false);
      setVideoError("");
    });

    // Server sends a play/pause/seek update
    socket.on("sync_state", ({ playing: p, currentTime }) => {
      setPlaying(p);
      // Seek the player to the correct position if needed
      if (playerRef.current && Math.abs(playerRef.current.getCurrentTime() - currentTime) > 1) {
        isSeeking.current = true;
        playerRef.current.seekTo(currentTime, "seconds");
        setTimeout(() => { isSeeking.current = false; }, 500);
      }
    });

    // Server sends a heartbeat (every 3 seconds from host)
    socket.on("heartbeat", ({ currentTime, playing: p }) => {
      setPlaying(p);
      if (playerRef.current) {
        const diff = Math.abs(playerRef.current.getCurrentTime() - currentTime);
        // Only seek if more than 2 seconds out of sync
        if (diff > 2) {
          isSeeking.current = true;
          playerRef.current.seekTo(currentTime, "seconds");
          setTimeout(() => { isSeeking.current = false; }, 500);
        }
      }
    });

    // Server says the host changed (host left, new host assigned)
    socket.on("host_changed", ({ newHostId }) => {
      if (socket.id === newHostId) {
        setIsHost(true);
      }
    });

    // Server sends updated user list
    socket.on("user_list_updated", ({ users }) => {
      setUsers(users);
    });

    // Server sends a chat message (from user or system)
    socket.on("chat_message", (msg) => {
      setMessages((prev) => [...prev, msg]);
    });

    // Server sent an error (e.g. room not found)
    socket.on("error_msg", ({ message }) => {
      alert(message);
    });

    // Clean up: disconnect socket when component unmounts
    return () => {
      socket.disconnect();
    };
  }, []); // Empty array = run once on mount

  // ============================================================
  // HEARTBEAT — Host sends its timestamp every 3 seconds
  // ============================================================
  useEffect(() => {
    if (!isHost || !roomCode) return;

    const interval = setInterval(() => {
      if (playerRef.current && socketRef.current) {
        socketRef.current.emit("heartbeat", {
          roomCode,
          currentTime: playerRef.current.getCurrentTime(),
          playing,
        });
      }
    }, 3000); // Every 3 seconds

    return () => clearInterval(interval); // Clean up on unmount
  }, [isHost, roomCode, playing]);

  // ============================================================
  // AUTO-SCROLL CHAT to the bottom when new messages arrive
  // ============================================================
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ============================================================
  // SCREEN 1 HANDLERS — Landing Page
  // ============================================================
  const handleCreateRoom = () => {
    setPendingAction("create");
    setScreen(SCREEN_NAME);
  };

  const handleJoinRoom = () => {
    setPendingAction("join");
    setScreen(SCREEN_NAME);
  };

  // ============================================================
  // SCREEN 2 HANDLER — Name entry, then connect to room
  // ============================================================
  const handleEnterRoom = () => {
    if (!tempName.trim()) return alert("Please enter a callsign!");
    const name = tempName.trim();
    setUsername(name);

    if (pendingAction === "create") {
      // Tell server to create a room for us
      socketRef.current.emit("create_room", { username: name });
    } else if (pendingAction === "join") {
      if (!joinCodeInput.trim()) return alert("Please enter a room code!");
      // Tell server to add us to that room
      socketRef.current.emit("join_room", {
        roomCode: joinCodeInput.trim().toUpperCase(),
        username: name,
      });
    }
  };

  // ============================================================
  // HOST ACTIONS
  // ============================================================

  // Host loads a YouTube URL
  const handleLoadTrack = () => {
    if (!urlInput.trim()) return;
    setVideoError("");
    socketRef.current.emit("load_track", { roomCode, url: urlInput.trim() });
  };

  // Host clicks Play or Pause
  const handlePlayPause = () => {
    const newPlaying = !playing;
    setPlaying(newPlaying);
    socketRef.current.emit("play_pause", {
      roomCode,
      playing: newPlaying,
      currentTime: playerRef.current?.getCurrentTime() || 0,
    });
  };

  // Host seeks (drags progress bar)
  const handleSeek = (e) => {
    const time = parseFloat(e.target.value);
    playerRef.current?.seekTo(time, "seconds");
    socketRef.current.emit("seek", { roomCode, currentTime: time });
  };

  // ============================================================
  // CHAT HANDLER
  // ============================================================
  const handleSendChat = (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    socketRef.current.emit("chat_message", {
      roomCode,
      username,
      text: chatInput.trim(),
    });
    setChatInput("");
  };

  // ============================================================
  // COPY ROOM CODE TO CLIPBOARD
  // ============================================================
  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomCode);
    alert(`Room code ${roomCode} copied to clipboard!`);
  };

  // ============================================================
  // RENDER — Which screen to show?
  // ============================================================

  // SCREEN 1: LANDING
  if (screen === SCREEN_LANDING) {
    return (
      <div className="landing-screen">
        <div className="scanlines" />
        <div className="landing-content">
          <div className="logo-block">
            <span className="logo-icon">🎵</span>
            <h1 className="logo-title">JAMROOM <span className="logo-2">2</span></h1>
            <p className="logo-sub">Real-time music for your crew</p>
          </div>

          <div className="landing-buttons">
            <button className="btn-primary" onClick={handleCreateRoom}>
              <span>🏠</span> CREATE ROOM
            </button>
            <div className="or-divider">OR</div>
            <button className="btn-secondary" onClick={handleJoinRoom}>
              <span>🚪</span> JOIN ROOM
            </button>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 2: ENTER NAME (+ room code if joining)
  if (screen === SCREEN_NAME) {
    return (
      <div className="landing-screen">
        <div className="scanlines" />
        <div className="landing-content">
          <h2 className="screen-heading">
            {pendingAction === "create" ? "🏠 Create Your Room" : "🚪 Join a Room"}
          </h2>

          {/* If joining, show room code input first */}
          {pendingAction === "join" && (
            <div className="input-group">
              <label className="input-label">ROOM CODE</label>
              <input
                className="input-field code-input"
                placeholder="e.g. XK92BZ"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                maxLength={6}
              />
            </div>
          )}

          <div className="input-group">
            <label className="input-label">YOUR CALLSIGN</label>
            <input
              className="input-field"
              placeholder="e.g. DJ Ravi"
              value={tempName}
              onChange={(e) => setTempName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleEnterRoom()}
            />
          </div>

          <button className="btn-primary" onClick={handleEnterRoom}>
            ⚡ ENTER ROOM
          </button>

          <button
            className="btn-back"
            onClick={() => setScreen(SCREEN_LANDING)}
          >
            ← Back
          </button>
        </div>
      </div>
    );
  }

  // SCREEN 3: MAIN APP
  return (
    <div className="app-screen">
      <div className="scanlines" />

      {/* ===== HEADER ===== */}
      <header className="app-header">
        <div className="header-logo">🎵 JAMROOM 2</div>

        {/* Room code display — big and glowing */}
        <div className="room-code-block" onClick={handleCopyCode} title="Click to copy">
          <span className="room-code-label">ROOM</span>
          <span className="room-code">{roomCode}</span>
          <span className="copy-hint">📋 COPY</span>
        </div>

        <div className="header-right">
          {/* Role badge */}
          <span className={`role-badge ${isHost ? "host" : "listener"}`}>
            {isHost ? "👑 HOST" : "🎧 LISTENER"}
          </span>

          {/* User count */}
          <span className="user-count">
            👥 {users.length} online
          </span>
        </div>
      </header>

      {/* ===== MAIN CONTENT ===== */}
      <div className="app-body">

        {/* ===== LEFT: VIDEO + CONTROLS ===== */}
        <div className="player-section">

          {/* LISTENER: must click to unlock audio (browser restriction) */}
          {!isHost && !audioUnlocked && videoUrl && (
            <div className="unlock-overlay">
              <button
                className="btn-unlock"
                onClick={() => {
                  setAudioUnlocked(true);
                  setPlaying(playing); // trigger play if host is playing
                }}
              >
                🔊 Click to Unlock Audio
              </button>
              <p>Browser requires a click before playing audio</p>
            </div>
          )}

          {/* VIDEO PLAYER */}
          <div className="player-wrapper">
            {videoUrl ? (
              <ReactPlayer
                ref={playerRef}
                url={videoUrl}
                playing={playing && (isHost || audioUnlocked)}
                volume={volume}
                width="100%"
                height="100%"
                onReady={() => setPlayerReady(true)}
                onError={() => setVideoError("❌ This video can't be embedded. Try a different YouTube URL.")}
                // Host: when player naturally pauses/ends, update state
                onPause={() => { if (isHost) setPlaying(false); }}
                onPlay={() => { if (isHost) setPlaying(true); }}
                config={{
                  youtube: {
                    playerVars: {
                      modestbranding: 1,
                      rel: 0,
                    },
                  },
                }}
              />
            ) : (
              <div className="player-placeholder">
                <span>🎵</span>
                <p>{isHost ? "Load a YouTube URL to start jamming" : "Waiting for host to load a track..."}</p>
              </div>
            )}
          </div>

          {/* VIDEO ERROR */}
          {videoError && (
            <div className="video-error">{videoError}</div>
          )}

          {/* HOST CONTROLS */}
          {isHost && (
            <div className="control-panel">
              {/* URL loader */}
              <div className="url-loader">
                <input
                  className="input-field url-input"
                  placeholder="Paste YouTube URL here..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleLoadTrack()}
                />
                <button className="btn-load" onClick={handleLoadTrack}>
                  📥 LOAD
                </button>
              </div>

              {/* Playback controls */}
              <div className="playback-controls">
                <button
                  className={`btn-playpause ${playing ? "playing" : ""}`}
                  onClick={handlePlayPause}
                  disabled={!playerReady || !videoUrl}
                >
                  {playing ? "⏸ PAUSE" : "▶ PLAY"}
                </button>

                {/* Live indicator — pulses when playing */}
                {playing && <span className="live-indicator">● LIVE</span>}
              </div>

              {/* Volume control */}
              <div className="volume-row">
                <span className="vol-label">🔊 VOL</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="slider"
                />
                <span className="vol-value">{Math.round(volume * 100)}%</span>
              </div>
            </div>
          )}

          {/* LISTENER MESSAGE */}
          {!isHost && (
            <div className="listener-panel">
              <div className="listener-msg">
                <span>🎧</span> Host is in control — sit back and enjoy
              </div>
              {/* Listener volume control */}
              <div className="volume-row">
                <span className="vol-label">🔊 MY VOL</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="slider"
                />
                <span className="vol-value">{Math.round(volume * 100)}%</span>
              </div>
            </div>
          )}
        </div>

        {/* ===== RIGHT: CHAT SIDEBAR ===== */}
        <div className="chat-section">
          <div className="chat-header">💬 LIVE CHAT</div>

          {/* Message list */}
          <div className="chat-messages">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`chat-msg ${msg.type === "system" ? "system-msg" : "user-msg"}`}
              >
                {msg.type === "system" ? (
                  <span className="sys-text">— {msg.text} —</span>
                ) : (
                  <>
                    <span className="msg-user">{msg.username}</span>
                    <span className="msg-text">{msg.text}</span>
                    <span className="msg-time">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </>
                )}
              </div>
            ))}
            {/* Invisible div to scroll to */}
            <div ref={chatEndRef} />
          </div>

          {/* Chat input */}
          <form className="chat-input-row" onSubmit={handleSendChat}>
            <input
              className="chat-input"
              placeholder="Type a message..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="btn-send">
              ➤
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
