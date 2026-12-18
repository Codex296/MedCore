export type SourceTrustLevel = 'textbook_supported' | 'ai_suggestion' | 'general_knowledge';

export interface SourceCitation {
  documentId: string;
  bookTitle: string;
  edition?: string;
  chapter: string;
  section?: string;
  page: number;
  pageEnd?: number;
  supportingText: string;
  trustLevel: SourceTrustLevel;
}

export interface ProcessingReport {
  pagesProcessed: number;
  pagesSuccessfullyExtracted: number;
  ocrPages: number;
  chaptersIdentified: number;
  chunksIndexed: number;
  warnings: string[];
  extractedDrugsCount: number;
  durationMs: number;
}

export interface UploadedDocument {
  id: string;
  title: string;
  author?: string;
  edition?: string;
  subject: string;
  tags: string[];
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSizeBytes: number;
  storagePath?: string;
  processingStatus: 'pending' | 'processing' | 'indexed' | 'failed';
  pageCount: number;
  chapterCount: number;
  chunkCount: number;
  processingReport: ProcessingReport;
  coverColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPage {
  id: string;
  documentId: string;
  pageNumber: number;
  rawText: string;
  extractionMethod: 'pdf_text' | 'ocr' | 'docx' | 'txt';
  ocrConfidence?: number;
  hasTables: boolean;
}

export interface TextbookChapter {
  id: string;
  documentId: string;
  chapterNumber: number;
  chapterTitle: string;
  pageStart: number;
  pageEnd: number;
  summary?: string;
  keyDrugs: string[];
}

export interface ExtractedPharmaEntities {
  drugNames: string[];
  mechanisms: string[];
  indications: string[];
  contraindications: string[];
  adverseEffects: string[];
  interactions: string[];
  dosages: string[];
  examPoints: string[];
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  bookTitle: string;
  edition?: string;
  chapter: string;
  section: string;
  pageStart: number;
  pageEnd: number;
  content: string;
  subject: string;
  entities: ExtractedPharmaEntities;
  embedding: number[];
}

export interface SearchResultChunk extends DocumentChunk {
  similarity: number;
}

export interface PatientProfile {
  name: string;
  age: number;
  sex: 'Male' | 'Female';
  chiefComplaint: string;
  history: string;
  vitals: {
    bp: string;
    hr: string;
    rr: string;
    temp: string;
    spo2: string;
  };
  labs?: string;
  allergies?: string;
}

export interface PatientCase {
  caseId: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  patient: PatientProfile;
  expectedAnswer: {
    drug: string;
    drugClass: string;
    mechanism: string;
    contraindications: string[];
    adverseEffects: string[];
    interactions?: string[];
    dosageAndRoute?: string;
    examTip?: string;
  };
  acceptableAlternatives: string[];
  sourceEvidence: SourceCitation[];
  verificationStatus: 'pending_review' | 'approved' | 'rejected';
  createdAt: string;
}

export interface Flashcard {
  id: string;
  deckId: string;
  front: string;
  back: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  sourceCitation: SourceCitation;
  // SM-2 Spaced Repetition state
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
  lastQuality?: number;
}

export interface FlashcardDeck {
  id: string;
  documentId?: string;
  title: string;
  topic: string;
  createdAt: string;
}

export type McqType =
  | 'single_best'
  | 'multiple_choice'
  | 'clinical_scenario'
  | 'assertion_reason'
  | 'match_following';

export interface McqQuestion {
  id: string;
  documentId?: string;
  topic: string;
  chapter?: string;
  questionType: McqType;
  difficulty: 'easy' | 'medium' | 'hard';
  question: string;
  options: { id: string; text: string }[];
  correctAnswer: string; // comma-separated for multiple_choice
  explanation: string;
  incorrectExplanations: Record<string, string>;
  sourceCitation: SourceCitation;
}

export interface TopicPerformance {
  topic: string;
  attempts: number;
  correct: number;
  accuracy: number;
  missedConcepts: string[];
  lastPracticedAt: string;
}

export interface ConsultationRecord {
  id: string;
  caseId: string;
  topic: string;
  mode: 'standard' | 'emergency' | 'night_shift' | 'daily_challenge';
  submittedAnswers: {
    drug: string;
    drugClass: string;
    mechanism: string;
    contraindications: string;
    adverseEffects: string;
    interactions?: string;
    dosageAndRoute?: string;
  };
  score: number;
  passed: boolean;
  feedback: {
    field: string;
    correct: boolean;
    expected: string;
    note: string;
  }[];
  createdAt: string;
}

export interface StudyPlanItem {
  id: string;
  durationMinutes: number;
  activity: string;
  mode: 'flashcards' | 'chapter_revision' | 'mcq' | 'clinic_3d' | 'active_recall';
  topic: string;
  completed: boolean;
}

export interface StudyPlan {
  mbbsYear: string;
  examDate?: string;
  dailyMinutes: number;
  priorityTopics: string[];
  streakDays: number;
  lastStudyDate?: string;
  items: StudyPlanItem[];
  updatedAt: string;
}

export interface Achievement {
  code: string;
  title: string;
  description: string;
  unlockedAt: string;
}
