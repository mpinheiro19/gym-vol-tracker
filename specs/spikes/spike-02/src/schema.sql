-- Version 1 of the local database (prototype). Differences from the current app database:
-- no sync columns, outbox or cached answers; the profile, the deload weeks and the catalog are
-- tables; a set points at its exercise by slug, which never changes (ADR-0017), so a backup does
-- not depend on ids that a server or an installation assigned.
CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  weight_kg REAL NOT NULL CHECK (weight_kg > 0),
  height_cm REAL,
  birth_date TEXT,
  timezone TEXT NOT NULL,
  trend_threshold_percent INTEGER NOT NULL DEFAULT 5
);

CREATE TABLE deload_weeks (week_start TEXT PRIMARY KEY);

CREATE TABLE muscle_groups (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL UNIQUE
);

CREATE TABLE exercises (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  load_type TEXT NOT NULL CHECK (load_type IN ('external', 'bodyweight')),
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE exercise_muscles (
  exercise_slug TEXT NOT NULL REFERENCES exercises (slug),
  muscle_slug TEXT NOT NULL REFERENCES muscle_groups (slug),
  role TEXT NOT NULL CHECK (role IN ('primary', 'secondary')),
  contribution REAL NOT NULL,
  PRIMARY KEY (exercise_slug, muscle_slug)
);

-- Dates are ISO 8601 in UTC with milliseconds, as in the app today: text order is time order.
CREATE TABLE sets (
  client_id TEXT PRIMARY KEY,
  exercise_slug TEXT NOT NULL REFERENCES exercises (slug),
  weight_kg REAL NOT NULL,
  reps INTEGER NOT NULL CHECK (reps >= 1),
  is_warmup INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  performed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX ix_sets_performed_at ON sets (performed_at);
CREATE INDEX ix_sets_exercise_performed ON sets (exercise_slug, performed_at);
