-- Initial PostgreSQL 17 Schema for Jakarta Rush Hour

-- 1. Leaderboard / High Scores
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
CREATE INDEX IF NOT EXISTS idx_leaderboard_survival ON leaderboards (survival_seconds DESC);

-- 2. Player Profiles / Cloud Save (PIN-protected)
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
    workshop_levels JSONB NOT NULL DEFAULT '{"chassis": 0, "engine": 0, "weapons": 0, "exhaust": 0, "magnet": 0}'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Digitalside ID OAuth States & Sessions
CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    nonce_hash TEXT NOT NULL,
    expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_sessions (
    session_id_hash TEXT PRIMARY KEY,
    digitalside_user_id VARCHAR(128) NOT NULL,
    email VARCHAR(255),
    full_name VARCHAR(128),
    avatar TEXT,
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    token_expires_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Seed initial top records
INSERT INTO leaderboards (player_name, vehicle_id, score, survival_seconds, level_reached, bosses_defeated)
VALUES 
    ('Sultan PIK 88', 'crazy-rich', 28400, 515, 23, 6),
    ('Bang Ojol Gacor', 'motor-ojol', 19200, 420, 18, 4),
    ('Sopir Angkot M-44', 'angkot', 16500, 365, 16, 3),
    ('Komandan Patwal', 'police-car', 14800, 310, 14, 3),
    ('Pak RT Krukut', 'bajaj', 11900, 275, 12, 2)
ON CONFLICT DO NOTHING;
