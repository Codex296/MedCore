'use client';

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookMarked,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  RotateCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  Flashcard,
  McqQuestion,
  SourceCitation,
  TextbookChapter,
  TopicPerformance,
  UploadedDocument,
} from '@/types/medcore';
import { SourceCitationList, TrustBadge } from './SourceCitationCard';

type StudySubTab =
  | 'tutor'
  | 'revision'
  | 'flashcards'
  | 'mcq'
  | 'recall'
  | 'weakness';

interface StudyModeProps {
  documents: UploadedDocument[];
  chapters: TextbookChapter[];
  flashcards: Flashcard[];
  mcqs: McqQuestion[];
  performance: TopicPerformance[];
  initialTab?: StudySubTab;
  initialTopic?: string;
  onRefresh: () => Promise<void>;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  foundInTextbooks?: boolean;
  citations?: SourceCitation[];
  examPoints?: string[];
  mechanisms?: string[];
  memoryAid?: string;
  tableRows?: Array<{ drug: string; classOrMoa: string; keyUseOrAdverse: string }>;
  disagreement?: {
    detected: boolean;
    summary: string;
    sources: Array<{ bookTitle: string; excerpt: string; page: number }>;
  };
  generalKnowledgeFallback?: string;
}

export function StudyMode({
  documents,
  chapters,
  flashcards,
  mcqs,
  performance,
  initialTab = 'tutor',
  initialTopic = '',
  onRefresh,
}: StudyModeProps) {
  const [subTab, setSubTab] = useState<StudySubTab>(initialTab);

  // A. AI Tutor state
  const [question, setQuestion] = useState('');
  const [includeGeneral, setIncludeGeneral] = useState(false);
  const [tutorLoading, setTutorLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // B. Chapter Revision state
  const [selectedChapterId, setSelectedChapterId] = useState<string>(chapters[0]?.id || '');
  const [revisionLoading, setRevisionLoading] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [revisionData, setRevisionData] = useState<any>(null);

  // C. Flashcards state
  const [fcTopic, setFcTopic] = useState(initialTopic);
  const [fcGenerating, setFcGenerating] = useState(false);
  const [fcIndex, setFcIndex] = useState(0);
  const [fcFlipped, setFcFlipped] = useState(false);

  // D. MCQ Challenge state
  const [mcqTopic, setMcqTopic] = useState(initialTopic);
  const [mcqCount, setMcqCount] = useState<number>(5);
  const [mcqGenerating, setMcqGenerating] = useState(false);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, { selected: string; isCorrect: boolean; explanation: string }>>({});

  // E. Active Recall state
  const [recallTopic, setRecallTopic] = useState(initialTopic || 'Beta blockers');
  const [recallAnswer, setRecallAnswer] = useState('');
  const [recallListening, setRecallListening] = useState(false);
  const [recallLoading, setRecallLoading] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [recallResult, setRecallResult] = useState<any>(null);

  async function askTutor(promptText?: string) {
    const q = (promptText ?? question).trim();
    if (!q) return;
    setQuestion('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setTutorLoading(true);
    try {
      const res = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, includeGeneralKnowledge: includeGeneral }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer || data.error || 'No response',
          foundInTextbooks: data.foundInTextbooks,
          citations: data.citations,
          examPoints: data.sections?.examPoints,
          mechanisms: data.sections?.mechanisms,
          memoryAid: data.sections?.memoryAid,
          tableRows: data.sections?.tableRows,
          disagreement: data.disagreement,
          generalKnowledgeFallback: data.generalKnowledgeFallback,
        },
      ]);
    } finally {
      setTutorLoading(false);
    }
  }

  async function loadChapterRevision(chapId: string) {
    if (!chapId) return;
    setSelectedChapterId(chapId);
    setRevisionLoading(true);
    try {
      const res = await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'chapter_revision', chapterId: chapId }),
      });
      const data = await res.json();
      setRevisionData(data.revision);
    } finally {
      setRevisionLoading(false);
    }
  }

  async function handleGenerateFlashcards() {
    setFcGenerating(true);
    try {
      await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate_flashcards', topic: fcTopic || 'pharmacology', count: 6 }),
      });
      setFcIndex(0);
      setFcFlipped(false);
      await onRefresh();
    } finally {
      setFcGenerating(false);
    }
  }

  async function handleReviewFlashcard(flashcardId: string, knowIt: boolean) {
    await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review_flashcard',
        flashcardId,
        quality: knowIt ? 4 : 1,
      }),
    });
    setFcFlipped(false);
    setFcIndex((prev) => (flashcards.length > 0 ? (prev + 1) % flashcards.length : 0));
    await onRefresh();
  }

  async function handleGenerateMcqs() {
    setMcqGenerating(true);
    try {
      await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_mcqs',
          topic: mcqTopic || undefined,
          count: mcqCount,
        }),
      });
      setMcqAnswers({});
      await onRefresh();
    } finally {
      setMcqGenerating(false);
    }
  }

  async function handleSubmitMcq(mcqId: string, selectedAnswer: string) {
    const res = await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit_mcq', mcqId, selectedAnswer }),
    });
    const data = await res.json();
    setMcqAnswers((prev) => ({
      ...prev,
      [mcqId]: {
        selected: selectedAnswer,
        isCorrect: data.isCorrect,
        explanation: data.explanation,
      },
    }));
    await onRefresh();
  }

  async function handleActiveRecallSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!recallAnswer.trim()) return;
    setRecallLoading(true);
    try {
      const res = await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'active_recall',
          topic: recallTopic,
          answer: recallAnswer,
        }),
      });
      const data = await res.json();
      setRecallResult(data);
      await onRefresh();
    } finally {
      setRecallLoading(false);
    }
  }

  function toggleVoiceInput() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice recognition is not supported in this browser. Please type your recall answer.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setRecallListening(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setRecallAnswer((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setRecallListening(false);
    };
    rec.onerror = () => setRecallListening(false);
    rec.onend = () => setRecallListening(false);
    rec.start();
  }

  const tabs: Array<{ id: StudySubTab; label: string; icon: React.ReactNode }> = [
    { id: 'tutor', label: 'AI Textbook Tutor', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'revision', label: 'Chapter Revision', icon: <BookMarked className="w-4 h-4" /> },
    { id: 'flashcards', label: 'Flashcards (SRS)', icon: <Layers className="w-4 h-4" /> },
    { id: 'mcq', label: 'MCQ Challenge', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'recall', label: 'Active Recall', icon: <Brain className="w-4 h-4" /> },
    { id: 'weakness', label: 'Weak Topic Analysis', icon: <Activity className="w-4 h-4" /> },
  ];

  const activeCard = flashcards[fcIndex];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">STUDY MODE</h1>
          <p className="text-sm text-slate-400">
            Textbook-first AI tutoring, chapter summaries, spaced-repetition flashcards, MCQs, active recall, and performance analytics.
          </p>
        </div>
        <div className="text-xs px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
          Indexed Books: <strong className="text-teal-400">{documents.length}</strong>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition border ${
              subTab === t.id
                ? 'bg-teal-600 text-white border-teal-500 shadow-lg shadow-teal-900/30'
                : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* A. AI TEXTBOOK TUTOR */}
      {subTab === 'tutor' && (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                'Explain beta blockers',
                'Explain the mechanism of action of ACE inhibitors',
                'What are the adverse effects of aminoglycosides?',
                'Explain atropine and its contraindications',
              ].map((sampleQ) => (
                <button
                  key={sampleQ}
                  type="button"
                  onClick={() => askTutor(sampleQ)}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 transition"
                >
                  {sampleQ}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={includeGeneral}
                onChange={(e) => setIncludeGeneral(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-teal-500"
              />
              Allow labelled general-knowledge fallback if not in books
            </label>
          </div>

          <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
            {messages.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-400 border border-dashed border-slate-800 rounded-xl">
                Ask any MBBS pharmacology question. MedCore searches your uploaded textbooks first and cites exact book, chapter, and page numbers.
              </div>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                className={`p-4 rounded-2xl ${
                  m.role === 'user'
                    ? 'bg-teal-950/50 border border-teal-800/50 ml-8'
                    : 'bg-slate-950 border border-slate-800 mr-4'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {m.role === 'user' ? 'You (MBBS Student)' : 'MedCore Textbook Tutor'}
                  </span>
                  {m.role === 'assistant' && m.foundInTextbooks !== undefined && (
                    <TrustBadge
                      level={m.foundInTextbooks ? 'textbook_supported' : 'general_knowledge'}
                    />
                  )}
                </div>
                <div className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {m.text}
                </div>

                {m.disagreement?.detected && (
                  <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      Textbook Disagreement / Variation Detected
                    </div>
                    <p>{m.disagreement.summary}</p>
                    {m.disagreement.sources.map((s, idx) => (
                      <div key={idx} className="p-2 rounded bg-slate-900/70">
                        <strong>{s.bookTitle} (p. {s.page}):</strong> {s.excerpt}...
                      </div>
                    ))}
                  </div>
                )}

                {m.tableRows && m.tableRows.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs text-left border border-slate-800 rounded-lg overflow-hidden">
                      <thead className="bg-slate-900 text-slate-300">
                        <tr>
                          <th className="p-2 border-b border-slate-800">Drug</th>
                          <th className="p-2 border-b border-slate-800">Class / Mechanism</th>
                          <th className="p-2 border-b border-slate-800">Clinical / Adverse Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.tableRows.map((row, idx) => (
                          <tr key={idx} className="border-b border-slate-800/60 text-slate-300">
                            <td className="p-2 font-medium text-teal-300">{row.drug}</td>
                            <td className="p-2">{row.classOrMoa}</td>
                            <td className="p-2">{row.keyUseOrAdverse}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {m.examPoints && m.examPoints.length > 0 && (
                  <div className="mt-3 p-3 rounded-xl bg-sky-500/10 border border-sky-500/20 text-xs text-sky-200">
                    <div className="font-semibold mb-1">High-Yield Exam Points:</div>
                    {m.examPoints.map((ep, idx) => (
                      <div key={idx}>• {ep}</div>
                    ))}
                  </div>
                )}

                {m.memoryAid && (
                  <div className="mt-2 text-xs text-teal-300 bg-teal-500/10 border border-teal-500/20 rounded-lg px-3 py-2">
                    <strong>Memory Aid:</strong> {m.memoryAid}
                  </div>
                )}

                {m.generalKnowledgeFallback && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    <div className="font-semibold mb-1">
                      General Knowledge (Not found in your uploaded textbooks):
                    </div>
                    {m.generalKnowledgeFallback}
                  </div>
                )}

                {m.citations && <SourceCitationList citations={m.citations} />}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askTutor();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a pharmacology question or follow-up..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
            />
            <button
              type="submit"
              disabled={tutorLoading}
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {tutorLoading ? 'Searching...' : 'Ask Tutor'}
            </button>
          </form>
        </div>
      )}

      {/* B. CHAPTER-WISE REVISION */}
      {subTab === 'revision' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-2 max-h-[540px] overflow-y-auto">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Identified Textbook Chapters ({chapters.length})
            </div>
            {chapters.length === 0 ? (
              <p className="text-xs text-slate-400">
                Upload a textbook in My Medical Library to see chapters.
              </p>
            ) : (
              chapters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => loadChapterRevision(c.id)}
                  className={`w-full text-left p-3 rounded-xl border text-xs transition ${
                    selectedChapterId === c.id
                      ? 'bg-teal-600/20 border-teal-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="font-semibold">{c.chapterTitle}</div>
                  <div className="text-slate-400 mt-0.5">
                    Pages {c.pageStart}–{c.pageEnd}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-2 rounded-2xl bg-slate-900/80 border border-slate-800 p-5">
            {revisionLoading ? (
              <div className="text-sm text-slate-400">Synthesizing chapter revision...</div>
            ) : !revisionData ? (
              <div className="text-sm text-slate-400">
                Select a chapter on the left to generate a textbook-cited revision sheet.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-white">{revisionData.chapterTitle}</h3>
                    <div className="text-xs text-teal-400">
                      {revisionData.bookTitle} • {revisionData.pageRange}
                    </div>
                  </div>
                  <TrustBadge level="textbook_supported" />
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {revisionData.summary}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="font-semibold text-teal-300 mb-1.5">Key Drugs</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(revisionData.drugClassifications || []).map((d: string) => (
                        <span key={d} className="px-2 py-0.5 rounded bg-slate-800 text-slate-200">
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="font-semibold text-sky-300 mb-1.5">Mechanisms of Action</div>
                    {(revisionData.mechanisms || []).map((m: string, i: number) => (
                      <div key={i} className="text-slate-300 mb-1">• {m}</div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="font-semibold text-amber-300 mb-1.5">Adverse Effects</div>
                    {(revisionData.adverseEffects || []).map((a: string, i: number) => (
                      <div key={i} className="text-slate-300 mb-1">• {a}</div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="font-semibold text-rose-300 mb-1.5">Contraindications</div>
                    {(revisionData.contraindications || []).map((c: string, i: number) => (
                      <div key={i} className="text-slate-300 mb-1">• {c}</div>
                    ))}
                  </div>
                </div>

                <SourceCitationList citations={revisionData.citations || []} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* C. FLASHCARDS (SRS) */}
      {subTab === 'flashcards' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={fcTopic}
              onChange={(e) => setFcTopic(e.target.value)}
              placeholder="Topic for flashcards (e.g. Atropine, Beta blockers, Aminoglycosides)..."
              className="flex-1 min-w-[240px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white"
            />
            <button
              type="button"
              onClick={handleGenerateFlashcards}
              disabled={fcGenerating}
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              {fcGenerating ? 'Generating...' : 'Generate Textbook Flashcards'}
            </button>
          </div>

          {flashcards.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-sm text-slate-400">
              No flashcards yet. Enter a topic above and generate flashcards directly from your uploaded textbooks.
            </div>
          ) : (
            activeCard && (
              <div className="max-w-2xl mx-auto space-y-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Card {fcIndex + 1} of {flashcards.length} • Difficulty:{' '}
                    <strong className="text-white uppercase">{activeCard.difficulty}</strong>
                  </span>
                  <span>
                    SRS Interval: <strong className="text-teal-400">{activeCard.intervalDays}d</strong> (Ease {activeCard.easeFactor})
                  </span>
                </div>

                <div
                  onClick={() => setFcFlipped(!fcFlipped)}
                  className="cursor-pointer min-h-[220px] rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-700 hover:border-teal-500/60 p-8 flex flex-col items-center justify-center text-center transition shadow-xl"
                >
                  <div className="text-[11px] uppercase tracking-wider text-teal-400 mb-3 flex items-center gap-1.5">
                    <RotateCw className="w-3.5 h-3.5" />
                    {fcFlipped ? 'Answer (Click to flip back)' : 'Question (Click to reveal)'}
                  </div>
                  <div className="text-lg font-medium text-white leading-relaxed">
                    {fcFlipped ? activeCard.back : activeCard.front}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleReviewFlashcard(activeCard.id, false)}
                    className="px-5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-sm font-medium"
                  >
                    Don&apos;t know it (Review 1d)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewFlashcard(activeCard.id, true)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-sm font-medium"
                  >
                    Know it! (Advance SRS)
                  </button>
                </div>

                <SourceCitationList citations={[activeCard.sourceCitation]} />
              </div>
            )
          )}
        </div>
      )}

      {/* D. MCQ CHALLENGE */}
      {subTab === 'mcq' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 items-center">
            <input
              type="text"
              value={mcqTopic}
              onChange={(e) => setMcqTopic(e.target.value)}
              placeholder="Topic or chapter (optional, e.g. Antimigraine drugs)..."
              className="flex-1 min-w-[220px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white"
            />
            <select
              value={mcqCount}
              onChange={(e) => setMcqCount(Number(e.target.value))}
              className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white"
            >
              <option value={5}>5 Questions</option>
              <option value={10}>10 Questions</option>
              <option value={25}>25 Questions</option>
              <option value={50}>50 Questions</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateMcqs}
              disabled={mcqGenerating}
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium"
            >
              {mcqGenerating ? 'Generating...' : 'Generate MCQ Test'}
            </button>
          </div>

          <div className="space-y-4">
            {mcqs.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-sm text-slate-400">
                Click &ldquo;Generate MCQ Test&rdquo; to create single-best, clinical scenario, and assertion-reason questions from your uploaded books.
              </div>
            ) : (
              mcqs.slice(0, 25).map((q, idx) => {
                const attempt = mcqAnswers[q.id];
                return (
                  <div
                    key={q.id}
                    className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="px-2.5 py-0.5 rounded bg-slate-800 text-teal-300 uppercase">
                        Q{idx + 1} • {q.questionType.replace('_', ' ')}
                      </span>
                      <span className="text-slate-400">
                        {q.topic} • {q.difficulty}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-white whitespace-pre-wrap">
                      {q.question}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isSelected = attempt?.selected === opt.id;
                        const isRightOpt = q.correctAnswer === opt.id;
                        let btnClass = 'bg-slate-950 border-slate-800 text-slate-300 hover:border-teal-500/50';
                        if (attempt) {
                          if (isRightOpt) {
                            btnClass = 'bg-emerald-500/15 border-emerald-500 text-emerald-200';
                          } else if (isSelected && !attempt.isCorrect) {
                            btnClass = 'bg-rose-500/15 border-rose-500 text-rose-200';
                          }
                        }
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={Boolean(attempt)}
                            onClick={() => handleSubmitMcq(q.id, opt.id)}
                            className={`text-left p-3 rounded-xl border text-xs transition ${btnClass}`}
                          >
                            <strong className="mr-2">{opt.id}.</strong>
                            {opt.text}
                          </button>
                        );
                      })}
                    </div>
                    {attempt && (
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-semibold">
                          {attempt.isCorrect ? (
                            <span className="text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-4 h-4" /> Correct!
                            </span>
                          ) : (
                            <span className="text-rose-400 flex items-center gap-1">
                              <XCircle className="w-4 h-4" /> Incorrect (Correct: {q.correctAnswer})
                            </span>
                          )}
                        </div>
                        <p className="text-slate-300">{attempt.explanation}</p>
                        <SourceCitationList citations={[q.sourceCitation]} />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* E. ACTIVE RECALL */}
      {subTab === 'recall' && (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <h3 className="text-base font-semibold text-white">
            Active Recall — Explain from Memory
          </h3>
          <form onSubmit={handleActiveRecallSubmit} className="space-y-3">
            <input
              type="text"
              value={recallTopic}
              onChange={(e) => setRecallTopic(e.target.value)}
              placeholder="Topic or Drug (e.g. Beta blockers, Atropine, ACE inhibitors)"
              className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
            />
            <div className="relative">
              <textarea
                rows={4}
                value={recallAnswer}
                onChange={(e) => setRecallAnswer(e.target.value)}
                placeholder="Explain the mechanism of action, indications, contraindications, and adverse effects from memory..."
                className="w-full p-4 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`absolute right-3 bottom-3 p-2 rounded-lg border text-xs flex items-center gap-1 ${
                  recallListening
                    ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                {recallListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {recallListening ? 'Listening...' : 'Speak'}
              </button>
            </div>
            <button
              type="submit"
              disabled={recallLoading}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium"
            >
              {recallLoading ? 'Comparing with Textbook...' : 'Check Against Textbook'}
            </button>
          </form>

          {recallResult && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs">
              {!recallResult.foundInTextbooks ? (
                <div className="text-amber-300">
                  Topic not found in your uploaded textbooks. Upload relevant material first.
                </div>
              ) : (
                <>
                  <div className="text-sm font-semibold text-white">
                    Concept Recall Score:{' '}
                    <span className="text-teal-400">{recallResult.score}%</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                      <div className="font-semibold text-emerald-300 mb-1">
                        Correctly Recalled Concepts
                      </div>
                      {recallResult.recalledConcepts.length === 0 ? (
                        <div className="text-slate-400">None matched yet.</div>
                      ) : (
                        recallResult.recalledConcepts.map((c: string, i: number) => (
                          <div key={i} className="text-slate-200 mb-1">✓ {c}</div>
                        ))
                      )}
                    </div>
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
                      <div className="font-semibold text-amber-300 mb-1">
                        Missing / Needs Revision
                      </div>
                      {recallResult.missingConcepts.map((c: string, i: number) => (
                        <div key={i} className="text-slate-200 mb-1">• {c}</div>
                      ))}
                    </div>
                  </div>
                  <SourceCitationList citations={recallResult.citations || []} />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* F. WEAK TOPIC ANALYSIS */}
      {subTab === 'weakness' && (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <h3 className="text-base font-semibold text-white">Weak Topic Analysis</h3>
          {performance.length === 0 ? (
            <p className="text-sm text-slate-400">
              Complete MCQs, flashcards, active recall, or 3D clinic consultations to see your topic accuracy and weak-area recommendations.
            </p>
          ) : (
            <div className="space-y-3">
              {[...performance]
                .sort((a, b) => a.accuracy - b.accuracy)
                .map((p) => (
                  <div
                    key={p.topic}
                    className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-white">{p.topic}</span>
                      <span
                        className={`font-bold ${
                          p.accuracy < 60
                            ? 'text-rose-400'
                            : p.accuracy < 80
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {p.accuracy}% ({p.correct}/{p.attempts})
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${
                          p.accuracy < 60
                            ? 'bg-rose-500'
                            : p.accuracy < 80
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${p.accuracy}%` }}
                      />
                    </div>
                    {p.missedConcepts.length > 0 && (
                      <div className="text-xs text-slate-400">
                        Missed concepts: {p.missedConcepts.slice(0, 3).join(' • ')}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
