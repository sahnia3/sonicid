export type Song = {
  id: number;
  title: string;
  artist: string;
  album?: string | null;
  duration_sec: number;
  fp_count: number;
  source?: string | null;
  created_at: string;
};

export type Match = {
  song_id: number;
  title: string;
  artist: string;
  album?: string | null;
  confidence: number;
  score: number;
  offset_in_song_ms: number;
};

export type Candidate = {
  song_id: number;
  title: string;
  artist: string;
  score: number;
  confidence: number;
};

export type IdentifyResponse = {
  match: Match | null;
  candidates?: Candidate[];
  query_ms: number;
  fp_count: number;
};

export type Stats = {
  song_count: number;
  fp_count: number;
  avg_query_ms_24h: number;
};
