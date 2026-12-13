import { useEffect, useState } from 'react';
import {
  Trophy,
  X,
  Clock,
  CloudUpload,
  CloudDownload,
  UserCheck,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { useProgressionStore } from '../../stores/progressionStore';
import { getSafeAvatarUrl, useAuthStore } from '../../stores/authStore';
import { getVehicleById, VehicleId } from '../../game/config/vehicles';
import {
  fetchLeaderboard,
  LeaderboardEntry,
  syncProfileToDatabase,
  loadProfileFromDatabase,
} from '../../services/cloudSync';
import { audioSystem } from '../../game/systems/AudioSystem';
import { DigitalsideConnectButton } from '../../components/DigitalsideConnectButton';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LeaderboardModal({ onClose }: { onClose: () => void }) {
  const { playerName, setPlayerIdentity, bestScore, coins } = useProgressionStore();
  const { connected, user, logout } = useAuthStore();
  const safeAvatar = getSafeAvatarUrl(user?.avatar);

  const [nameInput, setNameInput] = useState(playerName);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  const loadBoard = async () => {
    setLoading(true);
    const res = await fetchLeaderboard();
    setEntries(res.entries);
    setLoading(false);
  };

  useEffect(() => {
    loadBoard();
  }, []);

  useEffect(() => {
    if (connected && user) {
      setNameInput(useProgressionStore.getState().playerName);
    }
  }, [connected, user]);

  const handleSaveName = () => {
    audioSystem.playUiClick();
    setPlayerIdentity(nameInput);
    setSyncStatus({
      ok: true,
      text: `Nama pembalap diubah menjadi "${nameInput.trim() || 'Warga Jakarta'}"`,
    });
  };

  const handleCloudBackup = async () => {
    audioSystem.playUiClick();
    if (!connected) {
      setSyncStatus({
        ok: false,
        text: 'Masuk dengan Digitalside ID terlebih dahulu untuk menyimpan progres.',
      });
      return;
    }

    setPlayerIdentity(nameInput);
    setSyncing(true);
    const res = await syncProfileToDatabase();
    setSyncStatus({
      ok: res.ok,
      text: res.message || (res.ok ? 'Tersimpan!' : 'Gagal menyimpan.'),
    });
    setSyncing(false);
  };

  const handleCloudRestore = async () => {
    audioSystem.playUiClick();
    if (!connected) {
      setSyncStatus({
        ok: false,
        text: 'Masuk dengan Digitalside ID terlebih dahulu untuk memuat progres.',
      });
      return;
    }

    setSyncing(true);
    const res = await loadProfileFromDatabase();
    setSyncStatus({ ok: res.ok, text: res.message });
    if (res.ok) {
      const updated = useProgressionStore.getState();
      setNameInput(updated.playerName);
    }
    setSyncing(false);
  };

  const handleLogout = async () => {
    audioSystem.playUiClick();
    await logout();
    setSyncStatus({ ok: true, text: 'Berhasil keluar dari akun Digitalside ID.' });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#070B14]/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 select-none safe-area-pad">
      <div className="relative w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-2xl border-2 border-amber-400/70 bg-[#0F172A] shadow-[0_20px_60px_rgba(0,0,0,0.9)] overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 bg-gradient-to-r from-[#1E293B] via-[#0F172A] to-[#1E293B] border-b border-slate-700">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-6 h-6 text-[#FACC15] fill-[#FACC15]" />
            <div>
              <h2 className="font-display font-black text-lg sm:text-2xl tracking-wider text-white uppercase">
                PAPAN PERINGKAT & CLOUD SAVE
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300">
                Terhubung dengan Digitalside ID & Database PostgreSQL
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              audioSystem.playUiClick();
              onClose();
            }}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Digitalside ID Auth & Cloud Save Panel */}
          <div className="rounded-xl bg-[#162038] border border-sky-400/40 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-display font-black uppercase tracking-wider px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40">
                  AUTENTIKASI DIGITALSIDE ID
                </span>
                {connected && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                    ✓ Akun Terverifikasi
                  </span>
                )}
              </div>
              <div className="text-right text-xs text-amber-300 font-bold shrink-0">
                Rekor Skor: {bestScore.toLocaleString('id-ID')} • Koin: {coins.toLocaleString('id-ID')}
              </div>
            </div>

            {connected && user ? (
              <div className="space-y-3">
                {/* Connected Digitalside ID Profile Card */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0B101E]/85 border border-emerald-500/40 rounded-xl p-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {safeAvatar ? (
                      <img
                        src={safeAvatar}
                        alt={user.fullName || 'Avatar'}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover border border-sky-400/60 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-sky-500/20 border border-sky-400/50 flex items-center justify-center text-sky-300 font-display font-black text-lg shrink-0">
                        {(user.fullName || user.email || 'D').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="font-display font-black text-sm text-white truncate">
                          {user.fullName || 'Pengguna Digitalside ID'}
                        </span>
                      </div>
                      {user.email && (
                        <div className="text-xs text-slate-300 truncate">{user.email}</div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 border border-slate-600 hover:border-rose-500/50 text-xs font-bold text-slate-200 hover:text-rose-200 flex items-center gap-1.5 cursor-pointer self-start sm:self-center shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>

                {/* Callsign Display Name & Cloud Save/Restore Actions */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={nameInput}
                    maxLength={28}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Nama Tampilan Peringkat"
                    className="flex-1 bg-[#0B101E] border border-slate-600 focus:border-amber-400 rounded-xl px-3.5 py-2 text-sm font-bold text-white outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={handleSaveName}
                      className="px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4 text-emerald-400" />
                      <span>Set Nama</span>
                    </button>
                    <button
                      onClick={handleCloudBackup}
                      disabled={syncing}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#0F172A] font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow disabled:opacity-60"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>Simpan ke DB</span>
                    </button>
                    <button
                      onClick={handleCloudRestore}
                      disabled={syncing}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-b from-[#FDE047] to-[#CA8A04] text-[#0F172A] font-display font-black text-xs flex items-center gap-1.5 cursor-pointer shadow disabled:opacity-60"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>Muat dari DB</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  Penyimpanan progres (Koin, XP, Garasi, &amp; Upgrade) ke Cloud hanya berlaku untuk akun yang masuk menggunakan <strong className="text-sky-300">Digitalside ID</strong>.
                </p>

                <DigitalsideConnectButton
                  onSuccess={() => {
                    const updated = useProgressionStore.getState();
                    setNameInput(updated.playerName);
                    setSyncStatus({
                      ok: true,
                      text: `Berhasil masuk dengan Digitalside ID sebagai "${updated.playerName}"!`,
                    });
                  }}
                />

              </div>
            )}

            {syncStatus && (
              <div
                className={`text-xs font-bold rounded-lg px-3 py-2 flex items-center gap-2 border ${
                  syncStatus.ok
                    ? 'text-emerald-300 bg-emerald-950/60 border-emerald-500/40'
                    : 'text-rose-300 bg-rose-950/60 border-rose-500/40'
                }`}
              >
                {syncStatus.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{syncStatus.text}</span>
              </div>
            )}
          </div>

          {/* Leaderboard Table */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-extrabold text-sm sm:text-base text-amber-300 uppercase tracking-wider">
                TOP 25 PEJUANG JALANAN JAKARTA
              </h3>
              <button
                onClick={() => {
                  audioSystem.playUiClick();
                  loadBoard();
                }}
                className="text-xs text-sky-300 hover:text-sky-200 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="rounded-xl border border-slate-700/80 overflow-hidden bg-[#0B101E]/90">
              <div className="grid grid-cols-12 gap-2 px-3 sm:px-4 py-2.5 bg-[#161F33] border-b border-slate-700 text-[10px] sm:text-xs font-display font-black text-slate-300 uppercase">
                <div className="col-span-1">#</div>
                <div className="col-span-4">Pemain</div>
                <div className="col-span-3">Kendaraan</div>
                <div className="col-span-2 text-right">Waktu</div>
                <div className="col-span-2 text-right">Skor</div>
              </div>

              {loading ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Memuat data peringkat dari server...
                </div>
              ) : entries.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Belum ada skor tercatat. Jadilah yang pertama!
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 max-h-[320px] overflow-y-auto">
                  {entries.map((row, idx) => {
                    const rank = idx + 1;
                    const vCfg = getVehicleById(row.vehicle_id as VehicleId);
                    const isTop3 = rank <= 3;
                    return (
                      <div
                        key={row.id || idx}
                        className={`grid grid-cols-12 gap-2 items-center px-3 sm:px-4 py-2.5 text-xs sm:text-sm ${
                          isTop3 ? 'bg-amber-500/10' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="col-span-1 font-display font-black">
                          {rank === 1 ? (
                            <span className="text-[#FACC15]">🥇 1</span>
                          ) : rank === 2 ? (
                            <span className="text-slate-300">🥈 2</span>
                          ) : rank === 3 ? (
                            <span className="text-amber-600">🥉 3</span>
                          ) : (
                            <span className="text-slate-400">{rank}</span>
                          )}
                        </div>

                        <div className="col-span-4 font-bold text-white truncate">
                          {row.player_name}
                          <span className="ml-1.5 text-[10px] text-sky-400 font-normal">
                            Lv.{row.level_reached}
                          </span>
                        </div>

                        <div className="col-span-3 text-xs text-slate-300 truncate">
                          {vCfg.name}
                        </div>

                        <div className="col-span-2 text-right font-mono-tabular text-xs text-slate-300 flex items-center justify-end gap-1">
                          <Clock className="w-3 h-3 text-slate-400 hidden sm:inline" />
                          <span>{formatTime(row.survival_seconds)}</span>
                        </div>

                        <div className="col-span-2 text-right font-display font-black text-[#FACC15] tabular-nums">
                          {Number(row.score).toLocaleString('id-ID')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
