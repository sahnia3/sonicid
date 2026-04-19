// Package ingestor wires a song-ingest flow: call the Python fingerprint
// service to extract hashes, insert a row into songs, bulk-insert the
// fingerprints, and update fp_count.
package ingestor

import (
	"context"
	"fmt"

	"github.com/sahnia3/sonicid/internal/db"
	"github.com/sahnia3/sonicid/internal/fingerprint"
)

type Ingestor struct {
	songs *db.SongsRepo
	fps   *db.FingerprintsRepo
	fp    *fingerprint.Client
}

func New(songs *db.SongsRepo, fps *db.FingerprintsRepo, fp *fingerprint.Client) *Ingestor {
	return &Ingestor{songs: songs, fps: fps, fp: fp}
}

type IngestInput struct {
	Title       string
	Artist      string
	Album       *string
	Source      *string
	Audio       []byte
	Filename    string
	ContentType string
}

type IngestResult struct {
	SongID      int
	FPCount     int
	DurationSec float32
}

func (i *Ingestor) Ingest(ctx context.Context, in IngestInput) (*IngestResult, error) {
	fpResp, err := i.fp.Fingerprint(ctx, in.Audio, in.Filename, in.ContentType)
	if err != nil {
		return nil, fmt.Errorf("fingerprint: %w", err)
	}
	if fpResp.FPCount == 0 {
		return nil, fmt.Errorf("no fingerprints extracted (audio too short or silent?)")
	}

	durationSec := float32(fpResp.DurationMs) / 1000

	songID, err := i.songs.Create(ctx, in.Title, in.Artist, in.Album, durationSec, in.Source)
	if err != nil {
		return nil, fmt.Errorf("create song: %w", err)
	}

	n, err := i.fps.BulkInsert(ctx, songID, fpResp.Fingerprints)
	if err != nil {
		return nil, fmt.Errorf("bulk insert: %w", err)
	}

	if err := i.songs.SetFPCount(ctx, songID, n); err != nil {
		return nil, fmt.Errorf("set fp_count: %w", err)
	}

	return &IngestResult{
		SongID:      songID,
		FPCount:     n,
		DurationSec: durationSec,
	}, nil
}
