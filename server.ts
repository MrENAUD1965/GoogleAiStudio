import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  applyMove,
  createInitialGameState,
  type CheckersGameState,
  type MoveRecord,
  type PlayerColor,
} from './src/game/checkersEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface SeatSlot {
  token: string;
  name: string;
  connected: boolean;
  socket: WebSocket | null;
}

interface GameRoom {
  code: string;
  isPublic: boolean;
  createdAt: number;
  state: CheckersGameState;
  crimson: SeatSlot | null;
  ivory: SeatSlot | null;
  spectators: Set<WebSocket>;
  rematchVotes: Set<PlayerColor>;
}

export interface RoomPlayersInfo {
  crimson: { name: string; connected: boolean } | null;
  ivory: { name: string; connected: boolean } | null;
  spectatorCount: number;
  rematchVotes: PlayerColor[];
}

const rooms = new Map<string, GameRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getPlayersInfo(room: GameRoom): RoomPlayersInfo {
  return {
    crimson: room.crimson
      ? { name: room.crimson.name, connected: room.crimson.connected }
      : null,
    ivory: room.ivory
      ? { name: room.ivory.name, connected: room.ivory.connected }
      : null,
    spectatorCount: room.spectators.size,
    rematchVotes: Array.from(room.rematchVotes),
  };
}

function sendJson(ws: WebSocket | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function broadcastRoomState(room: GameRoom, lastMove?: MoveRecord): void {
  const payload = {
    type: 'game:state',
    roomCode: room.code,
    state: room.state,
    lastMove,
    players: getPlayersInfo(room),
  };
  sendJson(room.crimson?.socket ?? null, payload);
  sendJson(room.ivory?.socket ?? null, payload);
  for (const spec of room.spectators) {
    sendJson(spec, payload);
  }
}

function findSeatByToken(room: GameRoom, token: string): PlayerColor | null {
  if (room.crimson?.token === token) return 'crimson';
  if (room.ivory?.token === token) return 'ivory';
  return null;
}

function detachSocketFromRooms(ws: WebSocket): void {
  for (const [code, room] of rooms.entries()) {
    let changed = false;
    if (room.crimson?.socket === ws) {
      room.crimson.socket = null;
      room.crimson.connected = false;
      changed = true;
    }
    if (room.ivory?.socket === ws) {
      room.ivory.socket = null;
      room.ivory.connected = false;
      changed = true;
    }
    if (room.spectators.delete(ws)) {
      changed = true;
    }
    if (changed) {
      const noPlayersConnected =
        !room.crimson?.connected &&
        !room.ivory?.connected &&
        room.spectators.size === 0;
      if (noPlayersConnected && Date.now() - room.createdAt > 1000 * 60 * 5) {
        rooms.delete(code);
      } else {
        broadcastRoomState(room);
      }
    }
  }
}

// Periodic cleanup of abandoned rooms older than 2 hours
setInterval(() => {
  const cutoff = Date.now() - 1000 * 60 * 60 * 2;
  for (const [code, room] of rooms.entries()) {
    if (
      !room.crimson?.connected &&
      !room.ivory?.connected &&
      room.spectators.size === 0 &&
      room.createdAt < cutoff
    ) {
      rooms.delete(code);
    }
  }
}, 1000 * 60 * 10);

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', activeRooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const openRooms: Array<{
      code: string;
      hostName: string;
      createdAt: number;
      moveCount: number;
    }> = [];
    for (const room of rooms.values()) {
      if (!room.isPublic) continue;
      if (room.crimson && !room.ivory && room.crimson.connected) {
        openRooms.push({
          code: room.code,
          hostName: room.crimson.name,
          createdAt: room.createdAt,
          moveCount: room.state.moveCount,
        });
      }
    }
    openRooms.sort((a, b) => b.createdAt - a.createdAt);
    res.json({ rooms: openRooms.slice(0, 12) });
  });

  const server = http.createServer(app);

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (type === 'room:create') {
        detachSocketFromRooms(ws);
        const code = generateRoomCode();
        const playerName =
          String(msg.playerName || 'Player 1').trim().slice(0, 24) || 'Player 1';
        const playerToken = String(msg.playerToken || '').slice(0, 64);
        const isPublic = msg.isPublic !== false;

        if (!playerToken) {
          sendJson(ws, { type: 'room:error', message: 'Missing player token.' });
          return;
        }

        const room: GameRoom = {
          code,
          isPublic,
          createdAt: Date.now(),
          state: createInitialGameState(),
          crimson: {
            token: playerToken,
            name: playerName,
            connected: true,
            socket: ws,
          },
          ivory: null,
          spectators: new Set(),
          rematchVotes: new Set(),
        };
        rooms.set(code, room);

        sendJson(ws, {
          type: 'room:joined',
          roomCode: code,
          seat: 'crimson',
          state: room.state,
          players: getPlayersInfo(room),
          isPublic: room.isPublic,
        });
        return;
      }

      if (type === 'room:join') {
        const roomCode = String(msg.roomCode || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');
        const playerName =
          String(msg.playerName || 'Player 2').trim().slice(0, 24) || 'Player 2';
        const playerToken = String(msg.playerToken || '').slice(0, 64);

        const room = rooms.get(roomCode);
        if (!room) {
          sendJson(ws, {
            type: 'room:error',
            message: `Table ${roomCode || 'code'} not found.`,
          });
          return;
        }

        detachSocketFromRooms(ws);

        let seat: PlayerColor | 'spectator' = 'spectator';
        const existingSeat = playerToken ? findSeatByToken(room, playerToken) : null;

        if (existingSeat === 'crimson' && room.crimson) {
          room.crimson.socket = ws;
          room.crimson.connected = true;
          room.crimson.name = playerName;
          seat = 'crimson';
        } else if (existingSeat === 'ivory' && room.ivory) {
          room.ivory.socket = ws;
          room.ivory.connected = true;
          room.ivory.name = playerName;
          seat = 'ivory';
        } else if (!room.crimson && playerToken) {
          room.crimson = {
            token: playerToken,
            name: playerName,
            connected: true,
            socket: ws,
          };
          seat = 'crimson';
        } else if (!room.ivory && playerToken) {
          room.ivory = {
            token: playerToken,
            name: playerName,
            connected: true,
            socket: ws,
          };
          seat = 'ivory';
        } else {
          room.spectators.add(ws);
          seat = 'spectator';
        }

        sendJson(ws, {
          type: 'room:joined',
          roomCode: room.code,
          seat,
          state: room.state,
          players: getPlayersInfo(room),
          isPublic: room.isPublic,
        });
        broadcastRoomState(room);
        return;
      }

      if (type === 'game:move') {
        const roomCode = String(msg.roomCode || '').toUpperCase();
        const playerToken = String(msg.playerToken || '');
        const pieceId = String(msg.pieceId || '');
        const toRow = Number(msg.toRow);
        const toCol = Number(msg.toCol);

        const room = rooms.get(roomCode);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'Table not found.' });
          return;
        }

        const seat = findSeatByToken(room, playerToken);
        if (!seat || seat !== room.state.turn) {
          sendJson(ws, {
            type: 'room:error',
            message: 'Wait for your turn before moving.',
          });
          return;
        }

        const result = applyMove(room.state, pieceId, toRow, toCol);
        if (!result) {
          sendJson(ws, {
            type: 'room:error',
            message: 'Illegal move rejected by server.',
          });
          broadcastRoomState(room);
          return;
        }

        room.state = result.nextState;
        const lastMove = room.state.history[room.state.history.length - 1];
        broadcastRoomState(room, lastMove);
        return;
      }

      if (type === 'game:hover') {
        const roomCode = String(msg.roomCode || '').toUpperCase();
        const playerToken = String(msg.playerToken || '');
        const room = rooms.get(roomCode);
        if (!room) return;
        const seat = findSeatByToken(room, playerToken);
        if (!seat) return;

        const targetSocket =
          seat === 'crimson' ? room.ivory?.socket : room.crimson?.socket;
        sendJson(targetSocket ?? null, {
          type: 'opponent:hover',
          seat,
          pieceId: msg.pieceId ?? null,
          row: typeof msg.row === 'number' ? msg.row : null,
          col: typeof msg.col === 'number' ? msg.col : null,
        });
        return;
      }

      if (type === 'game:rematch') {
        const roomCode = String(msg.roomCode || '').toUpperCase();
        const playerToken = String(msg.playerToken || '');
        const room = rooms.get(roomCode);
        if (!room) return;
        const seat = findSeatByToken(room, playerToken);
        if (!seat) return;

        room.rematchVotes.add(seat);
        const bothConnected =
          Boolean(room.crimson?.connected) && Boolean(room.ivory?.connected);
        if (!bothConnected || room.rematchVotes.size >= 2) {
          room.state = createInitialGameState();
          room.rematchVotes.clear();
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'game:resign') {
        const roomCode = String(msg.roomCode || '').toUpperCase();
        const playerToken = String(msg.playerToken || '');
        const room = rooms.get(roomCode);
        if (!room || room.state.winner) return;
        const seat = findSeatByToken(room, playerToken);
        if (!seat) return;

        room.state = {
          ...room.state,
          winner: seat === 'crimson' ? 'ivory' : 'crimson',
          winReason: `${seat === 'crimson' ? 'Crimson' : 'Ivory'} resigned`,
          chainPieceId: null,
        };
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:leave') {
        detachSocketFromRooms(ws);
      }
    });

    ws.on('close', () => {
      detachSocketFromRooms(ws);
    });
  });

  const distPath = path.resolve(__dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Crownfall 3D Checkers server listening on port ${port}`);
  });
}

startServer();
