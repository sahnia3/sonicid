package matcher

import (
	"testing"

	"github.com/sahnia3/sonicid/internal/db"
)

func TestMatch_EmptyInputs(t *testing.T) {
	if got := Match(nil, nil, 0, 0.01); got != nil {
		t.Fatalf("expected nil match on empty, got %+v", got)
	}
	if got := Match(nil, []Query{{Hash: 1, OffsetMs: 0}}, 1, 0.01); got != nil {
		t.Fatalf("expected nil match on no hits, got %+v", got)
	}
}

func TestMatch_PerfectAlignment(t *testing.T) {
	// Query: hashes 1,2,3 at offsets 0, 100, 200.
	// DB:    same hashes in song 42 at offsets 1000, 1100, 1200.
	// Delta  = 1000 for every pair -> confidence = 3/3 = 1.0.
	queries := []Query{
		{Hash: 1, OffsetMs: 0},
		{Hash: 2, OffsetMs: 100},
		{Hash: 3, OffsetMs: 200},
	}
	hits := []db.FingerprintHit{
		{Hash: 1, SongID: 42, OffsetMs: 1000},
		{Hash: 2, SongID: 42, OffsetMs: 1100},
		{Hash: 3, SongID: 42, OffsetMs: 1200},
	}
	m := Match(hits, queries, 3, 0.01)
	if m == nil {
		t.Fatal("expected match")
	}
	if m.SongID != 42 {
		t.Errorf("song: want 42, got %d", m.SongID)
	}
	if m.Score != 3 {
		t.Errorf("score: want 3, got %d", m.Score)
	}
	if m.OffsetInSongMs < 980 || m.OffsetInSongMs > 1020 {
		t.Errorf("offset_in_song quantized: want ~1000, got %d", m.OffsetInSongMs)
	}
	if m.Confidence < 0.99 {
		t.Errorf("confidence: want 1.0, got %f", m.Confidence)
	}
}

func TestMatch_RejectsNoise_BestSongWins(t *testing.T) {
	// Song 100 has 4 coherent hits at delta=500ms.
	// Song 200 has 2 hits at scattered deltas -> shouldn't win.
	queries := []Query{
		{Hash: 1, OffsetMs: 0},
		{Hash: 2, OffsetMs: 100},
		{Hash: 3, OffsetMs: 200},
		{Hash: 4, OffsetMs: 300},
	}
	hits := []db.FingerprintHit{
		{Hash: 1, SongID: 100, OffsetMs: 500},
		{Hash: 2, SongID: 100, OffsetMs: 600},
		{Hash: 3, SongID: 100, OffsetMs: 700},
		{Hash: 4, SongID: 100, OffsetMs: 800},
		// Noise: song 200 collides on 2 hashes but at random deltas.
		{Hash: 1, SongID: 200, OffsetMs: 20},
		{Hash: 2, SongID: 200, OffsetMs: 1900},
	}
	m := Match(hits, queries, 4, 0.01)
	if m == nil {
		t.Fatal("expected match")
	}
	if m.SongID != 100 {
		t.Errorf("want song 100, got %d", m.SongID)
	}
	if m.Score != 4 {
		t.Errorf("want score 4, got %d", m.Score)
	}
}

func TestMatch_BelowConfidenceReturnsNil(t *testing.T) {
	// 1 matching hit out of 100 query hashes -> confidence 0.01, threshold 0.05.
	queries := []Query{{Hash: 1, OffsetMs: 0}}
	hits := []db.FingerprintHit{{Hash: 1, SongID: 7, OffsetMs: 0}}
	if m := Match(hits, queries, 100, 0.05); m != nil {
		t.Fatalf("expected nil below threshold, got %+v", m)
	}
}

func TestMatch_DeltaQuantizationAbsorbsSmallJitter(t *testing.T) {
	// Two hits whose deltas differ by 5ms should still land in the same bucket.
	queries := []Query{
		{Hash: 1, OffsetMs: 0},
		{Hash: 2, OffsetMs: 100},
	}
	hits := []db.FingerprintHit{
		{Hash: 1, SongID: 1, OffsetMs: 500}, // delta=500
		{Hash: 2, SongID: 1, OffsetMs: 605}, // delta=505 -> quantized to 500
	}
	m := Match(hits, queries, 2, 0.01)
	if m == nil {
		t.Fatal("expected match")
	}
	if m.Score != 2 {
		t.Errorf("want score 2, got %d", m.Score)
	}
}
