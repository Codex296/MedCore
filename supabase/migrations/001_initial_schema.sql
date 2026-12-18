-- MedCore: Textbook-First Intelligent Learning System
-- Complete Supabase PostgreSQL + pgvector Schema with Row Level Security

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  mbbs_year TEXT DEFAULT '2nd Year MBBS',
  exam_date DATE,
  daily_study_minutes INTEGER DEFAULT 60,
  preferred_book_id UUID,
  streak_days INTEGER DEFAULT 0,
  last_study_date DATE,
  xp INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. UPLOADED DOCUMENTS
CREATE TABLE IF NOT EXISTS uploaded_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT,
  edition TEXT,
  subject TEXT NOT NULL DEFAULT 'Pharmacology',
  tags TEXT[] DEFAULT '{}',
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  storage_path TEXT,
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'indexed', 'failed')),
  page_count INTEGER DEFAULT 0,
  chapter_count INTEGER DEFAULT 0,
  chunk_count INTEGER DEFAULT 0,
  processing_report JSONB DEFAULT '{}'::jsonb,
  cover_color TEXT DEFAULT '#0f766e',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. DOCUMENT PAGES (Preserves page-level metadata)
CREATE TABLE IF NOT EXISTS document_pages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  raw_text TEXT NOT NULL,
  extraction_method TEXT NOT NULL DEFAULT 'pdf_text' CHECK (extraction_method IN ('pdf_text', 'ocr', 'docx', 'txt')),
  ocr_confidence NUMERIC,
  has_tables BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(document_id, page_number)
);

-- 4. TEXTBOOK CHAPTERS
CREATE TABLE IF NOT EXISTS textbook_chapters (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL,
  chapter_title TEXT NOT NULL,
  page_start INTEGER NOT NULL DEFAULT 1,
  page_end INTEGER NOT NULL DEFAULT 1,
  summary TEXT,
  key_drugs TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. DOCUMENT CHUNKS (Semantic chunks with chapter/section/page metadata)
CREATE TABLE IF NOT EXISTS document_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
  book_title TEXT NOT NULL,
  chapter TEXT NOT NULL DEFAULT 'General',
  section TEXT NOT NULL DEFAULT 'Overview',
  page_start INTEGER NOT NULL DEFAULT 1,
  page_end INTEGER NOT NULL DEFAULT 1,
  content TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'Pharmacology',
  extracted_entities JSONB DEFAULT '{}'::jsonb,
  fts TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(chapter, '') || ' ' || coalesce(section, '') || ' ' || content)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_fts ON document_chunks USING GIN (fts);
CREATE INDEX IF NOT EXISTS idx_document_chunks_doc ON document_chunks (document_id);

-- 6. EMBEDDINGS (pgvector 1536-dim or 384-dim; using 384 for compatibility with local + OpenAI/Gemini projection)
CREATE TABLE IF NOT EXISTS embeddings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_id UUID NOT NULL REFERENCES document_chunks(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
  embedding VECTOR(384) NOT NULL,
  model TEXT NOT NULL DEFAULT 'medcore-hybrid-384',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_embeddings_vector ON embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- 7. GENERATED CASES (Textbook-grounded patient cases)
CREATE TABLE IF NOT EXISTS generated_cases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  case_code TEXT NOT NULL,
  topic TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  patient JSONB NOT NULL,
  expected_answer JSONB NOT NULL,
  acceptable_alternatives TEXT[] DEFAULT '{}',
  verification_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (verification_status IN ('pending_review', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. CASE SOURCE EVIDENCE
CREATE TABLE IF NOT EXISTS case_source_evidence (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES generated_cases(id) ON DELETE CASCADE,
  document_id UUID REFERENCES uploaded_documents(id) ON DELETE SET NULL,
  book_title TEXT NOT NULL,
  edition TEXT,
  chapter TEXT NOT NULL,
  page INTEGER NOT NULL DEFAULT 1,
  supporting_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. FLASHCARD DECKS
CREATE TABLE IF NOT EXISTS flashcard_decks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID REFERENCES uploaded_documents(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  topic TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. FLASHCARDS
CREATE TABLE IF NOT EXISTS flashcards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  deck_id UUID NOT NULL REFERENCES flashcard_decks(id) ON DELETE CASCADE,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  source_citation JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. MCQ QUESTIONS
CREATE TABLE IF NOT EXISTS mcq_questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id UUID REFERENCES uploaded_documents(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  chapter TEXT,
  question_type TEXT NOT NULL DEFAULT 'single_best' CHECK (question_type IN ('single_best', 'multiple_choice', 'clinical_scenario', 'assertion_reason', 'match_following')),
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  question TEXT NOT NULL,
  options JSONB NOT NULL,
  correct_answer TEXT NOT NULL,
  explanation TEXT NOT NULL,
  incorrect_explanations JSONB DEFAULT '{}'::jsonb,
  source_citation JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. STUDY SESSIONS
CREATE TABLE IF NOT EXISTS study_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('tutor', 'chapter_revision', 'flashcards', 'mcq', 'active_recall', 'clinic_3d')),
  topic TEXT NOT NULL,
  duration_seconds INTEGER DEFAULT 0,
  score NUMERIC,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. CONSULTATION HISTORY
CREATE TABLE IF NOT EXISTS consultation_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  case_id UUID REFERENCES generated_cases(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  submitted_answers JSONB NOT NULL,
  evaluation JSONB NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'standard' CHECK (mode IN ('standard', 'emergency', 'night_shift', 'daily_challenge')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. TOPIC PERFORMANCE
CREATE TABLE IF NOT EXISTS topic_performance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  accuracy NUMERIC GENERATED ALWAYS AS (CASE WHEN attempts > 0 THEN ROUND((correct::numeric / attempts::numeric) * 100, 1) ELSE 0 END) STORED,
  missed_concepts TEXT[] DEFAULT '{}',
  last_practiced_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, topic)
);

-- 15. SPACED REPETITION REVIEWS (SM-2)
CREATE TABLE IF NOT EXISTS spaced_repetition_reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  flashcard_id UUID NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
  ease_factor NUMERIC NOT NULL DEFAULT 2.5,
  interval_days INTEGER NOT NULL DEFAULT 1,
  repetitions INTEGER NOT NULL DEFAULT 0,
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_quality INTEGER,
  UNIQUE(user_id, flashcard_id)
);

-- 16. STUDY PLANS
CREATE TABLE IF NOT EXISTS study_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mbbs_year TEXT NOT NULL DEFAULT '2nd Year MBBS',
  exam_date DATE,
  daily_minutes INTEGER NOT NULL DEFAULT 60,
  priority_topics TEXT[] DEFAULT '{}',
  plan_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id)
);

-- 17. ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS achievements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, code)
);

-- ROW LEVEL SECURITY (User-level data isolation)
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploaded_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE textbook_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_source_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE flashcard_decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcq_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultation_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE topic_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE spaced_repetition_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE achievements ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users manage own profile" ON profiles FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "Users manage own documents" ON uploaded_documents FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own pages" ON document_pages FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own chapters" ON textbook_chapters FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own chunks" ON document_chunks FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own embeddings" ON embeddings FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own cases" ON generated_cases FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own case evidence" ON case_source_evidence FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own decks" ON flashcard_decks FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own flashcards" ON flashcards FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own mcqs" ON mcq_questions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own study sessions" ON study_sessions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own consultations" ON consultation_history FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own topic performance" ON topic_performance FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own srs reviews" ON spaced_repetition_reviews FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own study plan" ON study_plans FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users manage own achievements" ON achievements FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Vector + Keyword Hybrid Search RPC
CREATE OR REPLACE FUNCTION match_document_chunks(
  query_embedding VECTOR(384),
  query_text TEXT,
  match_count INT DEFAULT 8,
  filter_user_id UUID DEFAULT auth.uid(),
  filter_document_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  document_id UUID,
  book_title TEXT,
  chapter TEXT,
  section TEXT,
  page_start INTEGER,
  page_end INTEGER,
  content TEXT,
  subject TEXT,
  similarity FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    dc.id,
    dc.document_id,
    dc.book_title,
    dc.chapter,
    dc.section,
    dc.page_start,
    dc.page_end,
    dc.content,
    dc.subject,
    (
      0.7 * (1 - (e.embedding <=> query_embedding)) +
      0.3 * COALESCE(ts_rank(dc.fts, plainto_tsquery('english', query_text)), 0)
    )::FLOAT AS similarity
  FROM document_chunks dc
  JOIN embeddings e ON e.chunk_id = dc.id
  WHERE dc.user_id = filter_user_id
    AND (filter_document_id IS NULL OR dc.document_id = filter_document_id)
  ORDER BY similarity DESC
  LIMIT match_count;
END;
$$;
