import pg from 'pg';

const { Pool } = pg;

export interface LeaderboardRow {
  id: number;
  player_name: string;
  vehicle_id: string;
  score: number;
  survival_seconds: number;
  level_reached: number;
  bosses_defeated: number;
  created_at: string;
}

export interface WorkshopLevels {
  chassis: number;
  engine: number;
  weapons: number;
  exhaust: number;
  magnet: number;
}

export interface ProfileRecord {
  player_key: string;
  player_name: string;
  coins: number;
  tokens: number;
  best_score: number;
  best_survival_sec: number;
  total_enemies: number;
  total_bosses: number;
  total_runs: number;
  equipped_vehicle: string;
  unlocked_vehicles: string[];
  workshop_levels: WorkshopLevels;
  updated_at: string;
}


const VALID_VEHICLE_IDS = new Set([
  'motor-ojol',
  'bajaj',
  'city-car',
  'angkot',
  'pickup-truck',
  'police-car',
  'heavy-truck',
  'crazy-rich',
]);

// Reuse pool & fallback state across warm serverless invocations in Vercel
interface GlobalDbCache {
  __jrhPool?: pg.Pool | null;
  __jrhDbInitialized?: boolean;
  __jrhFallbackLeaderboards?: LeaderboardRow[];
  __jrhFallbackProfiles?: Map<string, StoredProfileRecord>;
}

const g = globalThis as unknown as GlobalDbCache;

if (!g.__jrhFallbackLeaderboards) {
  g.__jrhFallbackLeaderboards = [
    {
      id: 1,
      player_name: 'Sultan PIK 88',
      vehicle_id: 'crazy-rich',
      score: 28400,
      survival_seconds: 515,
      level_reached: 23,
      bosses_defeated: 6,
      created_at: new Date().toISOString(),
    },
    {
      id: 2,
      player_name: 'Bang Ojol Gacor',
      vehicle_id: 'motor-ojol',
      score: 19200,
      survival_seconds: 420,
      level_reached: 18,
      bosses_defeated: 4,
      created_at: new Date().toISOString(),
    },
    {
      id: 3,
      player_name: 'Sopir Angkot M-44',
      vehicle_id: 'angkot',
      score: 16500,
      survival_seconds: 365,
      level_reached: 16,
      bosses_defeated: 3,
      created_at: new Date().toISOString(),
    },
    {
      id: 4,
      player_name: 'Komandan Patwal',
      vehicle_id: 'police-car',
      score: 14800,
      survival_seconds: 310,
      level_reached: 14,
      bosses_defeated: 3,
      created_at: new Date().toISOString(),
    },
    {
      id: 5,
      player_name: 'Pak RT Krukut',
      vehicle_id: 'bajaj',
      score: 11900,
      survival_seconds: 275,
      level_reached: 12,
      bosses_defeated: 2,
      created_at: new Date().toISOString(),
    },
  ];
}

if (!g.__jrhFallbackProfiles) {
  g.__jrhFallbackProfiles = new Map<string, StoredProfileRecord>();
}

function getConnectionString(): string | null {
  const url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    '';
  return url.trim().length > 0 ? url.trim() : null;
}

function shouldUseSsl(connectionString: string): boolean {
  if (connectionString.includes('sslmode=disable')) return false;
  if (
    connectionString.includes('sslmode=require') ||
    connectionString.includes('sslmode=verify-full') ||
    connectionString.includes('sslmode=no-verify')
  ) {
    return true;
  }
  const isLocalHost =
    connectionString.includes('@db:') ||
    connectionString.includes('@localhost') ||
    connectionString.includes('@127.0.0.1');
  if (isLocalHost) return false;
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export function getPool(): pg.Pool | null {
  const connStr = getConnectionString();
  if (!connStr) return null;

  if (!g.__jrhPool) {
    const isServerless = process.env.VERCEL === '1';
    g.__jrhPool = new Pool({
      connectionString: connStr,
      max: isServerless ? 5 : 10,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 6_000,
      ssl: shouldUseSsl(connStr) ? { rejectUnauthorized: false } : undefined,
    });
    g.__jrhPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return g.__jrhPool;
}

export async function ensureSchema(db: pg.Pool): Promise<boolean> {
  if (g.__jrhDbInitialized) return true;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS leaderboards (
        id SERIAL PRIMARY KEY,
        player_name VARCHAR(64) NOT NULL DEFAULT 'Warga Jakarta',
        vehicle_id VARCHAR(32) NOT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        survival_seconds INTEGER NOT NULL DEFAULT 0,
        level_reached INTEGER NOT NULL DEFAULT 1,
        bosses_defeated INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_leaderboard_score ON leaderboards (score DESC);

      CREATE TABLE IF NOT EXISTS player_profiles (
        player_key VARCHAR(64) PRIMARY KEY,
        player_name VARCHAR(64) NOT NULL DEFAULT 'Warga Jakarta',
        pin_hash TEXT,
        session_token_hash TEXT,
        coins INTEGER NOT NULL DEFAULT 0,
        tokens INTEGER NOT NULL DEFAULT 0,
        best_score INTEGER NOT NULL DEFAULT 0,
        best_survival_sec INTEGER NOT NULL DEFAULT 0,
        total_enemies INTEGER NOT NULL DEFAULT 0,
        total_bosses INTEGER NOT NULL DEFAULT 0,
        total_runs INTEGER NOT NULL DEFAULT 0,
        equipped_vehicle VARCHAR(32) NOT NULL DEFAULT 'motor-ojol',
        unlocked_vehicles JSONB NOT NULL DEFAULT '["motor-ojol"]'::jsonb,
        workshop_levels JSONB NOT NULL DEFAULT '{"chassis":0,"engine":0,"weapons":0,"exhaust":0,"magnet":0}'::jsonb,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS pin_hash TEXT;
      ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS session_token_hash TEXT;
    `);

    const countRes = await db.query('SELECT COUNT(*)::int AS cnt FROM leaderboards');
    if (countRes.rows[0]?.cnt === 0) {
      await db.query(`
        INSERT INTO leaderboards (player_name, vehicle_id, score, survival_seconds, level_reached, bosses_defeated)
        VALUES
          ('Sultan PIK 88', 'crazy-rich', 28400, 515, 23, 6),
          ('Bang Ojol Gacor', 'motor-ojol', 19200, 420, 18, 4),
          ('Sopir Angkot M-44', 'angkot', 16500, 365, 16, 3),
          ('Komandan Patwal', 'police-car', 14800, 310, 14, 3),
          ('Pak RT Krukut', 'bajaj', 11900, 275, 12, 2);
      `);
    }

    g.__jrhDbInitialized = true;
    return true;
  } catch (err) {
    console.warn('PostgreSQL not reachable yet (fallback active):', (err as Error).message);
    return false;
  }
}

type StoredProfileRecord = ProfileRecord;

function toPublicProfile(row: StoredProfileRecord): ProfileRecord {
  return {
    player_key: row.player_key,
    player_name: row.player_name,
    coins: row.coins,
    tokens: row.tokens,
    best_score: row.best_score,
    best_survival_sec: row.best_survival_sec,
    total_enemies: row.total_enemies,
    total_bosses: row.total_bosses,
    total_runs: row.total_runs,
    equipped_vehicle: row.equipped_vehicle,
    unlocked_vehicles: row.unlocked_vehicles,
    workshop_levels: row.workshop_levels,
    updated_at: row.updated_at,
  };
}

// --- Input Sanitizers ---

export function sanitizePlayerKey(input: unknown): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
}

function sanitizePlayerName(input: unknown): string {
  const clean = String(input || 'Warga Jakarta')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 32);
  return clean.length > 0 ? clean : 'Warga Jakarta';
}

function sanitizeVehicleId(input: unknown): string {
  const candidate = String(input || 'motor-ojol').trim().toLowerCase().slice(0, 32);
  return VALID_VEHICLE_IDS.has(candidate) ? candidate : 'motor-ojol';
}

function sanitizeWorkshopLevels(input: unknown): WorkshopLevels {
  const src = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const clampLvl = (v: unknown) => Math.max(0, Math.min(20, Math.floor(Number(v) || 0)));
  return {
    chassis: clampLvl(src.chassis),
    engine: clampLvl(src.engine),
    weapons: clampLvl(src.weapons),
    exhaust: clampLvl(src.exhaust),
    magnet: clampLvl(src.magnet),
  };
}

function sanitizeUnlockedVehicles(input: unknown): string[] {
  if (!Array.isArray(input)) return ['motor-ojol'];
  const valid = input
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v) => VALID_VEHICLE_IDS.has(v));
  const unique = Array.from(new Set(['motor-ojol', ...valid]));
  return unique.slice(0, 16);
}

// --- Public API Data Operations ---

export async function getHealthStatus() {
  const db = getPool();
  const pgConnected = db ? await ensureSchema(db) : false;
  return {
    status: 'ok',
    postgres: pgConnected ? 'connected' : 'local_fallback',
    timestamp: new Date().toISOString(),
  };
}

export async function getLeaderboardEntries(): Promise<{
  source: 'postgres' | 'local';
  entries: LeaderboardRow[];
}> {
  const db = getPool();
  if (db && (await ensureSchema(db))) {
    try {
      const result = await db.query(
        `SELECT id, player_name, vehicle_id, score, survival_seconds, level_reached, bosses_defeated, created_at
         FROM leaderboards
         ORDER BY score DESC, survival_seconds DESC
         LIMIT 25`
      );
      return { source: 'postgres', entries: result.rows };
    } catch (err) {
      console.error('Error querying leaderboard:', err);
    }
  }
  const sorted = [...(g.__jrhFallbackLeaderboards || [])]
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);
  return { source: 'local', entries: sorted };
}

export async function submitLeaderboardEntry(body: Record<string, unknown>): Promise<{
  source: 'postgres' | 'local';
  entry: LeaderboardRow;
}> {
  const playerName = sanitizePlayerName(body?.playerName);
  const vehicleId = sanitizeVehicleId(body?.vehicleId);
  const score = Math.max(0, Math.min(10_000_000, Math.floor(Number(body?.score) || 0)));
  const survivalSeconds = Math.max(0, Math.min(86_400, Math.floor(Number(body?.survivalSeconds) || 0)));
  const levelReached = Math.max(1, Math.min(999, Math.floor(Number(body?.levelReached) || 1)));
  const bossesDefeated = Math.max(0, Math.min(999, Math.floor(Number(body?.bossesDefeated) || 0)));

  const db = getPool();
  if (db && (await ensureSchema(db))) {
    try {
      const result = await db.query(
        `INSERT INTO leaderboards (player_name, vehicle_id, score, survival_seconds, level_reached, bosses_defeated)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, player_name, vehicle_id, score, survival_seconds, level_reached, bosses_defeated, created_at`,
        [playerName, vehicleId, score, survivalSeconds, levelReached, bossesDefeated]
      );
      return { source: 'postgres', entry: result.rows[0] };
    } catch (err) {
      console.error('Error inserting leaderboard entry:', err);
    }
  }

  const list = g.__jrhFallbackLeaderboards!;
  const entry: LeaderboardRow = {
    id: list.length + 1,
    player_name: playerName,
    vehicle_id: vehicleId,
    score,
    survival_seconds: survivalSeconds,
    level_reached: levelReached,
    bosses_defeated: bossesDefeated,
    created_at: new Date().toISOString(),
  };
  list.push(entry);
  return { source: 'local', entry };
}

export async function loadProfileWithAuth(
  oauthPlayerKey: string
): Promise<{
  status: 200 | 401 | 404;
  source?: 'postgres' | 'local';
  profile?: ProfileRecord;
  error?: string;
}> {
  const rawKey = sanitizePlayerKey(oauthPlayerKey);

  if (!rawKey) {
    return { status: 401, error: 'Masuk dengan Digitalside ID untuk memuat progres.' };
  }

  const db = getPool();
  if (db && (await ensureSchema(db))) {
    try {
      const result = await db.query(
        `SELECT * FROM player_profiles WHERE player_key = $1 LIMIT 1`,
        [rawKey]
      );
      if (result.rows.length === 0) {
        return {
          status: 404,
          error: 'Progres belum tersimpan di akun ini. Klik "Simpan Progres" terlebih dahulu!',
        };
      }
      const row = result.rows[0] as StoredProfileRecord;

      return {
        status: 200,
        source: 'postgres',
        profile: toPublicProfile(row),
      };
    } catch (err) {
      console.error('Error loading profile:', err);
    }
  }

  const found = g.__jrhFallbackProfiles?.get(rawKey);
  if (!found) {
    return { status: 404, error: 'Progres belum tersimpan di akun ini.' };
  }

  return {
    status: 200,
    source: 'local',
    profile: toPublicProfile(found),
  };
}

export async function upsertProfile(
  body: Record<string, unknown>,
  oauthPlayerKey: string
): Promise<{
  status: 200 | 401;
  source?: 'postgres' | 'local';
  profile?: ProfileRecord;
  error?: string;
}> {
  const playerName = sanitizePlayerName(body?.playerName);
  const rawKey = sanitizePlayerKey(oauthPlayerKey);

  if (!rawKey) {
    return { status: 401, error: 'Masuk dengan Digitalside ID untuk menyimpan progres.' };
  }

  const clampBig = (v: unknown) => Math.max(0, Math.min(100_000_000, Math.floor(Number(v) || 0)));
  const coins = clampBig(body?.coins);
  const tokens = clampBig(body?.tokens);
  const bestScore = clampBig(body?.bestScore);
  const bestSurvivalSec = Math.max(0, Math.min(86_400, Math.floor(Number(body?.bestSurvivalTimeSec) || 0)));
  const totalEnemies = clampBig(body?.totalEnemiesDefeated);
  const totalBosses = clampBig(body?.totalBossesDefeated);
  const totalRuns = clampBig(body?.totalRuns);
  const equippedVehicle = sanitizeVehicleId(body?.equippedVehicle);
  const unlockedVehicles = sanitizeUnlockedVehicles(body?.unlockedVehicles);
  const workshopLevels = sanitizeWorkshopLevels(body?.workshopLevels);

  const db = getPool();
  if (db && (await ensureSchema(db))) {
    try {
      const result = await db.query(
        `INSERT INTO player_profiles (
          player_key, player_name, coins, tokens, best_score, best_survival_sec,
          total_enemies, total_bosses, total_runs, equipped_vehicle, unlocked_vehicles, workshop_levels, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, CURRENT_TIMESTAMP)
        ON CONFLICT (player_key) DO UPDATE SET
          player_name = EXCLUDED.player_name,
          coins = EXCLUDED.coins,
          tokens = EXCLUDED.tokens,
          best_score = GREATEST(player_profiles.best_score, EXCLUDED.best_score),
          best_survival_sec = GREATEST(player_profiles.best_survival_sec, EXCLUDED.best_survival_sec),
          total_enemies = GREATEST(player_profiles.total_enemies, EXCLUDED.total_enemies),
          total_bosses = GREATEST(player_profiles.total_bosses, EXCLUDED.total_bosses),
          total_runs = GREATEST(player_profiles.total_runs, EXCLUDED.total_runs),
          equipped_vehicle = EXCLUDED.equipped_vehicle,
          unlocked_vehicles = EXCLUDED.unlocked_vehicles,
          workshop_levels = EXCLUDED.workshop_levels,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *`,
        [
          rawKey,
          playerName,
          coins,
          tokens,
          bestScore,
          bestSurvivalSec,
          totalEnemies,
          totalBosses,
          totalRuns,
          equippedVehicle,
          JSON.stringify(unlockedVehicles),
          JSON.stringify(workshopLevels),
        ]
      );

      return {
        status: 200,
        source: 'postgres',
        profile: toPublicProfile(result.rows[0] as StoredProfileRecord),
      };
    } catch (err) {
      console.error('Error upserting profile:', err);
    }
  }

  const existingLocal = g.__jrhFallbackProfiles!.get(rawKey);
  const storedObj: StoredProfileRecord = {
    player_key: rawKey,
    player_name: playerName,
    coins,
    tokens,
    best_score: Math.max(existingLocal?.best_score ?? 0, bestScore),
    best_survival_sec: Math.max(existingLocal?.best_survival_sec ?? 0, bestSurvivalSec),
    total_enemies: Math.max(existingLocal?.total_enemies ?? 0, totalEnemies),
    total_bosses: Math.max(existingLocal?.total_bosses ?? 0, totalBosses),
    total_runs: Math.max(existingLocal?.total_runs ?? 0, totalRuns),
    equipped_vehicle: equippedVehicle,
    unlocked_vehicles: unlockedVehicles,
    workshop_levels: workshopLevels,
    updated_at: new Date().toISOString(),
  };
  g.__jrhFallbackProfiles!.set(rawKey, storedObj);

  return {
    status: 200,
    source: 'local',
    profile: toPublicProfile(storedObj),
  };
}
