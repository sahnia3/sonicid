// Package matcher implements histogram voting over fingerprint hits.
//
// Given a list of (db_offset, query_offset, song_id) tuples, the matcher
// computes delta = db_offset - query_offset for each, then counts per-song
// the modal delta. The song with the highest count wins, and the modal delta
// tells us where in the song the query starts.
//
// This is the "coherent match" step from Wang 2003 -- it rejects random hash
// collisions because they would not line up in time; only a real match has
// hashes that all share the same time offset.
package matcher

import "github.com/sahnia3/sonicid/internal/db"

type Result struct {
	SongID          int
	Score           int
	OffsetInSongMs  int
	Confidence      float64
	QueryFPCount    int
	MatchingFPCount int
}

// Candidate is a per-song summary returned even when below the confidence
// threshold. Useful for diagnostics ("did the matcher see my song at all?").
type Candidate struct {
	SongID     int
	Score      int
	Confidence float64
}

type Query struct {
	Hash       int64
	OffsetMs   int
}

// Match runs histogram voting. queryFPCount is the total number of hashes in
// the query (used for the confidence ratio). minConfidence is the threshold
// below which no match is returned.
//
// Complexity: O(hits + unique_buckets). hits tends to be O(k) where k is the
// number of (query_hash) matches; typically small for good queries.
func Match(hits []db.FingerprintHit, queries []Query, queryFPCount int, minConfidence float64) *Result {
	r, _ := MatchWithCandidates(hits, queries, queryFPCount, minConfidence, 0)
	return r
}

// MatchWithCandidates returns the winning match plus the top-N scoring
// candidates regardless of confidence. Set topN=0 to skip candidates.
func MatchWithCandidates(
	hits []db.FingerprintHit,
	queries []Query,
	queryFPCount int,
	minConfidence float64,
	topN int,
) (*Result, []Candidate) {
	if len(hits) == 0 || queryFPCount == 0 {
		return nil, nil
	}

	// Index query offsets by hash -> list of offsets for that hash.
	// Multiple offsets per hash are possible in the query itself.
	queryIdx := make(map[int64][]int, len(queries))
	for _, q := range queries {
		queryIdx[q.Hash] = append(queryIdx[q.Hash], q.OffsetMs)
	}

	// bucket key = (songID, delta_ms). Use 20ms quantization to absorb small
	// jitter between ingest-time offsets and query-time offsets introduced by
	// STFT frame alignment.
	const deltaQuantumMs = 20
	type bucket struct {
		songID  int
		deltaMs int
	}
	counts := make(map[bucket]int)

	for _, h := range hits {
		qOffsets, ok := queryIdx[h.Hash]
		if !ok {
			continue
		}
		for _, qo := range qOffsets {
			delta := h.OffsetMs - qo
			delta = (delta / deltaQuantumMs) * deltaQuantumMs // quantize
			counts[bucket{h.SongID, delta}]++
		}
	}

	if len(counts) == 0 {
		return nil, nil
	}

	// Per-song best score (across all delta buckets for that song).
	bestPerSong := make(map[int]int)
	bestBucketPerSong := make(map[int]bucket)
	songTotals := make(map[int]int)
	for b, c := range counts {
		songTotals[b.songID] += c
		if c > bestPerSong[b.songID] {
			bestPerSong[b.songID] = c
			bestBucketPerSong[b.songID] = b
		}
	}

	// Find overall best
	var (
		bestSong   int
		bestScore  int
		bestBucket bucket
	)
	for sid, score := range bestPerSong {
		if score > bestScore {
			bestScore = score
			bestSong = sid
			bestBucket = bestBucketPerSong[sid]
		}
	}

	candidates := topCandidates(bestPerSong, queryFPCount, topN)

	conf := float64(bestScore) / float64(queryFPCount)
	if conf < minConfidence {
		return nil, candidates
	}

	offset := bestBucket.deltaMs
	if offset < 0 {
		offset = 0
	}

	return &Result{
		SongID:          bestSong,
		Score:           bestScore,
		OffsetInSongMs:  offset,
		Confidence:      conf,
		QueryFPCount:    queryFPCount,
		MatchingFPCount: songTotals[bestSong],
	}, candidates
}

func topCandidates(bestPerSong map[int]int, queryFPCount, topN int) []Candidate {
	if topN <= 0 || len(bestPerSong) == 0 {
		return nil
	}
	cs := make([]Candidate, 0, len(bestPerSong))
	for sid, score := range bestPerSong {
		cs = append(cs, Candidate{
			SongID:     sid,
			Score:      score,
			Confidence: float64(score) / float64(queryFPCount),
		})
	}
	// Simple selection sort for top N (N is small, typically 3-5)
	if len(cs) <= topN {
		// Sort all descending by score
		sortCandidatesDesc(cs)
		return cs
	}
	sortCandidatesDesc(cs)
	return cs[:topN]
}

func sortCandidatesDesc(cs []Candidate) {
	for i := 1; i < len(cs); i++ {
		for j := i; j > 0 && cs[j].Score > cs[j-1].Score; j-- {
			cs[j], cs[j-1] = cs[j-1], cs[j]
		}
	}
}
