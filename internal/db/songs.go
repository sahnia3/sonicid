package db

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Song struct {
	ID          int       `json:"id"`
	Title       string    `json:"title"`
	Artist      string    `json:"artist"`
	Album       *string   `json:"album,omitempty"`
	DurationSec float32   `json:"duration_sec"`
	FPCount     int       `json:"fp_count"`
	Source      *string   `json:"source,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type SongsRepo struct {
	pool *pgxpool.Pool
}

func NewSongsRepo(pool *pgxpool.Pool) *SongsRepo {
	return &SongsRepo{pool: pool}
}

func (r *SongsRepo) Create(ctx context.Context, title, artist string, album *string, duration float32, source *string) (int, error) {
	var id int
	err := r.pool.QueryRow(ctx, `
		INSERT INTO songs (title, artist, album, duration_sec, source)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id
	`, title, artist, album, duration, source).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("insert song: %w", err)
	}
	return id, nil
}

func (r *SongsRepo) SetFPCount(ctx context.Context, id, count int) error {
	_, err := r.pool.Exec(ctx, `UPDATE songs SET fp_count = $2 WHERE id = $1`, id, count)
	return err
}

func (r *SongsRepo) Get(ctx context.Context, id int) (*Song, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, title, artist, album, duration_sec, fp_count, source, created_at
		FROM songs WHERE id = $1
	`, id)
	s := &Song{}
	if err := row.Scan(&s.ID, &s.Title, &s.Artist, &s.Album, &s.DurationSec, &s.FPCount, &s.Source, &s.CreatedAt); err != nil {
		return nil, err
	}
	return s, nil
}

func (r *SongsRepo) List(ctx context.Context, limit int) ([]*Song, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, title, artist, album, duration_sec, fp_count, source, created_at
		FROM songs ORDER BY created_at DESC LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []*Song
	for rows.Next() {
		s := &Song{}
		if err := rows.Scan(&s.ID, &s.Title, &s.Artist, &s.Album, &s.DurationSec, &s.FPCount, &s.Source, &s.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

type Stats struct {
	SongCount    int     `json:"song_count"`
	FPCount      int64   `json:"fp_count"`
	AvgQueryMs24 float64 `json:"avg_query_ms_24h"`
}

func (r *SongsRepo) Stats(ctx context.Context) (*Stats, error) {
	s := &Stats{}
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM songs`).Scan(&s.SongCount); err != nil {
		return nil, err
	}
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM fingerprints`).Scan(&s.FPCount); err != nil {
		return nil, err
	}
	var avg *float64
	if err := r.pool.QueryRow(ctx, `
		SELECT AVG(query_ms)::float FROM query_events WHERE created_at > NOW() - INTERVAL '24 hours'
	`).Scan(&avg); err != nil {
		return nil, err
	}
	if avg != nil {
		s.AvgQueryMs24 = *avg
	}
	return s, nil
}
