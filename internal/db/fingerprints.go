package db

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type FingerprintHit struct {
	Hash     int64
	SongID   int
	OffsetMs int
}

type FingerprintsRepo struct {
	pool *pgxpool.Pool
}

func NewFingerprintsRepo(pool *pgxpool.Pool) *FingerprintsRepo {
	return &FingerprintsRepo{pool: pool}
}

// BulkInsert writes fingerprints for a song in one COPY operation. Critical for
// keeping ingest time low: 1500 fingerprints per track x 500 tracks would be
// painful as individual INSERTs.
func (r *FingerprintsRepo) BulkInsert(ctx context.Context, songID int, fps [][2]int64) (int, error) {
	if len(fps) == 0 {
		return 0, nil
	}
	rows := make([][]any, len(fps))
	for i, fp := range fps {
		// fp = [hash, offset_ms]
		rows[i] = []any{fp[0], songID, int32(fp[1])}
	}
	n, err := r.pool.CopyFrom(
		ctx,
		pgx.Identifier{"fingerprints"},
		[]string{"hash", "song_id", "offset_ms"},
		pgx.CopyFromRows(rows),
	)
	if err != nil {
		return 0, fmt.Errorf("copy fingerprints: %w", err)
	}
	return int(n), nil
}

// LookupHashes returns every fingerprint row whose hash is in `hashes`.
// Uses hash = ANY($1) to batch; pgx binds int64[] natively.
func (r *FingerprintsRepo) LookupHashes(ctx context.Context, hashes []int64) ([]FingerprintHit, error) {
	if len(hashes) == 0 {
		return nil, nil
	}

	rows, err := r.pool.Query(ctx, `
		SELECT hash, song_id, offset_ms
		FROM fingerprints
		WHERE hash = ANY($1)
	`, hashes)
	if err != nil {
		return nil, fmt.Errorf("lookup: %w", err)
	}
	defer rows.Close()

	var out []FingerprintHit
	for rows.Next() {
		var h FingerprintHit
		if err := rows.Scan(&h.Hash, &h.SongID, &h.OffsetMs); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

func (r *FingerprintsRepo) RecordQuery(ctx context.Context, matchedSongID *int, confidence *float64, queryMs, fpCount int) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO query_events (matched_song_id, confidence, query_ms, fp_count)
		VALUES ($1, $2, $3, $4)
	`, matchedSongID, confidence, queryMs, fpCount)
	return err
}
