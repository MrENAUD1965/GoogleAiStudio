import type {
  CheckersGameState,
  MoveRecord,
  PlayerColor,
} from '../game/checkersEngine';

export interface RoomPlayersInfo {
  crimson: { name: string; connected: boolean } | null;
  ivory: { name: string; connected: boolean } | null;
  spectatorCount: number;
  rematchVotes: PlayerColor[];
}

export interface OpenRoomSummary {
  code: string;
  hostName: string;
  createdAt: number;
  moveCount: number;
}

export interface OpponentHoverState {
  seat: PlayerColor;
  pieceId: string | null;
  row: number | null;
  col: number | null;
}

export type SocketStatus = 'disconnected' | 'connecting' | 'connected';

export interface MultiplayerCallbacks {
  onStatusChange: (status: SocketStatus) => void;
  onRoomJoined: (payload: {
    roomCode: string;
    seat: PlayerColor | 'spectator';
    state: CheckersGameState;
    players: RoomPlayersInfo;
    isPublic: boolean;
  }) => void;
  onStateUpdate: (payload: {
    roomCode: string;
    state: CheckersGameState;
    lastMove?: MoveRecord;
    players: RoomPlayersInfo;
  }) => void;
  onOpponentHover: (hover: OpponentHoverState) => void;
  onError: (message: string) => void;
}

export function getOrCreatePlayerToken(): string {
  const key = 'crownfall_player_token';
  try {
    let token = sessionStorage.getItem(key);
    if (!token) {
      token =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(key, token);
    }
    return token;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private shouldStayConnected = false;
  private activeRoomCode: string | null = null;
  private activePlayerName = 'Player';
  private pendingMessages: string[] = [];

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  private getWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  connect(): void {
    this.shouldStayConnected = true;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.callbacks.onStatusChange('connecting');
    const socket = new WebSocket(this.getWsUrl());
    this.ws = socket;

    socket.onopen = () => {
      this.callbacks.onStatusChange('connected');
      // Flush queued messages
      while (this.pendingMessages.length > 0 && socket.readyState === WebSocket.OPEN) {
        const msg = this.pendingMessages.shift();
        if (msg) socket.send(msg);
      }
      // Rejoin active room on reconnect
      if (this.activeRoomCode) {
        this.send({
          type: 'room:join',
          roomCode: this.activeRoomCode,
          playerName: this.activePlayerName,
          playerToken: getOrCreatePlayerToken(),
        });
      }
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping' });
      }, 25000);
    };

    socket.onmessage = (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      switch (data.type) {
        case 'room:joined': {
          this.activeRoomCode = String(data.roomCode);
          this.callbacks.onRoomJoined({
            roomCode: String(data.roomCode),
            seat: data.seat as PlayerColor | 'spectator',
            state: data.state as CheckersGameState,
            players: data.players as RoomPlayersInfo,
            isPublic: Boolean(data.isPublic),
          });
          break;
        }
        case 'game:state': {
          this.callbacks.onStateUpdate({
            roomCode: String(data.roomCode),
            state: data.state as CheckersGameState,
            lastMove: data.lastMove as MoveRecord | undefined,
            players: data.players as RoomPlayersInfo,
          });
          break;
        }
        case 'opponent:hover': {
          this.callbacks.onOpponentHover({
            seat: data.seat as PlayerColor,
            pieceId: (data.pieceId as string | null) ?? null,
            row: typeof data.row === 'number' ? data.row : null,
            col: typeof data.col === 'number' ? data.col : null,
          });
          break;
        }
        case 'room:error': {
          this.callbacks.onError(String(data.message || 'Room error'));
          break;
        }
      }
    };

    socket.onclose = () => {
      this.ws = null;
      if (this.pingTimer) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.callbacks.onStatusChange('disconnected');
      if (this.shouldStayConnected) {
        if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => {
          this.connect();
        }, 1800);
      }
    };

    socket.onerror = () => {
      // Handled by onclose
    };
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.activeRoomCode = null;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatusChange('disconnected');
  }

  private send(payload: unknown): void {
    const raw = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else {
      this.pendingMessages.push(raw);
      this.connect();
    }
  }

  createRoom(playerName: string, isPublic = true): void {
    this.activePlayerName = playerName;
    this.activeRoomCode = null;
    this.send({
      type: 'room:create',
      playerName,
      playerToken: getOrCreatePlayerToken(),
      isPublic,
    });
  }

  joinRoom(roomCode: string, playerName: string): void {
    this.activePlayerName = playerName;
    this.activeRoomCode = roomCode.toUpperCase();
    this.send({
      type: 'room:join',
      roomCode: this.activeRoomCode,
      playerName,
      playerToken: getOrCreatePlayerToken(),
    });
  }

  leaveRoom(): void {
    if (this.activeRoomCode) {
      this.send({
        type: 'room:leave',
        roomCode: this.activeRoomCode,
        playerToken: getOrCreatePlayerToken(),
      });
    }
    this.activeRoomCode = null;
  }

  sendMove(roomCode: string, pieceId: string, toRow: number, toCol: number): void {
    this.send({
      type: 'game:move',
      roomCode,
      playerToken: getOrCreatePlayerToken(),
      pieceId,
      toRow,
      toCol,
    });
  }

  sendHover(
    roomCode: string,
    pieceId: string | null,
    row: number | null,
    col: number | null
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'game:hover',
        roomCode,
        playerToken: getOrCreatePlayerToken(),
        pieceId,
        row,
        col,
      })
    );
  }

  requestRematch(roomCode: string): void {
    this.send({
      type: 'game:rematch',
      roomCode,
      playerToken: getOrCreatePlayerToken(),
    });
  }

  resign(roomCode: string): void {
    this.send({
      type: 'game:resign',
      roomCode,
      playerToken: getOrCreatePlayerToken(),
    });
  }
}

export async function fetchOpenRooms(): Promise<OpenRoomSummary[]> {
  try {
    const res = await fetch('/api/rooms');
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: OpenRoomSummary[] };
    return data.rooms ?? [];
  } catch {
    return [];
  }
}
