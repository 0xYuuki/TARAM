CREATE TABLE IF NOT EXISTS corpus_sources (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    license TEXT NOT NULL,
    license_url TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'noncommercial', 'research'))
);

CREATE TABLE IF NOT EXISTS corpus_candidates (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES corpus_sources(id),
    source_revision TEXT NOT NULL,
    locator TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('vocabulary', 'knowledge', 'audio')),
    language TEXT NOT NULL CHECK (language = 'bcl'),
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    track TEXT CHECK (track IN ('shared', 'canaman', 'naga', 'partido'))
);

CREATE TABLE IF NOT EXISTS corpus_vocabulary_preview (
    source_id TEXT PRIMARY KEY REFERENCES corpus_sources(id),
    source_revision TEXT NOT NULL,
    enabled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corpus_reviews (
    id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL REFERENCES corpus_candidates(id),
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
    reviewer TEXT NOT NULL,
    reviewed_at TEXT NOT NULL,
    note TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vocabulary (
    id TEXT PRIMARY KEY,
    language TEXT NOT NULL CHECK (language = 'bcl'),
    track TEXT NOT NULL CHECK (track IN ('shared', 'canaman', 'naga', 'partido')),
    expression TEXT NOT NULL,
    search_text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS translations (
    id TEXT PRIMARY KEY,
    vocabulary_id TEXT NOT NULL REFERENCES vocabulary(id),
    language TEXT NOT NULL CHECK (language IN ('en', 'tl')),
    meaning TEXT NOT NULL,
    search_text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS translation_provenance (
    translation_id TEXT NOT NULL REFERENCES translations(id),
    candidate_id TEXT NOT NULL REFERENCES corpus_candidates(id),
    PRIMARY KEY (translation_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS tutor_knowledge (
    candidate_id TEXT PRIMARY KEY REFERENCES corpus_candidates(id),
    question TEXT NOT NULL,
    context TEXT NOT NULL,
    answer TEXT NOT NULL,
    search_text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_recordings (
    candidate_id TEXT PRIMARY KEY REFERENCES corpus_candidates(id),
    reference_text TEXT NOT NULL,
    duration_seconds REAL NOT NULL CHECK (duration_seconds > 0),
    speech_type TEXT NOT NULL CHECK (speech_type IN ('read', 'isolated', 'digits', 'unspecified')),
    reference_kind TEXT NOT NULL CHECK (reference_kind = 'read_prompt')
);

CREATE TABLE IF NOT EXISTS corpus_lessons (
    id TEXT PRIMARY KEY,
    track TEXT NOT NULL CHECK (track IN ('shared', 'canaman', 'naga', 'partido')),
    title TEXT NOT NULL,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS guided_lessons (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corpus_lesson_items (
    lesson_id TEXT NOT NULL REFERENCES corpus_lessons(id),
    position INTEGER NOT NULL,
    translation_id TEXT NOT NULL REFERENCES translations(id),
    PRIMARY KEY (lesson_id, position),
    UNIQUE (lesson_id, translation_id)
);

CREATE INDEX IF NOT EXISTS ix_corpus_candidate_review ON corpus_candidates (kind, status, id);
CREATE INDEX IF NOT EXISTS ix_vocabulary_track ON vocabulary (track, search_text);
CREATE INDEX IF NOT EXISTS ix_translation_vocabulary ON translations (vocabulary_id);
CREATE INDEX IF NOT EXISTS ix_translation_provenance_candidate ON translation_provenance (candidate_id);
