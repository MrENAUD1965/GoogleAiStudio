import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, Lock, RefreshCw, Users, X } from 'lucide-react';
import {
  fetchOpenRooms,
  type OpenRoomSummary,
  type RoomPlayersInfo,
  type SocketStatus,
} from '../network/multiplayerClient';
import type { PlayerColor } from '../game/checkersEngine';

interface MultiplayerModalProps {
  open: boolean;
  onClose: () => void;
  socketStatus: SocketStatus;
  activeRoomCode: string | null;
  localSeat: PlayerColor | 'spectator' | null;
  players: RoomPlayersInfo | null;
  errorMessage: string | null;
  onCreateRoom: (playerName: string, isPublic: boolean) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onLeaveRoom: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  onClose,
  socketStatus,
  activeRoomCode,
  localSeat,
  players,
  errorMessage,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
}) => {
  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem('crownfall_player_name') || 'Player';
    } catch {
      return 'Player';
    }
  });
  const [joinCode, setJoinCode] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [openRooms, setOpenRooms] = useState<OpenRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const loadRooms = async () => {
    setLoadingRooms(true);
    const list = await fetchOpenRooms();
    setOpenRooms(list);
    setLoadingRooms(false);
  };

  useEffect(() => {
    if (open && !activeRoomCode) {
      loadRooms();
    }
  }, [open, activeRoomCode]);

  const saveName = (val: string) => {
    setPlayerName(val);
    try {
      localStorage.setItem('crownfall_player_name', val);
    } catch {
      // ignore
    }
  };

  if (!open) return null;

  const inviteUrl = activeRoomCode
    ? `${window.location.origin}/?room=${activeRoomCode}`
    : '';

  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mp-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#191714] border border-[#302b25] text-[#f4efe6] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2b2620]">
          <div className="flex items-center gap-3">
            <Users className="w-5 h-5 text-amber-400 shrink-0" />
            <h2
              id="mp-modal-title"
              className="font-display text-lg font-semibold tracking-tight"
            >
              Online Multiplayer Table
            </h2>
          </div>
          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#a89f91] hover:text-white hover:bg-[#26221d] transition-colors"
            aria-label="Close multiplayer dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {errorMessage && (
            <div className="rounded-xl bg-red-950/60 border border-red-800/60 px-4 py-3 text-xs text-red-200">
              {errorMessage}
            </div>
          )}

          {activeRoomCode ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-[#12100e] border border-[#2b2620] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#a89f91]">Room Code</span>
                  <span className="text-xs text-[#a89f91]">
                    Connection: {socketStatus === 'connected' ? 'Live' : socketStatus}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-2xl font-semibold tracking-widest text-amber-300 tabular-nums">
                    {activeRoomCode}
                  </span>
                  <button
                    onClick={copyInvite}
                    className="min-h-[40px] px-4 rounded-xl bg-[#2a251f] hover:bg-[#352f27] text-xs font-semibold text-[#f4efe6] flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {copiedInvite ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-400" />
                        Link Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        Copy Invite Link
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-xl bg-[#141210] border border-[#29241f] px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-[#9e232a] border border-amber-300/60" />
                    <span className="text-sm font-medium">
                      {players?.crimson?.name ?? 'Waiting for Crimson...'}
                    </span>
                  </div>
                  <span className="text-xs text-[#a89f91]">
                    {localSeat === 'crimson'
                      ? 'You'
                      : players?.crimson?.connected
                        ? 'Connected'
                        : 'Open'}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-[#141210] border border-[#29241f] px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-[#e8dfd0] border border-amber-300/60" />
                    <span className="text-sm font-medium">
                      {players?.ivory?.name ?? 'Waiting for opponent...'}
                    </span>
                  </div>
                  <span className="text-xs text-[#a89f91]">
                    {localSeat === 'ivory'
                      ? 'You'
                      : players?.ivory?.connected
                        ? 'Connected'
                        : 'Open Seat'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  onClick={onClose}
                  className="flex-1 min-h-[46px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#121110] font-semibold text-sm transition-colors"
                >
                  Return to 3D Board
                </button>
                <button
                  onClick={onLeaveRoom}
                  className="min-h-[46px] px-4 rounded-xl bg-[#26221d] hover:bg-[#332d26] text-xs font-semibold text-[#d6cec0] transition-colors"
                >
                  Leave Table
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="mp-player-name"
                  className="block text-xs font-medium text-[#b8afa2]"
                >
                  Your Display Name
                </label>
                <input
                  id="mp-player-name"
                  type="text"
                  maxLength={20}
                  value={playerName}
                  onChange={(e) => saveName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full min-h-[44px] rounded-xl bg-[#11100e] border border-[#2e2923] px-3.5 text-sm text-[#f4efe6] focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* Create Table */}
              <div className="rounded-xl bg-[#141210] border border-[#2a251f] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold">Host a New Table</span>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#1c1915]">
                    <button
                      onClick={() => setIsPublic(true)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        isPublic
                          ? 'bg-[#2c2620] text-amber-300'
                          : 'text-[#a89f91]'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Public
                    </button>
                    <button
                      onClick={() => setIsPublic(false)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        !isPublic
                          ? 'bg-[#2c2620] text-amber-300'
                          : 'text-[#a89f91]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Private
                    </button>
                  </div>
                </div>
                <button
                  onClick={() =>
                    onCreateRoom(playerName.trim() || 'Player 1', isPublic)
                  }
                  className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#121110] font-semibold text-sm transition-colors"
                >
                  Create 3D Table
                </button>
              </div>

              {/* Join by Code */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (joinCode.trim().length >= 4) {
                    onJoinRoom(
                      joinCode.trim().toUpperCase(),
                      playerName.trim() || 'Player 2'
                    );
                  }
                }}
                className="space-y-2"
              >
                <label
                  htmlFor="mp-join-code"
                  className="block text-xs font-medium text-[#b8afa2]"
                >
                  Join by Room Code
                </label>
                <div className="flex gap-2">
                  <input
                    id="mp-join-code"
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="e.g. K7M9P2"
                    className="flex-1 min-h-[44px] rounded-xl bg-[#11100e] border border-[#2e2923] px-3.5 font-mono text-sm tracking-wider text-[#f4efe6] uppercase focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={joinCode.trim().length < 4}
                    className="min-h-[44px] px-5 rounded-xl bg-[#2a251f] hover:bg-[#362f27] disabled:opacity-45 text-sm font-semibold text-[#f4efe6] transition-colors whitespace-nowrap"
                  >
                    Join Table
                  </button>
                </div>
              </form>

              {/* Public Lobby List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#b8afa2]">
                    Open Public Tables
                  </span>
                  <button
                    onClick={loadRooms}
                    className="min-h-[32px] px-2.5 rounded-lg text-xs text-[#a89f91] hover:text-white flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>
                </div>
                {openRooms.length === 0 ? (
                  <div className="rounded-xl bg-[#141210] border border-[#25211c] px-4 py-4 text-xs text-[#8f8679] text-center">
                    No open public tables right now. Host one above or share a private code.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {openRooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between rounded-xl bg-[#141210] border border-[#28231e] px-4 py-2.5"
                      >
                        <div>
                          <div className="text-sm font-medium text-[#f4efe6]">
                            {r.hostName}
                          </div>
                          <div className="text-xs text-[#8f8679] font-mono tabular-nums">
                            {r.code}
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            onJoinRoom(r.code, playerName.trim() || 'Player 2')
                          }
                          className="min-h-[40px] px-4 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-semibold text-amber-300 transition-colors"
                        >
                          Join
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
