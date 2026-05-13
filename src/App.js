// ============================================================
// JAMROOM 2 — MAIN REACT APP
// ============================================================

import React, { useState, useEffect, useRef } from "react";
import ReactPlayer from "react-player/youtube";
import { io } from "socket.io-client";

const SERVER_URL =
  process.env.REACT_APP_SERVER_URL || "http://localhost:3001";

const SCREEN_LANDING = "landing";
const SCREEN_NAME = "name";
const SCREEN_APP = "app";

const formatTime = (s) => {
  if (!s || isNaN(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
};

export default function App() {
  const [screen, setScreen] = useState(SCREEN_LANDING);
  const [username, setUsername] = useState("");
  const [tempName, setTempName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [isHost, setIsHost] = useState(false);
  const [users, setUsers] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);

  const [videoUrl, setVideoUrl] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [playedSeconds, setPlayedSeconds] = useState(0);
  const [duration, setDuration] = useState(0);

  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");

  const playerRef = useRef(null);
  const socketRef = useRef(null);
  const chatEndRef = useRef(null);
  const isSeeking = useRef(false);

  // ============================================================
  // SOCKET SETUP
  // ============================================================
  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    socket.on("room_created", ({ roomCode: rc, isHost: ih }) => {
      setRoomCode(rc);
      setIsHost(ih);
      setScreen(SCREEN_APP);
    });

    socket.on("room_joined", ({ roomCode: rc, isHost: ih, state }) => {
      setRoomCode(rc);
      setIsHost(ih);
      if (state.url) setVideoUrl(state.url);
      setPlaying(state.playing);
      setScreen(SCREEN_APP);
    });

    socket.on("track_loaded", ({ url }) => {
      setVideoUrl(url);
      setPlaying(false);
      setVideoError("");
      setPlayedSeconds(0);
      setDuration(0);
    });

    // Sync on play/pause/seek — compensate for network delay when starting playback
    socket.on("sync_state", ({ playing: p, currentTime, sentAt }) => {
      setPlaying(p);
      const networkDelay = sentAt ? (Date.now() - sentAt) / 1000 : 0;
      const adjustedTime = currentTime + (p ? networkDelay : 0);
      if (
        playerRef.current &&
        Math.abs(playerRef.current.getCurrentTime() - adjustedTime) > 0.5
      ) {
        isSeeking.current = true;
        playerRef.current.seekTo(adjustedTime, "seconds");
        setTimeout(() => { isSeeking.current = false; }, 500);
      }
    });

    // Heartbeat from host — resync if more than 2s off
    socket.on("heartbeat", ({ currentTime, playing: p }) => {
      setPlaying(p);
      if (playerRef.current) {
        const diff = Math.abs(playerRef.current.getCurrentTime() - currentTime);
        if (diff > 2) {
          isSeeking.current = true;
          playerRef.current.seekTo(currentTime, "seconds");
          setTimeout(() => { isSeeking.current = false; }, 500);
        }
      }
    });

    socket.on("host_changed", ({ newHostId }) => {
      if (socket.id === newHostId) setIsHost(true);
    });

    socket.on("user_list_updated", ({ users: u }) => {
      setUsers(u);
    });

    socket.on("chat_message", (msg) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on("error_msg", ({ message }) => {
      alert(message);
    });

    return () => { socket.disconnect(); };
  }, []);

  // ============================================================
  // HEARTBEAT — 1s interval for tight sync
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
    }, 1000);
    return () => clearInterval(interval);
  }, [isHost, roomCode, playing]);

  // ============================================================
  // AUTO-SCROLL CHAT
  // ============================================================
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ============================================================
  // NAVIGATION
  // ============================================================
  const handleCreateRoom = () => { setPendingAction("create"); setScreen(SCREEN_NAME); };
  const handleJoinRoom = () => { setPendingAction("join"); setScreen(SCREEN_NAME); };

  const handleEnterRoom = () => {
    if (!tempName.trim()) return alert("Please enter a callsign!");
    const name = tempName.trim();
    setUsername(name);
    if (pendingAction === "create") {
      socketRef.current.emit("create_room", { username: name });
    } else if (pendingAction === "join") {
      if (!joinCodeInput.trim()) return alert("Please enter a room code!");
      socketRef.current.emit("join_room", {
        roomCode: joinCodeInput.trim().toUpperCase(),
        username: name,
      });
    }
  };

  // ============================================================
  // HOST PLAYBACK CONTROLS
  // ============================================================
  const handleLoadTrack = () => {
    if (!urlInput.trim()) return;
    setVideoError("");
    socketRef.current.emit("load_track", { roomCode, url: urlInput.trim() });
  };

  const emitSync = (newPlaying, currentTime) => {
    socketRef.current?.emit("play_pause", {
      roomCode,
      playing: newPlaying,
      currentTime,
      sentAt: Date.now(),
    });
  };

  const handlePlayPause = () => {
    const newPlaying = !playing;
    setPlaying(newPlaying);
    emitSync(newPlaying, playerRef.current?.getCurrentTime() || 0);
  };

  const handleSeek = (e) => {
    const newTime = parseFloat(e.target.value);
    setPlayedSeconds(newTime);
    isSeeking.current = true;
    playerRef.current?.seekTo(newTime, "seconds");
    setTimeout(() => { isSeeking.current = false; }, 500);
    emitSync(playing, newTime);
  };

  const handleSkip = (seconds) => {
    const current = playerRef.current?.getCurrentTime() || 0;
    const newTime = Math.max(0, Math.min(duration, current + seconds));
    isSeeking.current = true;
    playerRef.current?.seekTo(newTime, "seconds");
    setPlayedSeconds(newTime);
    setTimeout(() => { isSeeking.current = false; }, 500);
    emitSync(playing, newTime);
  };

  const handleRestart = () => {
    isSeeking.current = true;
    playerRef.current?.seekTo(0, "seconds");
    setPlayedSeconds(0);
    setTimeout(() => { isSeeking.current = false; }, 500);
    emitSync(playing, 0);
  };

  // ============================================================
  // CHAT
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

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomCode);
    alert(`Room code ${roomCode} copied to clipboard!`);
  };

  const seekPct = duration > 0 ? (playedSeconds / duration) * 100 : 0;
  const controlsEnabled = playerReady && !!videoUrl;

  // ============================================================
  // SCREEN 1: LANDING
  // ============================================================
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

  // ============================================================
  // SCREEN 2: ENTER NAME
  // ============================================================
  if (screen === SCREEN_NAME) {
    return (
      <div className="landing-screen">
        <div className="scanlines" />
        <div className="landing-content">
          <h2 className="screen-heading">
            {pendingAction === "create" ? "🏠 Create Your Room" : "🚪 Join a Room"}
          </h2>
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
          <button className="btn-primary" onClick={handleEnterRoom}>⚡ ENTER ROOM</button>
          <button className="btn-back" onClick={() => setScreen(SCREEN_LANDING)}>← Back</button>
        </div>
      </div>
    );
  }

  // ============================================================
  // SCREEN 3: MAIN APP
  // ============================================================
  return (
    <div className="app-screen">
      <div className="scanlines" />

      {/* HEADER */}
      <header className="app-header">
        <div className="header-logo">🎵 JAMROOM 2</div>
        <div className="room-code-block" onClick={handleCopyCode} title="Click to copy">
          <span className="room-code-label">ROOM</span>
          <span className="room-code">{roomCode}</span>
          <span className="copy-hint">📋 COPY</span>
        </div>
        <div className="header-right">
          <span className={`role-badge ${isHost ? "host" : "listener"}`}>
            {isHost ? "👑 HOST" : "🎧 LISTENER"}
          </span>
          <span className="user-count">👥 {users.length} online</span>
        </div>
      </header>

      {/* MAIN BODY */}
      <div className="app-body">

        {/* LEFT: PLAYER + CONTROLS */}
        <div className="player-section">

          {/* VIDEO PLAYER */}
          <div className="player-wrapper">
            {videoUrl ? (
              <>
                <ReactPlayer
                  ref={playerRef}
                  url={videoUrl}
                  playing={playing && (isHost || audioUnlocked)}
                  volume={volume}
                  muted={muted}
                  width="100%"
                  height="100%"
                  onReady={() => setPlayerReady(true)}
                  onError={() => setVideoError("❌ This video can't be embedded. Try a different YouTube URL.")}
                  onPause={() => { if (isHost && !isSeeking.current) setPlaying(false); }}
                  onPlay={() => { if (isHost) setPlaying(true); }}
                  onProgress={({ playedSeconds: ps }) => {
                    if (!isSeeking.current) setPlayedSeconds(ps);
                  }}
                  onDuration={(d) => setDuration(d)}
                  config={{
                    youtube: {
                      playerVars: { modestbranding: 1, rel: 0 },
                    },
                  }}
                />
                {/* Listeners: unlock audio first, then lock from touching controls */}
                {!isHost && !audioUnlocked && (
                  <div className="unlock-overlay">
                    <button
                      className="btn-unlock"
                      onClick={() => { setAudioUnlocked(true); }}
                    >
                      🔊 Click to Unlock Audio
                    </button>
                    <p>Browser requires a click before playing audio</p>
                  </div>
                )}
                {!isHost && audioUnlocked && <div className="player-lock" />}
              </>
            ) : (
              <div className="player-placeholder">
                <span>🎵</span>
                <p>{isHost ? "Load a YouTube URL to start jamming" : "Waiting for host to load a track..."}</p>
              </div>
            )}
          </div>

          {videoError && <div className="video-error">{videoError}</div>}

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
                <button className="btn-load" onClick={handleLoadTrack}>📥 LOAD</button>
              </div>

              {/* Seek bar */}
              <div className="seek-row">
                <span className="time-label">{formatTime(playedSeconds)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.5}
                  value={playedSeconds}
                  onChange={handleSeek}
                  disabled={!controlsEnabled}
                  className="slider seek-slider"
                  style={{ "--seek-pct": `${seekPct}%` }}
                />
                <span className="time-label right">{formatTime(duration)}</span>
              </div>

              {/* Playback buttons */}
              <div className="playback-controls">
                <button
                  className="btn-icon"
                  onClick={handleRestart}
                  disabled={!controlsEnabled}
                  title="Restart"
                >⟳</button>
                <button
                  className="btn-icon"
                  onClick={() => handleSkip(-10)}
                  disabled={!controlsEnabled}
                  title="Back 10s"
                >−10s</button>
                <button
                  className={`btn-playpause ${playing ? "playing" : ""}`}
                  onClick={handlePlayPause}
                  disabled={!controlsEnabled}
                >
                  {playing ? "⏸ PAUSE" : "▶ PLAY"}
                </button>
                <button
                  className="btn-icon"
                  onClick={() => handleSkip(10)}
                  disabled={!controlsEnabled}
                  title="Forward 10s"
                >+10s</button>
                {playing && <span className="live-indicator">● LIVE</span>}
              </div>

              {/* Volume + Mute */}
              <div className="volume-row">
                <button className="btn-mute" onClick={() => setMuted((m) => !m)}>
                  {muted ? "🔇" : "🔊"}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="slider"
                  disabled={muted}
                />
                <span className="vol-value">{muted ? "MUTED" : `${Math.round(volume * 100)}%`}</span>
              </div>
            </div>
          )}

          {/* LISTENER PANEL */}
          {!isHost && (
            <div className="listener-panel">
              {/* Read-only seek bar */}
              <div className="seek-row">
                <span className="time-label">{formatTime(playedSeconds)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.5}
                  value={playedSeconds}
                  disabled
                  className="slider seek-slider listener-seek"
                  style={{ "--seek-pct": `${seekPct}%` }}
                />
                <span className="time-label right">{formatTime(duration)}</span>
              </div>
              <div className="listener-msg">
                <span>🎧</span> Host is in control — sit back and enjoy
              </div>
              {/* Listener volume + mute */}
              <div className="volume-row">
                <button className="btn-mute" onClick={() => setMuted((m) => !m)}>
                  {muted ? "🔇" : "🔊"}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="slider"
                  disabled={muted}
                />
                <span className="vol-value">{muted ? "MUTED" : `${Math.round(volume * 100)}%`}</span>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: CHAT SIDEBAR */}
        <div className="chat-section">
          <div className="chat-header">💬 LIVE CHAT</div>

          <div className="chat-messages">
            {messages.map((msg, i) => {
              const isOwn = msg.type !== "system" && msg.username === username;
              return (
                <div
                  key={i}
                  className={`chat-msg ${
                    msg.type === "system"
                      ? "system-msg"
                      : isOwn
                      ? "user-msg own-msg"
                      : "user-msg other-msg"
                  }`}
                >
                  {msg.type === "system" ? (
                    <span className="sys-text">— {msg.text} —</span>
                  ) : (
                    <>
                      {!isOwn && <span className="msg-user">{msg.username}</span>}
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
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <form className="chat-input-row" onSubmit={handleSendChat}>
            <input
              className="chat-input"
              placeholder="Type a message..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="btn-send">➤</button>
          </form>
        </div>
      </div>
    </div>
  );
}
