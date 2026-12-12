export type PlayerColor = 'crimson' | 'ivory';
export type AiDifficulty = 'casual' | 'tactical' | 'grandmaster';

export interface Piece {
  id: string;
  color: PlayerColor;
  isKing: boolean;
  row: number;
  col: number;
}

export interface CapturedPiece {
  id: string;
  color: PlayerColor;
  isKing: boolean;
  capturedOrder: number;
}

export interface MoveRecord {
  moveNumber: number;
  player: PlayerColor;
  pieceId: string;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  capturedId?: string;
  capturedRow?: number;
  capturedCol?: number;
  promoted: boolean;
  notation: string;
}

export interface LegalMove {
  pieceId: string;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  capturedId?: string;
  capturedRow?: number;
  capturedCol?: number;
  promotes: boolean;
  notation: string;
}

export interface CheckersGameState {
  pieces: Piece[];
  captured: CapturedPiece[];
  turn: PlayerColor;
  chainPieceId: string | null;
  winner: PlayerColor | 'draw' | null;
  winReason: string | null;
  moveCount: number;
  movesSinceCaptureOrAdvance: number;
  history: MoveRecord[];
}

export function isPlayableSquare(row: number, col: number): boolean {
  return (row + col) % 2 === 1;
}

export function squareToNumber(row: number, col: number): number {
  if (!isPlayableSquare(row, col)) return 0;
  return row * 4 + Math.floor(col / 2) + 1;
}

export function createInitialGameState(): CheckersGameState {
  const pieces: Piece[] = [];
  let ivoryIdx = 0;
  let crimsonIdx = 0;

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      if (!isPlayableSquare(row, col)) continue;
      if (row < 3) {
        pieces.push({
          id: `i-${ivoryIdx++}`,
          color: 'ivory',
          isKing: false,
          row,
          col,
        });
      } else if (row > 4) {
        pieces.push({
          id: `c-${crimsonIdx++}`,
          color: 'crimson',
          isKing: false,
          row,
          col,
        });
      }
    }
  }

  return {
    pieces,
    captured: [],
    turn: 'crimson',
    chainPieceId: null,
    winner: null,
    winReason: null,
    moveCount: 0,
    movesSinceCaptureOrAdvance: 0,
    history: [],
  };
}

export function cloneGameState(state: CheckersGameState): CheckersGameState {
  return {
    pieces: state.pieces.map((p) => ({ ...p })),
    captured: state.captured.map((c) => ({ ...c })),
    turn: state.turn,
    chainPieceId: state.chainPieceId,
    winner: state.winner,
    winReason: state.winReason,
    moveCount: state.moveCount,
    movesSinceCaptureOrAdvance: state.movesSinceCaptureOrAdvance,
    history: [...state.history],
  };
}

function getDirections(piece: Piece): ReadonlyArray<readonly [number, number]> {
  if (piece.isKing) {
    return [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
  }
  if (piece.color === 'crimson') {
    return [
      [-1, -1],
      [-1, 1],
    ];
  }
  return [
    [1, -1],
    [1, 1],
  ];
}

function isInsideBoard(row: number, col: number): boolean {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

function pieceAt(pieces: Piece[], row: number, col: number): Piece | undefined {
  return pieces.find((p) => p.row === row && p.col === col);
}

function getCaptureMovesForPiece(pieces: Piece[], piece: Piece): LegalMove[] {
  const captures: LegalMove[] = [];
  const dirs = getDirections(piece);

  for (const [dr, dc] of dirs) {
    const midRow = piece.row + dr;
    const midCol = piece.col + dc;
    const landRow = piece.row + dr * 2;
    const landCol = piece.col + dc * 2;

    if (!isInsideBoard(landRow, landCol)) continue;
    const midPiece = pieceAt(pieces, midRow, midCol);
    if (!midPiece || midPiece.color === piece.color) continue;
    if (pieceAt(pieces, landRow, landCol)) continue;

    const promotes =
      !piece.isKing &&
      ((piece.color === 'crimson' && landRow === 0) ||
        (piece.color === 'ivory' && landRow === 7));

    captures.push({
      pieceId: piece.id,
      fromRow: piece.row,
      fromCol: piece.col,
      toRow: landRow,
      toCol: landCol,
      capturedId: midPiece.id,
      capturedRow: midPiece.row,
      capturedCol: midPiece.col,
      promotes,
      notation: `${squareToNumber(piece.row, piece.col)}x${squareToNumber(landRow, landCol)}`,
    });
  }

  return captures;
}

function getSimpleMovesForPiece(pieces: Piece[], piece: Piece): LegalMove[] {
  const moves: LegalMove[] = [];
  const dirs = getDirections(piece);

  for (const [dr, dc] of dirs) {
    const nextRow = piece.row + dr;
    const nextCol = piece.col + dc;
    if (!isInsideBoard(nextRow, nextCol)) continue;
    if (pieceAt(pieces, nextRow, nextCol)) continue;

    const promotes =
      !piece.isKing &&
      ((piece.color === 'crimson' && nextRow === 0) ||
        (piece.color === 'ivory' && nextRow === 7));

    moves.push({
      pieceId: piece.id,
      fromRow: piece.row,
      fromCol: piece.col,
      toRow: nextRow,
      toCol: nextCol,
      promotes,
      notation: `${squareToNumber(piece.row, piece.col)}-${squareToNumber(nextRow, nextCol)}`,
    });
  }

  return moves;
}

export function getLegalMoves(state: CheckersGameState): LegalMove[] {
  if (state.winner) return [];

  if (state.chainPieceId) {
    const chainPiece = state.pieces.find((p) => p.id === state.chainPieceId);
    if (!chainPiece || chainPiece.color !== state.turn) return [];
    return getCaptureMovesForPiece(state.pieces, chainPiece);
  }

  const playerPieces = state.pieces.filter((p) => p.color === state.turn);
  const allCaptures: LegalMove[] = [];
  for (const piece of playerPieces) {
    allCaptures.push(...getCaptureMovesForPiece(state.pieces, piece));
  }
  if (allCaptures.length > 0) {
    return allCaptures;
  }

  const allSimple: LegalMove[] = [];
  for (const piece of playerPieces) {
    allSimple.push(...getSimpleMovesForPiece(state.pieces, piece));
  }
  return allSimple;
}

export function applyMove(
  state: CheckersGameState,
  pieceId: string,
  toRow: number,
  toCol: number
): { nextState: CheckersGameState; move: LegalMove; continuedChain: boolean } | null {
  const legal = getLegalMoves(state);
  const chosen = legal.find(
    (m) => m.pieceId === pieceId && m.toRow === toRow && m.toCol === toCol
  );
  if (!chosen) return null;

  const next = cloneGameState(state);
  const movingPiece = next.pieces.find((p) => p.id === pieceId);
  if (!movingPiece) return null;

  const wasKing = movingPiece.isKing;
  movingPiece.row = chosen.toRow;
  movingPiece.col = chosen.toCol;
  if (chosen.promotes) {
    movingPiece.isKing = true;
  }

  let didCapture = false;
  if (chosen.capturedId) {
    const capIdx = next.pieces.findIndex((p) => p.id === chosen.capturedId);
    if (capIdx !== -1) {
      const [removed] = next.pieces.splice(capIdx, 1);
      const sameColorCount = next.captured.filter(
        (c) => c.color === removed.color
      ).length;
      next.captured.push({
        id: removed.id,
        color: removed.color,
        isKing: removed.isKing,
        capturedOrder: sameColorCount,
      });
      didCapture = true;
    }
  }

  next.moveCount += 1;
  next.movesSinceCaptureOrAdvance =
    didCapture || !wasKing ? 0 : next.movesSinceCaptureOrAdvance + 1;

  next.history.push({
    moveNumber: next.moveCount,
    player: state.turn,
    pieceId: chosen.pieceId,
    fromRow: chosen.fromRow,
    fromCol: chosen.fromCol,
    toRow: chosen.toRow,
    toCol: chosen.toCol,
    capturedId: chosen.capturedId,
    capturedRow: chosen.capturedRow,
    capturedCol: chosen.capturedCol,
    promoted: chosen.promotes,
    notation: chosen.notation,
  });

  // Multi-jump check: only if captured and did not just promote to king
  let continuedChain = false;
  if (didCapture && !chosen.promotes) {
    const followUpCaptures = getCaptureMovesForPiece(next.pieces, movingPiece);
    if (followUpCaptures.length > 0) {
      next.chainPieceId = movingPiece.id;
      continuedChain = true;
      return { nextState: next, move: chosen, continuedChain };
    }
  }

  // Turn passes
  next.chainPieceId = null;
  next.turn = state.turn === 'crimson' ? 'ivory' : 'crimson';

  // Evaluate end conditions
  const opponentPieces = next.pieces.filter((p) => p.color === next.turn);
  if (opponentPieces.length === 0) {
    next.winner = state.turn;
    next.winReason = 'All opponent pieces captured';
  } else if (getLegalMoves(next).length === 0) {
    next.winner = state.turn;
    next.winReason = 'Opponent has no legal moves';
  } else if (next.movesSinceCaptureOrAdvance >= 40) {
    next.winner = 'draw';
    next.winReason = '40-move draw without progress';
  }

  return { nextState: next, move: chosen, continuedChain };
}

// --- AI Engine (Minimax with Alpha-Beta Pruning) ---

function evaluateState(state: CheckersGameState, perspective: PlayerColor): number {
  if (state.winner === perspective) return 10000 - state.moveCount;
  if (state.winner && state.winner !== 'draw') return -10000 + state.moveCount;
  if (state.winner === 'draw') return 0;

  let score = 0;
  for (const p of state.pieces) {
    let val = p.isKing ? 180 : 100;
    // Positional advancement bonus for pawns
    if (!p.isKing) {
      const advance = p.color === 'crimson' ? 7 - p.row : p.row;
      val += advance * 4;
    }
    // Center control bonus
    if (p.col >= 2 && p.col <= 5 && p.row >= 2 && p.row <= 5) {
      val += 8;
    }
    // Back-row defense bonus for unpromoted pieces
    if (!p.isKing) {
      if ((p.color === 'crimson' && p.row === 7) || (p.color === 'ivory' && p.row === 0)) {
        val += 10;
      }
    }

    if (p.color === perspective) score += val;
    else score -= val;
  }

  return score;
}

function minimax(
  state: CheckersGameState,
  depth: number,
  alpha: number,
  beta: number,
  perspective: PlayerColor
): number {
  if (depth <= 0 || state.winner !== null) {
    return evaluateState(state, perspective);
  }

  const moves = getLegalMoves(state);
  if (moves.length === 0) {
    return evaluateState(state, perspective);
  }

  const isMaximizing = state.turn === perspective;

  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      const res = applyMove(state, move.pieceId, move.toRow, move.toCol);
      if (!res) continue;
      // Don't burn search depth on forced mid-chain jump
      const nextDepth = res.continuedChain ? depth : depth - 1;
      const evalScore = minimax(res.nextState, nextDepth, alpha, beta, perspective);
      if (evalScore > maxEval) maxEval = evalScore;
      if (evalScore > alpha) alpha = evalScore;
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      const res = applyMove(state, move.pieceId, move.toRow, move.toCol);
      if (!res) continue;
      const nextDepth = res.continuedChain ? depth : depth - 1;
      const evalScore = minimax(res.nextState, nextDepth, alpha, beta, perspective);
      if (evalScore < minEval) minEval = evalScore;
      if (evalScore < beta) beta = evalScore;
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

export function chooseAiMove(
  state: CheckersGameState,
  difficulty: AiDifficulty
): LegalMove | null {
  const moves = getLegalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const depth =
    difficulty === 'casual' ? 2 : difficulty === 'tactical' ? 4 : 6;
  const noise =
    difficulty === 'casual' ? 18 : difficulty === 'tactical' ? 4 : 0;

  let bestScore = -Infinity;
  let bestMoves: LegalMove[] = [];

  for (const move of moves) {
    const res = applyMove(state, move.pieceId, move.toRow, move.toCol);
    if (!res) continue;
    const score =
      minimax(
        res.nextState,
        res.continuedChain ? depth : depth - 1,
        -Infinity,
        Infinity,
        state.turn
      ) +
      (noise > 0 ? (Math.random() - 0.5) * noise : 0);

    if (score > bestScore + 0.01) {
      bestScore = score;
      bestMoves = [move];
    } else if (Math.abs(score - bestScore) <= 0.01) {
      bestMoves.push(move);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] || moves[0];
}
