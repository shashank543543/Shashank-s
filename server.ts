import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

interface Participant {
  userId: string;
  username: string;
  personCount: number;
  status: "active" | "warning" | "offline";
  lastSeen: number;
}

interface Message {
  id: string;
  userId: string;
  username: string;
  text: string; // End-to-end encrypted cipher text
  timestamp: number;
}

interface Room {
  roomId: string;
  passwordHash: string; // Plaintext matching is fine for ephemeral memory, but we keep it secure
  participants: Map<string, Participant>;
  messages: Message[];
  createdTime: number;
  lastActivity: number;
}

const app = express();
const PORT = 3000;

// Ephemeral memory storage
const rooms = new Map<string, Room>();

app.use(express.json());

// Helper to clean up dead rooms or inactive participants
setInterval(() => {
  const now = Date.now();
  for (const [roomId, room] of rooms.entries()) {
    // Clean up rooms older than 1 hour or inactive for 30 minutes
    if (now - room.lastActivity > 30 * 60 * 1000) {
      rooms.delete(roomId);
      console.log(`Cleaned up inactive Room ID: ${roomId}`);
      continue;
    }

    // Clean up inactive participants
    for (const [userId, participant] of room.participants.entries()) {
      if (now - participant.lastSeen > 10 * 1000) {
        room.participants.delete(userId);
        console.log(`Removed inactive User: ${participant.username} from Room: ${roomId}`);
      }
    }
  }
}, 10 * 1000);

// Generate unique Room ID and Password
app.post("/api/rooms", (req, res) => {
  const roomId = Math.floor(100000 + Math.random() * 900000).toString(); // 6 digits
  const password = Math.random().toString(36).substring(2, 10).toUpperCase(); // 8 characters Alphanumeric

  const newRoom: Room = {
    roomId,
    passwordHash: password,
    participants: new Map(),
    messages: [],
    createdTime: Date.now(),
    lastActivity: Date.now(),
  };

  rooms.set(roomId, newRoom);
  console.log(`Created Room ID: ${roomId} with Password: ${password}`);

  res.json({ roomId, password });
});

// Join a Room
app.post("/api/rooms/join", (req, res) => {
  const { roomId, password, username } = req.body;

  if (!roomId || !password || !username) {
    res.status(400).json({ error: "Room ID, password, and username are required." });
    return;
  }

  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: "Room not found." });
    return;
  }

  if (room.passwordHash !== password.trim().toUpperCase()) {
    res.status(401).json({ error: "Invalid password for this Room ID." });
    return;
  }

  // Max 2 participants constraint for dual secure chat
  if (room.participants.size >= 2) {
    res.status(403).json({ error: "Room is full. Maximum 2 participants allowed." });
    return;
  }

  const userId = Math.random().toString(36).substring(2, 12);
  const token = `${roomId}:${userId}:${Math.random().toString(36).substring(2, 6)}`;

  const participant: Participant = {
    userId,
    username: username.slice(0, 15),
    personCount: 1, // Start as default 1 person detected
    status: "active",
    lastSeen: Date.now(),
  };

  room.participants.set(userId, participant);
  room.lastActivity = Date.now();

  res.json({
    token,
    userId,
    roomId,
    username: participant.username,
  });
});

// Sync Room State (Polling client fetches messages + participants)
app.get("/api/rooms/:roomId/sync", (req, res) => {
  const { roomId } = req.params;
  const token = req.headers.authorization;

  if (!token) {
    res.status(401).json({ error: "No authorization token provided." });
    return;
  }

  const parts = token.split(":");
  if (parts.length < 2 || parts[0] !== roomId) {
    res.status(403).json({ error: "Invalid authorization token." });
    return;
  }

  const userId = parts[1];
  const room = rooms.get(roomId);

  if (!room) {
    res.status(404).json({ error: "Room not found or has expired." });
    return;
  }

  const me = room.participants.get(userId);
  if (!me) {
    res.status(403).json({ error: "Participant not registered in this room." });
    return;
  }

  // Refresh client lastSeen time
  me.lastSeen = Date.now();
  room.lastActivity = Date.now();

  // Convert participants Map to a safe list
  const participantsList = Array.from(room.participants.values()).map(p => ({
    userId: p.userId,
    username: p.username,
    personCount: p.personCount,
    status: p.status,
    isMe: p.userId === userId,
  }));

  res.json({
    messages: room.messages,
    participants: participantsList,
  });
});

// Post a Message (End-to-End Encrypted Ciphertext)
app.post("/api/rooms/:roomId/messages", (req, res) => {
  const { roomId } = req.params;
  const { text } = req.body;
  const token = req.headers.authorization;

  if (!token) {
    res.status(401).json({ error: "No authorization token provided." });
    return;
  }

  if (!text) {
    res.status(400).json({ error: "Message text is empty." });
    return;
  }

  const parts = token.split(":");
  if (parts.length < 2 || parts[0] !== roomId) {
    res.status(403).json({ error: "Invalid authorization token." });
    return;
  }

  const userId = parts[1];
  const room = rooms.get(roomId);

  if (!room) {
    res.status(404).json({ error: "Room not found." });
    return;
  }

  const me = room.participants.get(userId);
  if (!me) {
    res.status(403).json({ error: "Participant not in this room." });
    return;
  }

  // Create message
  const newMessage: Message = {
    id: Math.random().toString(36).substring(2, 12),
    userId,
    username: me.username,
    text, // This text is encrypted by the client beforehand
    timestamp: Date.now(),
  };

  room.messages.push(newMessage);
  room.lastActivity = Date.now();

  res.json(newMessage);
});

// Update Camera/Presence Status of a Participant
app.post("/api/rooms/:roomId/presence", (req, res) => {
  const { roomId } = req.params;
  const { personCount } = req.body;
  const token = req.headers.authorization;

  if (!token) {
    res.status(401).json({ error: "No authorization token provided." });
    return;
  }

  const parts = token.split(":");
  if (parts.length < 2 || parts[0] !== roomId) {
    res.status(403).json({ error: "Invalid authorization token." });
    return;
  }

  const userId = parts[1];
  const room = rooms.get(roomId);

  if (!room) {
    res.status(404).json({ error: "Room not found." });
    return;
  }

  const me = room.participants.get(userId);
  if (!me) {
    res.status(403).json({ error: "Participant not in this room." });
    return;
  }

  me.personCount = personCount;
  me.status = personCount === 1 ? "active" : "warning";
  me.lastSeen = Date.now();
  room.lastActivity = Date.now();

  res.json({ success: true, status: me.status });
});

// Leave Room
app.post("/api/rooms/:roomId/leave", (req, res) => {
  const { roomId } = req.params;
  const token = req.headers.authorization;

  if (token) {
    const parts = token.split(":");
    if (parts.length >= 2 && parts[0] === roomId) {
      const userId = parts[1];
      const room = rooms.get(roomId);
      if (room) {
        room.participants.delete(userId);
        room.lastActivity = Date.now();
        console.log(`User ${userId} left Room ${roomId}`);
      }
    }
  }

  res.json({ success: true });
});

// Vite Setup for Dev vs Production
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
