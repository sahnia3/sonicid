package config

import (
	"fmt"
	"os"
	"strconv"

	"github.com/joho/godotenv"
)

type Config struct {
	DatabaseURL           string
	APIPort               string
	CORSOrigin            string
	FingerprintServiceURL string
	MatchMinConfidence    float64
	LogLevel              string
}

func Load() (*Config, error) {
	_ = godotenv.Load()

	cfg := &Config{
		DatabaseURL:           envDefault("DATABASE_URL", "postgres://sonicid:sonicid@localhost:5432/sonicid?sslmode=disable"),
		APIPort:               envDefault("API_PORT", "8080"),
		CORSOrigin:            envDefault("CORS_ORIGIN", "http://localhost:3000"),
		FingerprintServiceURL: envDefault("FINGERPRINT_SERVICE_URL", "http://localhost:8001"),
		LogLevel:              envDefault("API_LOG_LEVEL", "info"),
	}

	confStr := envDefault("MATCH_MIN_CONFIDENCE", "0.04")
	v, err := strconv.ParseFloat(confStr, 64)
	if err != nil {
		return nil, fmt.Errorf("MATCH_MIN_CONFIDENCE must be a float: %w", err)
	}
	cfg.MatchMinConfidence = v

	return cfg, nil
}

func envDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
