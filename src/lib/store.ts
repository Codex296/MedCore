import fs from 'fs';
import path from 'path';
import type {
  UploadedDocument,
  DocumentPage,
  TextbookChapter,
  DocumentChunk,
  PatientCase,
  FlashcardDeck,
  Flashcard,
  McqQuestion,
  TopicPerformance,
  ConsultationRecord,
  StudyPlan,
  Achievement,
  SearchResultChunk,
} from '@/types/medcore';
import { cosineSimilarity, generateEmbedding, keywordScore } from './embeddings';

export interface MedCoreDatabase {
  documents: UploadedDocument[];
  pages: DocumentPage[];
  chapters: TextbookChapter[];
  chunks: DocumentChunk[];
  cases: PatientCase[];
  decks: FlashcardDeck[];
  flashcards: Flashcard[];
  mcqs: McqQuestion[];
  performance: TopicPerformance[];
  consultations: ConsultationRecord[];
  studyPlan: StudyPlan;
  achievements: Achievement[];
  preferredBookId?: string;
}

const LOCAL_DIR = path.join(process.cwd(), '.medcore-local');
const DB_PATH = path.join(LOCAL_DIR, 'db.json');

function defaultStudyPlan(): StudyPlan {
  return {
    mbbsYear: '2nd Year MBBS',
    dailyMinutes: 50,
    priorityTopics: ['Autonomic Pharmacology', 'Cardiovascular Pharmacology', 'Antimicrobials'],
    streakDays: 1,
    lastStudyDate: new Date().toISOString().slice(0, 10),
    items: [
      {
        id: 'sp-1',
        durationMinutes: 10,
        activity: 'Autonomic pharmacology flashcards',
        mode: 'flashcards',
        topic: 'Autonomic Pharmacology',
        completed: false,
      },
      {
        id: 'sp-2',
        durationMinutes: 15,
        activity: 'Cardiovascular pharmacology revision',
        mode: 'chapter_revision',
        topic: 'Cardiovascular Pharmacology',
        completed: false,
      },
      {
        id: 'sp-3',
        durationMinutes: 10,
        activity: '10 MCQs on antimicrobials',
        mode: 'mcq',
        topic: 'Antimicrobials',
        completed: false,
      },
      {
        id: 'sp-4',
        durationMinutes: 15,
        activity: '3 patient consultations in 3D Clinic',
        mode: 'clinic_3d',
        topic: 'Clinical Pharmacology',
        completed: false,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function emptyDb(): MedCoreDatabase {
  return {
    documents: [],
    pages: [],
    chapters: [],
    chunks: [],
    cases: [],
    decks: [],
    flashcards: [],
    mcqs: [],
    performance: [],
    consultations: [],
    studyPlan: defaultStudyPlan(),
    achievements: [],
  };
}

export function readDb(): MedCoreDatabase {
  try {
    if (!fs.existsSync(LOCAL_DIR)) {
      fs.mkdirSync(LOCAL_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_PATH)) {
      const initial = emptyDb();
      fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<MedCoreDatabase>;
    return {
      ...emptyDb(),
      ...parsed,
      studyPlan: parsed.studyPlan ?? defaultStudyPlan(),
    };
  } catch {
    return emptyDb();
  }
}

export function writeDb(db: MedCoreDatabase): void {
  if (!fs.existsSync(LOCAL_DIR)) {
    fs.mkdirSync(LOCAL_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export function saveRawUploadedFile(documentId: string, fileName: string, buffer: Buffer): string {
  const filesDir = path.join(LOCAL_DIR, 'uploads');
  if (!fs.existsSync(filesDir)) {
    fs.mkdirSync(filesDir, { recursive: true });
  }
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const fullPath = path.join(filesDir, `${documentId}_${safeName}`);
  fs.writeFileSync(fullPath, buffer);
  return fullPath;
}

export async function searchChunksHybrid(
  query: string,
  options?: { documentId?: string; limit?: number; minScore?: number }
): Promise<SearchResultChunk[]> {
  const db = readDb();
  const limit = options?.limit ?? 8;
  const minScore = options?.minScore ?? 0.14;
  const qVec = await generateEmbedding(query);

  let pool = db.chunks;
  if (options?.documentId) {
    pool = pool.filter((c) => c.documentId === options.documentId);
  }

  const scored: SearchResultChunk[] = pool.map((chunk) => {
    const vecSim = cosineSimilarity(qVec, chunk.embedding);
    const kwSim = keywordScore(query, chunk.content, chunk.chapter, chunk.section);
    const similarity = Number((0.62 * vecSim + 0.38 * kwSim).toFixed(4));
    return { ...chunk, similarity };
  });

  return scored
    .filter((c) => c.similarity >= minScore)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

export function updateTopicPerformance(
  db: MedCoreDatabase,
  topic: string,
  isCorrect: boolean,
  missedConcept?: string
): void {
  const existing = db.performance.find(
    (p) => p.topic.toLowerCase() === topic.toLowerCase()
  );
  if (existing) {
    existing.attempts += 1;
    if (isCorrect) existing.correct += 1;
    existing.accuracy = Number(((existing.correct / existing.attempts) * 100).toFixed(1));
    existing.lastPracticedAt = new Date().toISOString();
    if (!isCorrect && missedConcept && !existing.missedConcepts.includes(missedConcept)) {
      existing.missedConcepts.push(missedConcept);
    }
  } else {
    db.performance.push({
      topic,
      attempts: 1,
      correct: isCorrect ? 1 : 0,
      accuracy: isCorrect ? 100 : 0,
      missedConcepts: !isCorrect && missedConcept ? [missedConcept] : [],
      lastPracticedAt: new Date().toISOString(),
    });
  }
}

export function unlockAchievement(
  db: MedCoreDatabase,
  code: string,
  title: string,
  description: string
): void {
  if (!db.achievements.some((a) => a.code === code)) {
    db.achievements.push({
      code,
      title,
      description,
      unlockedAt: new Date().toISOString(),
    });
  }
}
