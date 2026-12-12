import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  RotateCcw,
  Smartphone,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  applyMove,
  chooseAiMove,
  createInitialGameState,
  getLegalMoves,
  type AiDifficulty,
  type CheckersGameState,
  type MoveRecord,
  type PlayerColor,
} from './game/checkersEngine';
import {
  MultiplayerClient,
  type OpponentHoverState,
  type RoomPlayersInfo,
  type SocketStatus,
} from './network/multiplayerClient';
import {
  CheckersSceneController,
  type CameraPreset,
} from './three/physicsAndScene';
import { soundEngine } from './three/soundEffects';
import type { BoardTheme } from './three/texturesAndMaterials';
import { InstallMobileModal } from './components/InstallMobileModal';
import { MultiplayerModal } from './components/MultiplayerModal';
import { useOnlineStatus, usePWAInstall } from './pwa/usePWA';

type PlayMode = 'ai' | 'local' | 'online';

const PREFS_KEY = 'crownfall_prefs_v1';

interface SavedPrefs {
  theme: BoardTheme;
  difficulty: AiDifficulty;
  muted: boolean;
  autoFlipLocal: boolean;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
      return {
        theme: parsed.theme ?? 'walnut',
        difficulty: parsed.difficulty ?? 'tactical',
        muted: Boolean(parsed.muted),
        autoFlipLocal: parsed.autoFlipLocal !== false,
      };
    }
  } catch {
    // ignore
  }
  return {
    theme: 'walnut',
    difficulty: 'tactical',
    muted: false,
    autoFlipLocal: true,
  };
}

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);

  const [mode, setMode] = useState<PlayMode>('ai');
  const [difficulty, setDifficulty] = useState<AiDifficulty>(
    initialPrefs.difficulty
  );
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(initialPrefs.theme);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('angled');
  const [muted, setMuted] = useState<boolean>(initialPrefs.muted);
  const [autoFlipLocal, setAutoFlipLocal] = useState<boolean>(
    initialPrefs.autoFlipLocal
  );
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [gameState, setGameState] = useState<CheckersGameState>(() =>
    createInitialGameState()
  );
  const [undoStack, setUndoStack] = useState<CheckersGameState[]>([]);
  const [lastMove, setLastMove] = useState<MoveRecord | undefined>(undefined);
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);

  // Multiplayer state
  const [socketStatus, setSocketStatus] =
    useState<SocketStatus>('disconnected');
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [localSeat, setLocalSeat] = useState<PlayerColor | 'spectator' | null>(
    null
  );
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayersInfo | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnlineNet = useOnlineStatus();

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CheckersSceneController | null>(null);
  const mpClientRef = useRef<MultiplayerClient | null>(null);

  // Mutable refs for event callbacks inside Three.js
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;
  const activeRoomRef = useRef(activeRoomCode);
  activeRoomRef.current = activeRoomCode;
  const localSeatRef = useRef(localSeat);
  localSeatRef.current = localSeat;

  // Persist user preferences
  useEffect(() => {
    soundEngine.muted = muted;
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          theme: boardTheme,
          difficulty,
          muted,
          autoFlipLocal,
        } satisfies SavedPrefs)
      );
    } catch {
      // ignore
    }
  }, [boardTheme, difficulty, muted, autoFlipLocal]);

  const legalMoves = useMemo(() => getLegalMoves(gameState), [gameState]);
  const hasForcedCapture = useMemo(
    () => legalMoves.some((m) => Boolean(m.capturedId)),
    [legalMoves]
  );

  const canLocalInteract = useMemo(() => {
    if (gameState.winner) return false;
    if (mode === 'ai') return gameState.turn === 'crimson' && !aiThinking;
    if (mode === 'local') return true;
    if (mode === 'online') {
      return (
        Boolean(activeRoomCode) &&
        localSeat !== null &&
        localSeat !== 'spectator' &&
        gameState.turn === localSeat
      );
    }
    return false;
  }, [gameState.winner, gameState.turn, mode, aiThinking, activeRoomCode, localSeat]);

  const handleAttemptMove = useCallback(
    (pieceId: string, toRow: number, toCol: number) => {
      const current = gameStateRef.current;
      if (current.winner) return;

      if (modeRef.current === 'online') {
        const roomCode = activeRoomRef.current;
        const seat = localSeatRef.current;
        if (!roomCode || !seat || seat === 'spectator' || current.turn !== seat) {
          return;
        }
        // Optimistic local validation before sending to server
        const preview = applyMove(current, pieceId, toRow, toCol);
        if (!preview) return;
        setLastMove(
          preview.nextState.history[preview.nextState.history.length - 1]
        );
        setGameState(preview.nextState);
        setSelectedPieceId(
          preview.continuedChain ? preview.nextState.chainPieceId : null
        );
        mpClientRef.current?.sendMove(roomCode, pieceId, toRow, toCol);
        return;
      }

      if (modeRef.current === 'ai' && current.turn !== 'crimson') return;

      const result = applyMove(current, pieceId, toRow, toCol);
      if (!result) return;

      setUndoStack((prev) => [...prev.slice(-24), current]);
      setLastMove(
        result.nextState.history[result.nextState.history.length - 1]
      );
      setGameState(result.nextState);
      setSelectedPieceId(
        result.continuedChain ? result.nextState.chainPieceId : null
      );
    },
    []
  );

  // Mount Three.js scene once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const controller = new CheckersSceneController(mount, initialPrefs.theme, {
      onSelectPiece: (pid) => {
        setSelectedPieceId(pid);
      },
      onAttemptMove: (pid, r, c) => {
        handleAttemptMove(pid, r, c);
      },
      onHoverSquareOrPiece: (pid, row, col) => {
        if (modeRef.current === 'online' && activeRoomRef.current) {
          mpClientRef.current?.sendHover(activeRoomRef.current, pid, row, col);
        }
      },
      onContextLostChange: (lost) => {
        setContextLost(lost);
      },
    });

    sceneRef.current = controller;
    return () => {
      controller.dispose();
      sceneRef.current = null;
    };
  }, [handleAttemptMove, initialPrefs.theme]);

  // Sync game state & legal moves to 3D scene
  useEffect(() => {
    sceneRef.current?.syncState(gameState, legalMoves, canLocalInteract, lastMove);
  }, [gameState, legalMoves, canLocalInteract, lastMove]);

  // Sync selected piece id when changed by chain or undo
  useEffect(() => {
    sceneRef.current?.setSelectedPieceId(selectedPieceId);
  }, [selectedPieceId]);

  // Update board theme
  useEffect(() => {
    sceneRef.current?.setBoardTheme(boardTheme);
  }, [boardTheme]);

  // Camera perspective sync
  useEffect(() => {
    let side: PlayerColor = 'crimson';
    if (mode === 'online' && localSeat === 'ivory') {
      side = 'ivory';
    } else if (mode === 'local' && autoFlipLocal) {
      side = gameState.turn;
    }
    sceneRef.current?.setCameraPreset(cameraPreset, side);
  }, [cameraPreset, mode, localSeat, autoFlipLocal, gameState.turn]);

  // Keyboard shortcut 'H' for Zen / Hide Controls
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Solo AI turn driver (supports multi-jump chains step by step)
  useEffect(() => {
    if (mode !== 'ai') return;
    if (gameState.winner || gameState.turn !== 'ivory') {
      setAiThinking(false);
      return;
    }

    setAiThinking(true);
    const delay = gameState.chainPieceId ? 420 : 520;
    const timer = window.setTimeout(() => {
      const current = gameStateRef.current;
      if (current.winner || current.turn !== 'ivory') return;
      const move = chooseAiMove(current, difficulty);
      if (move) {
        const res = applyMove(current, move.pieceId, move.toRow, move.toCol);
        if (res) {
          setLastMove(
            res.nextState.history[res.nextState.history.length - 1]
          );
          setGameState(res.nextState);
          setSelectedPieceId(
            res.continuedChain ? res.nextState.chainPieceId : null
          );
          if (!res.continuedChain) {
            setAiThinking(false);
          }
          return;
        }
      }
      setAiThinking(false);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [mode, gameState, difficulty]);

  // Initialize WebSocket Multiplayer client
  useEffect(() => {
    const client = new MultiplayerClient({
      onStatusChange: (status) => {
        setSocketStatus(status);
      },
      onRoomJoined: ({ roomCode, seat, state, players }) => {
        setMpError(null);
        setMode('online');
        setActiveRoomCode(roomCode);
        setLocalSeat(seat);
        setRoomPlayers(players);
        setLastMove(state.history[state.history.length - 1]);
        setGameState(state);
        setSelectedPieceId(state.chainPieceId);
        // Update URL query param cleanly without reloading
        const url = new URL(window.location.href);
        url.searchParams.set('room', roomCode);
        window.history.replaceState({}, '', url.toString());
      },
      onStateUpdate: ({ state, lastMove: remoteLast, players }) => {
        setRoomPlayers(players);
        setLastMove(remoteLast);
        setGameState(state);
        setSelectedPieceId(state.chainPieceId);
        sceneRef.current?.setOpponentHover(null, null);
      },
      onOpponentHover: (hover: OpponentHoverState) => {
        sceneRef.current?.setOpponentHover(hover.row, hover.col);
      },
      onError: (msg) => {
        setMpError(msg);
      },
    });

    mpClientRef.current = client;

    // Auto-join if ?room=XXXXXX is in URL
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam && roomParam.trim().length >= 4) {
      const code = roomParam.trim().toUpperCase();
      let savedName = 'Player';
      try {
        savedName = localStorage.getItem('crownfall_player_name') || 'Player';
      } catch {
        // ignore
      }
      client.connect();
      client.joinRoom(code, savedName);
    }

    return () => {
      client.disconnect();
      mpClientRef.current = null;
    };
  }, []);

  const switchMode = (nextMode: PlayMode) => {
    if (nextMode === 'online') {
      mpClientRef.current?.connect();
      setMpError(null);
      setMpModalOpen(true);
      return;
    }

    if (activeRoomCode) {
      mpClientRef.current?.leaveRoom();
      setActiveRoomCode(null);
      setLocalSeat(null);
      setRoomPlayers(null);
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }

    setMode(nextMode);
    setAiThinking(false);
    setUndoStack([]);
    setLastMove(undefined);
    setSelectedPieceId(null);
    setGameState(createInitialGameState());
  };

  const handleNewMatch = () => {
    if (mode === 'online' && activeRoomCode) {
      mpClientRef.current?.requestRematch(activeRoomCode);
      return;
    }
    setAiThinking(false);
    setUndoStack([]);
    setLastMove(undefined);
    setSelectedPieceId(null);
    setGameState(createInitialGameState());
  };

  const handleUndo = () => {
    if (mode === 'online' || aiThinking || undoStack.length === 0) return;
    if (mode === 'ai') {
      // Step back to Crimson's previous turn start
      let idx = undoStack.length - 1;
      while (idx > 0 && undoStack[idx].turn !== 'crimson') {
        idx--;
      }
      const restored = undoStack[idx];
      if (restored) {
        setUndoStack(undoStack.slice(0, idx));
        setLastMove(undefined);
        setSelectedPieceId(restored.chainPieceId);
        setGameState(restored);
      }
    } else {
      const prev = undoStack[undoStack.length - 1];
      setUndoStack(undoStack.slice(0, -1));
      setLastMove(undefined);
      setSelectedPieceId(prev.chainPieceId);
      setGameState(prev);
    }
  };

  const crimsonCount = useMemo(
    () => gameState.pieces.filter((p) => p.color === 'crimson').length,
    [gameState.pieces]
  );
  const ivoryCount = useMemo(
    () => gameState.pieces.filter((p) => p.color === 'ivory').length,
    [gameState.pieces]
  );

  const turnLabel = useMemo(() => {
    if (gameState.winner === 'draw') return 'Match Drawn';
    if (gameState.winner === 'crimson') return 'Crimson Wins';
    if (gameState.winner === 'ivory') return 'Ivory Wins';
    if (mode === 'ai' && gameState.turn === 'ivory') return 'AI Thinking';
    if (gameState.chainPieceId) {
      return `${gameState.turn === 'crimson' ? 'Crimson' : 'Ivory'} Chain Jump`;
    }
    return `${gameState.turn === 'crimson' ? 'Crimson' : 'Ivory'} to Move`;
  }, [gameState.winner, gameState.turn, gameState.chainPieceId, mode]);

  const rematchVoted = Boolean(
    mode === 'online' &&
      localSeat &&
      localSeat !== 'spectator' &&
      roomPlayers?.rematchVotes.includes(localSeat)
  );

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#121110]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {contextLost && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#121110]/95 p-6 text-center">
          <h2 className="font-display text-2xl font-semibold text-[#f4efe6]">
            3D Graphics Context Paused
          </h2>
          <p className="mt-2 max-w-md text-sm text-[#b8afa2]">
            Your device temporarily reclaimed GPU memory. Reload the table to restore the 3D board.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-5 min-h-[44px] px-6 rounded-xl bg-amber-500 text-[#121110] font-semibold text-sm"
          >
            Restore 3D Table
          </button>
        </div>
      )}

      {/* Top Bar Contract: 3 Zones (Wordmark — Nav Links — Primary Action) */}
      <header className="fixed top-0 left-0 right-0 z-20 pt-safe pointer-events-none">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 md:gap-8 px-4 sm:px-6 py-3 bg-[#121110]/92 border-b border-[#29241f] pointer-events-auto">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNewMatch();
            }}
            className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f4efe6] whitespace-nowrap shrink-0"
          >
            Crownfall
          </a>

          {/* Zone 2: Clean Single-Line Mode & Utility Links */}
          <nav
            aria-label="Game modes"
            className="flex items-center gap-3 sm:gap-6 overflow-x-auto text-xs sm:text-sm font-medium"
          >
            <button
              onClick={() => switchMode('ai')}
              className={`min-h-[40px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'ai'
                  ? 'border-amber-400 text-[#f4efe6]'
                  : 'border-transparent text-[#a89f91] hover:text-[#f4efe6]'
              }`}
            >
              Solo AI
            </button>
            <button
              onClick={() => switchMode('local')}
              className={`min-h-[40px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'local'
                  ? 'border-amber-400 text-[#f4efe6]'
                  : 'border-transparent text-[#a89f91] hover:text-[#f4efe6]'
              }`}
            >
              Pass & Play
            </button>
            <button
              onClick={() => switchMode('online')}
              className={`min-h-[40px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'online'
                  ? 'border-amber-400 text-[#f4efe6]'
                  : 'border-transparent text-[#a89f91] hover:text-[#f4efe6]'
              }`}
            >
              {activeRoomCode ? `Table ${activeRoomCode}` : 'Online'}
            </button>
            <button
              onClick={() => setInstallModalOpen(true)}
              className="min-h-[40px] px-1 border-b-2 border-transparent text-[#a89f91] hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5 hidden sm:inline" />
              USB Install
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {isInstallable && !isInstalled ? (
              <button
                onClick={install}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#121110] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            ) : isIOS && !isInstalled ? (
              <button
                onClick={() => setInstallModalOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#121110] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Install
              </button>
            ) : (
              <button
                onClick={handleNewMatch}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#27221c] hover:bg-[#332d25] border border-[#3a332b] text-[#f4efe6] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {mode === 'online' ? 'Rematch' : 'New Match'}
              </button>
            )}
          </div>
        </div>

        {/* Compact Unboxed Match Strip (Zero pills, tabular numerals) */}
        <div className="mx-auto mt-2 flex w-fit max-w-[94vw] items-center gap-3 rounded-xl bg-[#141210]/90 border border-[#2a251f] px-4 py-1.5 text-xs text-[#c9c0b2] pointer-events-auto">
          <span className="flex items-center gap-1.5 font-medium text-[#f4efe6] tabular-nums whitespace-nowrap">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#9e232a] border border-amber-300/60" />
            Crimson {crimsonCount}
          </span>
          <span aria-hidden="true" className="text-[#5e564c]">
            ·
          </span>
          <span className="flex items-center gap-1.5 font-medium text-[#f4efe6] tabular-nums whitespace-nowrap">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#e8dfd0] border border-amber-300/60" />
            Ivory {ivoryCount}
          </span>
          <span aria-hidden="true" className="text-[#5e564c]">
            ·
          </span>
          <span
            className={`font-semibold whitespace-nowrap ${
              gameState.winner ? 'text-amber-300' : 'text-[#f4efe6]'
            }`}
          >
            {turnLabel}
          </span>
          {hasForcedCapture && !gameState.winner && (
            <>
              <span aria-hidden="true" className="text-[#5e564c] hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline text-amber-300 font-medium whitespace-nowrap">
                Jump Mandatory
              </span>
            </>
          )}
          {mode === 'online' && activeRoomCode && (
            <>
              <span aria-hidden="true" className="text-[#5e564c]">
                ·
              </span>
              <button
                onClick={() => setMpModalOpen(true)}
                className="text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap"
              >
                {localSeat === 'spectator'
                  ? 'Spectating'
                  : localSeat
                    ? `Seat: ${localSeat === 'crimson' ? 'Crimson' : 'Ivory'}`
                    : 'Table'}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Victory / Draw Modal Card */}
      {gameState.winner && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-4 pointer-events-auto">
          <div className="w-full max-w-sm rounded-2xl bg-[#181613] border border-[#342e27] p-6 text-center shadow-2xl">
            <p className="text-xs font-medium text-amber-300">
              Match Complete · {gameState.moveCount} Moves
            </p>
            <h2 className="mt-2 font-display text-3xl font-semibold text-[#f4efe6]">
              {gameState.winner === 'draw'
                ? 'Stalemate Draw'
                : gameState.winner === 'crimson'
                  ? 'Crimson Prevails'
                  : 'Ivory Prevails'}
            </h2>
            {gameState.winReason && (
              <p className="mt-2 text-sm text-[#b8afa2]">
                {gameState.winReason}
              </p>
            )}
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                onClick={handleNewMatch}
                disabled={rematchVoted}
                className="min-h-[46px] flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#121110] font-semibold text-sm transition-colors"
              >
                {mode === 'online'
                  ? rematchVoted
                    ? 'Waiting for Opponent...'
                    : 'Request Rematch'
                  : 'Play Again'}
              </button>
              {mode === 'online' && (
                <button
                  onClick={() => switchMode('ai')}
                  className="min-h-[46px] px-4 rounded-xl bg-[#26221d] hover:bg-[#322d26] text-xs font-semibold text-[#e3dacb] transition-colors"
                >
                  Solo AI
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Offline Connectivity Banner */}
      {!isOnlineNet && (
        <div className="fixed bottom-24 left-4 z-20 flex items-center gap-2 rounded-xl bg-[#272017] border border-amber-700/50 px-3 py-2 text-xs font-medium text-amber-200 shadow-lg">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode · Solo AI & Local Play Active</span>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div
        className={`fixed bottom-0 left-1/2 -translate-x-1/2 z-20 w-[min(940px,96vw)] pb-safe transition-transform duration-300 ease-out ${
          dockCollapsed ? 'translate-y-[calc(100%-44px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            onClick={() => setDockCollapsed((c) => !c)}
            className="min-h-[36px] px-4 rounded-t-xl bg-[#181613]/95 border border-b-0 border-[#2e2923] text-xs font-medium text-[#b8afa2] hover:text-[#f4efe6] flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Show Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Hide Controls
              </>
            )}
          </button>
        </div>

        <div className="rounded-2xl bg-[#181613]/95 border border-[#2e2923] px-3 sm:px-4 py-2.5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Camera Presets */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11100e] border border-[#26211c]">
              {(['angled', 'overhead', 'cinematic'] as const).map((preset) => (
                <button
                  key={preset}
                  onClick={() => setCameraPreset(preset)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    cameraPreset === preset
                      ? 'bg-[#2a251f] text-amber-300'
                      : 'text-[#9d9487] hover:text-[#f4efe6]'
                  }`}
                >
                  {preset === 'cinematic' ? 'Low' : preset}
                </button>
              ))}
            </div>

            {/* Board Finish */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11100e] border border-[#26211c]">
              {(['walnut', 'obsidian', 'maple'] as const).map((theme) => (
                <button
                  key={theme}
                  onClick={() => setBoardTheme(theme)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    boardTheme === theme
                      ? 'bg-[#2a251f] text-amber-300'
                      : 'text-[#9d9487] hover:text-[#f4efe6]'
                  }`}
                >
                  {theme}
                </button>
              ))}
            </div>

            {/* Mode-Specific Controls */}
            {mode === 'ai' && (
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11100e] border border-[#26211c]">
                {(['casual', 'tactical', 'grandmaster'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setDifficulty(lvl)}
                    className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                      difficulty === lvl
                        ? 'bg-[#2a251f] text-amber-300'
                        : 'text-[#9d9487] hover:text-[#f4efe6]'
                    }`}
                  >
                    {lvl === 'grandmaster' ? 'Master' : lvl}
                  </button>
                ))}
              </div>
            )}

            {mode === 'local' && (
              <button
                onClick={() => setAutoFlipLocal((f) => !f)}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                  autoFlipLocal
                    ? 'bg-[#2a251f] border-amber-500/40 text-amber-300'
                    : 'bg-[#11100e] border-[#26211c] text-[#9d9487]'
                }`}
              >
                Auto-Flip: {autoFlipLocal ? 'On' : 'Off'}
              </button>
            )}

            {mode === 'online' && activeRoomCode && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setMpModalOpen(true)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#2a251f] border border-[#3a332a] text-xs font-medium text-amber-300 whitespace-nowrap"
                >
                  Room {activeRoomCode}
                </button>
                {!gameState.winner && localSeat !== 'spectator' && (
                  <button
                    onClick={() => mpClientRef.current?.resign(activeRoomCode)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#241a1a] hover:bg-[#342020] border border-red-900/50 text-xs font-medium text-red-200 whitespace-nowrap"
                  >
                    Resign
                  </button>
                )}
              </div>
            )}

            {/* Utility Actions */}
            <div className="flex items-center gap-1.5 ml-auto">
              {mode !== 'online' && (
                <button
                  onClick={handleUndo}
                  disabled={undoStack.length === 0 || aiThinking}
                  className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-[#24201b] hover:bg-[#2f2a23] disabled:opacity-40 text-xs font-medium text-[#e3dacb] flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  aria-label="Undo move"
                >
                  <Undo2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Undo</span>
                </button>
              )}

              <button
                onClick={() => setMuted((m) => !m)}
                className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-[#24201b] hover:bg-[#2f2a23] text-xs font-medium text-[#e3dacb] flex items-center justify-center transition-colors"
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#8f8679]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-amber-300" />
                )}
              </button>

              <button
                onClick={handleNewMatch}
                className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-[#24201b] hover:bg-[#2f2a23] text-xs font-medium text-[#e3dacb] flex items-center gap-1.5 transition-colors whitespace-nowrap"
                aria-label="Reset match"
              >
                <RotateCcw className="w-4 h-4" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Online Multiplayer Modal */}
      <MultiplayerModal
        open={mpModalOpen}
        onClose={() => setMpModalOpen(false)}
        socketStatus={socketStatus}
        activeRoomCode={activeRoomCode}
        localSeat={localSeat}
        players={roomPlayers}
        errorMessage={mpError}
        onCreateRoom={(name, isPub) => {
          setMpError(null);
          mpClientRef.current?.createRoom(name, isPub);
        }}
        onJoinRoom={(code, name) => {
          setMpError(null);
          mpClientRef.current?.joinRoom(code, name);
        }}
        onLeaveRoom={() => {
          mpClientRef.current?.leaveRoom();
          setActiveRoomCode(null);
          setLocalSeat(null);
          setRoomPlayers(null);
          switchMode('ai');
          setMpModalOpen(false);
        }}
      />

      {/* USB Cable & PWA Mobile Installation Modal */}
      <InstallMobileModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onTriggerInstall={install}
      />
    </div>
  );
}
