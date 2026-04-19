-- Songs indexed by the system
CREATE TABLE songs (
    id             SERIAL PRIMARY KEY,
    title          TEXT NOT NULL,
    artist         TEXT NOT NULL,
    album          TEXT,
    duration_sec   REAL NOT NULL,
    fp_count       INT  NOT NULL DEFAULT 0,
    source         TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Constellation-hash fingerprints. Billions of these potentially.
CREATE TABLE fingerprints (
    hash      BIGINT NOT NULL,
    song_id   INT    NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    offset_ms INT    NOT NULL
);

-- Core hot-path index: exact-equality batch lookups (WHERE hash = ANY($1)).
CREATE INDEX idx_fingerprints_hash ON fingerprints (hash);
CREATE INDEX idx_fingerprints_song_id ON fingerprints (song_id);

-- Query-latency observability
CREATE TABLE query_events (
    id              SERIAL PRIMARY KEY,
    matched_song_id INT REFERENCES songs(id) ON DELETE SET NULL,
    confidence      REAL,
    query_ms        INT NOT NULL,
    fp_count        INT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_query_events_created ON query_events (created_at DESC);
