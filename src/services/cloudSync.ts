import { useProgressionStore } from '../stores/progressionStore';
import { useGarageStore } from '../stores/garageStore';
import { useAuthStore } from '../stores/authStore';

export interface LeaderboardEntry {
  id: number;
  player_name: string;
  vehicle_id: string;
  score: number;
  survival_seconds: number;
  level_reached: number;
  bosses_defeated: number;
  created_at: string;
}

export async function fetchLeaderboard(): Promise<{
  source: 'postgres' | 'local';
  entries: LeaderboardEntry[];
}> {
  try {
    const res = await fetch('/api/leaderboard');
    if (!res.ok) throw new Error('Failed to fetch leaderboard');
    const data = await res.json();
    return {
      source: data.source === 'postgres' ? 'postgres' : 'local',
      entries: Array.isArray(data.entries) ? data.entries : [],
    };
  } catch {
    return { source: 'local', entries: [] };
  }
}

export async function submitScoreToDatabase(params: {
  playerName: string;
  vehicleId: string;
  score: number;
  survivalSeconds: number;
  levelReached: number;
  bossesDefeated: number;
}): Promise<{ ok: boolean; source?: string }> {
  try {
    const res = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return { ok: true, source: data.source };
  } catch {
    return { ok: false };
  }
}

export async function syncProfileToDatabase(): Promise<{
  ok: boolean;
  source?: string;
  message?: string;
}> {
  const auth = useAuthStore.getState();
  if (!auth.connected || !auth.user) {
    return {
      ok: false,
      message: 'Masuk dengan Digitalside ID untuk menyimpan progres ke Cloud.',
    };
  }

  const prog = useProgressionStore.getState();
  const garage = useGarageStore.getState();

  try {
    const payload = {
      playerName: prog.playerName,
      coins: prog.coins,
      tokens: prog.tokens,
      bestScore: prog.bestScore,
      bestSurvivalTimeSec: prog.bestSurvivalTimeSec,
      totalEnemiesDefeated: prog.totalEnemiesDefeated,
      totalBossesDefeated: prog.totalBossesDefeated,
      totalRuns: prog.totalRuns,
      equippedVehicle: garage.equippedVehicle,
      unlockedVehicles: garage.unlockedVehicles,
      workshopLevels: prog.workshopLevels,
    };

    const res = await fetch('/api/profile', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        message: data?.error || 'Gagal menyimpan progres ke server.',
      };
    }

    return {
      ok: true,
      source: data.source,
      message:
        data.source === 'postgres'
          ? 'Progres Digitalside ID berhasil disimpan ke PostgreSQL!'
          : 'Progres Digitalside ID berhasil disinkronkan ke server!',
    };
  } catch {
    return { ok: false, message: 'Server tidak terjangkau.' };
  }
}

export async function loadProfileFromDatabase(): Promise<{
  ok: boolean;
  message: string;
}> {
  const auth = useAuthStore.getState();
  if (!auth.connected || !auth.user) {
    return {
      ok: false,
      message: 'Masuk dengan Digitalside ID untuk memuat progres dari Cloud.',
    };
  }

  try {
    const res = await fetch('/api/profile/load', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        message:
          data?.error ||
          'Gagal memuat profil. Pastikan sudah pernah menyimpan progres.',
      };
    }

    const p = data.profile;
    if (!p) {
      return { ok: false, message: 'Data profil kosong.' };
    }

    useProgressionStore.getState().hydrateFromCloud({
      playerName: p.player_name || auth.user.fullName || 'Pembalap Jakarta',
      playerKey: p.player_key || auth.user.playerKey,
      coins: Number(p.coins) ?? 1450,
      tokens: Number(p.tokens) ?? 120,
      bestScore: Number(p.best_score) ?? 0,
      bestSurvivalTimeSec: Number(p.best_survival_sec) ?? 0,
      totalEnemiesDefeated: Number(p.total_enemies) ?? 0,
      totalBossesDefeated: Number(p.total_bosses) ?? 0,
      totalRuns: Number(p.total_runs) ?? 0,
      workshopLevels: p.workshop_levels || undefined,
    });

    if (Array.isArray(p.unlocked_vehicles)) {
      useGarageStore
        .getState()
        .hydrateGarageFromCloud(p.unlocked_vehicles, p.equipped_vehicle || 'motor-ojol');
    }

    return {
      ok: true,
      message: `Data "${p.player_name}" berhasil dimuat dari database!`,
    };
  } catch {
    return { ok: false, message: 'Gagal terhubung ke server database.' };
  }
}
