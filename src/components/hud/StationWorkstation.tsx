'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, RotateCw, Send, Sparkles, XCircle } from 'lucide-react';
import { useMedCoreStore } from '@/store/useMedCoreStore';
import { SourceCitationList } from '@/components/SourceCitationCard';

interface StationWorkstationProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  clinicData: any;
  onRefresh: () => Promise<void>;
}

export function StationWorkstation({ clinicData, onRefresh }: StationWorkstationProps) {
  const { activeStation } = useMedCoreStore();

  // Study Tutor
  const [tutorQ, setTutorQ] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [tutorRes, setTutorRes] = useState<any>(null);

  // MCQs
  const [mcqTopic, setMcqTopic] = useState('Beta blockers');
  const [mcqLoading, setMcqLoading] = useState(false);
  const [mcqResults, setMcqResults] = useState<Record<string, { selected: string; isCorrect: boolean; explanation: string }>>({});

  // Flashcards
  const [fcTopic, setFcTopic] = useState('Atropine');
  const [fcIdx, setFcIdx] = useState(0);
  const [fcFlipped, setFcFlipped] = useState(false);

  // Doctor Profile
  const prof = clinicData?.user?.doctorProfile;
  const [displayName, setDisplayName] = useState(prof?.displayName || 'Dr. Ananya Rao');
  const [mbbsYear, setMbbsYear] = useState(prof?.mbbsYear || '2nd Year MBBS');
  const [skinTone, setSkinTone] = useState(prof?.skinTone || '#e0ac69');
  const [clothing, setClothing] = useState(prof?.clothing || '#0f766e');
  const [labCoat, setLabCoat] = useState<boolean>(prof?.labCoat ?? true);

  // Voice & Settings status
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [voiceCaps, setVoiceCaps] = useState<any>(null);
  useEffect(() => {
    if (activeStation === 'settings') {
      fetch('/api/voice/stt')
        .then((r) => r.json())
        .then(setVoiceCaps)
        .catch(() => {});
    }
  }, [activeStation]);

  async function handleAskTutor(e: React.FormEvent) {
    e.preventDefault();
    if (!tutorQ.trim()) return;
    setTutorLoading(true);
    try {
      const res = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: tutorQ }),
      });
      setTutorRes(await res.json());
    } finally {
      setTutorLoading(false);
    }
  }

  async function handleGenerateMcqs() {
    setMcqLoading(true);
    try {
      await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate_mcqs', topic: mcqTopic, count: 5 }),
      });
      await onRefresh();
    } finally {
      setMcqLoading(false);
    }
  }

  async function handleAnswerMcq(mcqId: string, label: string) {
    const res = await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit_mcq', mcqId, selectedLabel: label }),
    });
    const data = await res.json();
    setMcqResults((prev) => ({
      ...prev,
      [mcqId]: { selected: label, isCorrect: data.isCorrect, explanation: data.explanation },
    }));
    await onRefresh();
  }

  async function handleGenerateFlashcards() {
    await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generate_flashcards', topic: fcTopic }),
    });
    setFcIdx(0);
    setFcFlipped(false);
    await onRefresh();
  }

  async function handleReviewFc(id: string, knowIt: boolean) {
    await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review_flashcard', flashcardId: id, quality: knowIt ? 4 : 1 }),
    });
    setFcFlipped(false);
    const list = clinicData?.flashcards || [];
    setFcIdx((prev) => (list.length > 0 ? (prev + 1) % list.length : 0));
    await onRefresh();
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/clinic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_profile',
        displayName,
        mbbsYear,
        skinTone,
        clothing,
        labCoat,
      }),
    });
    await onRefresh();
  }

  if (activeStation === 'study') {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-teal-400">HOSPITAL STUDY TERMINAL — TEXTBOOK TUTOR</h2>
        <form onSubmit={handleAskTutor} className="flex gap-2">
          <input
            value={tutorQ}
            onChange={(e) => setTutorQ(e.target.value)}
            placeholder="Ask a pharmacology question grounded in your uploaded books..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white"
          />
          <button
            type="submit"
            disabled={tutorLoading}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" />
            {tutorLoading ? 'Searching...' : 'Ask'}
          </button>
        </form>
        {tutorRes && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 text-sm">
            <div className="whitespace-pre-wrap text-slate-200">{tutorRes.answer}</div>
            {tutorRes.citations && <SourceCitationList citations={tutorRes.citations} />}
          </div>
        )}
      </div>
    );
  }

  if (activeStation === 'mcq') {
    const mcqs = clinicData?.mcqs || [];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-teal-400">MCQ TRAINING TERMINAL</h2>
          <div className="flex gap-2">
            <input
              value={mcqTopic}
              onChange={(e) => setMcqTopic(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleGenerateMcqs}
              disabled={mcqLoading}
              className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {mcqLoading ? 'Generating...' : 'Generate 5 MCQs'}
            </button>
          </div>
        </div>
        <div className="space-y-3">
          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
          {mcqs.slice(0, 10).map((q: any, idx: number) => {
            const res = mcqResults[q.id];
            return (
              <div key={q.id} className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs">
                <div className="font-semibold text-white">Q{idx + 1}. {q.question}</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {q.options.map((o: any) => (
                    <button
                      key={o.id}
                      type="button"
                      disabled={Boolean(res)}
                      onClick={() => handleAnswerMcq(q.id, o.label)}
                      className={`text-left p-2.5 rounded-lg border ${
                        res?.selected === o.label
                          ? res.isCorrect
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200'
                            : 'bg-rose-500/20 border-rose-500 text-rose-200'
                          : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      <strong>{o.label}.</strong> {o.text}
                    </button>
                  ))}
                </div>
                {res && (
                  <div className="p-2.5 rounded-lg bg-slate-950 text-slate-300 flex items-start gap-2">
                    {res.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{res.explanation}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (activeStation === 'flashcards') {
    const cards = clinicData?.flashcards || [];
    const card = cards[fcIdx];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-teal-400">REVISION STATION — FLASHCARDS</h2>
          <div className="flex gap-2">
            <input
              value={fcTopic}
              onChange={(e) => setFcTopic(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleGenerateFlashcards}
              className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold"
            >
              Generate Deck
            </button>
          </div>
        </div>
        {card ? (
          <div className="max-w-xl mx-auto space-y-3">
            <div
              onClick={() => setFcFlipped(!fcFlipped)}
              className="cursor-pointer min-h-[180px] p-6 rounded-2xl bg-slate-900 border border-slate-700 flex flex-col items-center justify-center text-center"
            >
              <div className="text-[11px] text-teal-400 uppercase mb-2 flex items-center gap-1">
                <RotateCw className="w-3 h-3" /> {fcFlipped ? 'Answer' : 'Question'}
              </div>
              <div className="text-base font-medium text-white">
                {fcFlipped ? card.back : card.front}
              </div>
            </div>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={() => handleReviewFc(card.id, false)}
                className="px-4 py-2 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold"
              >
                Don&apos;t know it
              </button>
              <button
                type="button"
                onClick={() => handleReviewFc(card.id, true)}
                className="px-4 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-semibold"
              >
                Know it!
              </button>
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-400">Generate flashcards from your uploaded textbooks above.</div>
        )}
      </div>
    );
  }

  if (activeStation === 'progress') {
    const masteries = clinicData?.topicMasteries || [];
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-teal-400">DOCTOR PERFORMANCE RECORD</h2>
        {masteries.length === 0 ? (
          <p className="text-sm text-slate-400">Complete consultations or MCQs to track topic mastery.</p>
        ) : (
          <div className="space-y-2.5">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {masteries.map((m: any) => (
              <div key={m.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-semibold text-white">{m.topic}</span>
                  <span className="text-teal-400 font-bold">{m.accuracy}% ({m.correct}/{m.attempts})</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-teal-500" style={{ width: `${m.accuracy}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeStation === 'profile') {
    return (
      <form onSubmit={handleSaveProfile} className="space-y-4 max-w-md text-xs">
        <h2 className="text-lg font-bold text-teal-400">DOCTOR CHARACTER CUSTOMIZATION</h2>
        <div>
          <label className="text-slate-400 block mb-1">Display Name</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
          />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">MBBS Year</label>
          <select
            value={mbbsYear}
            onChange={(e) => setMbbsYear(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
          >
            <option>1st Year MBBS</option>
            <option>2nd Year MBBS</option>
            <option>3rd Year MBBS</option>
            <option>Final Year MBBS</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-slate-400 block mb-1">Scrubs / Accent Color</label>
            <input
              type="color"
              value={clothing.startsWith('#') ? clothing : '#0f766e'}
              onChange={(e) => setClothing(e.target.value)}
              className="w-full h-10 rounded-lg bg-slate-900 border border-slate-700"
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Skin Tone</label>
            <input
              type="color"
              value={skinTone}
              onChange={(e) => setSkinTone(e.target.value)}
              className="w-full h-10 rounded-lg bg-slate-900 border border-slate-700"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-slate-300">
          <input
            type="checkbox"
            checked={labCoat}
            onChange={(e) => setLabCoat(e.target.checked)}
          />
          Wear White Lab Coat in 3D Clinic
        </label>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold"
        >
          Save Doctor Appearance
        </button>
      </form>
    );
  }

  // Settings
  return (
    <div className="space-y-4 max-w-lg text-xs">
      <h2 className="text-lg font-bold text-teal-400">SIMULATION &amp; VOICE SETTINGS</h2>
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
        <div className="font-semibold text-white">External Integration Status</div>
        <div className="flex justify-between text-slate-300">
          <span>ElevenLabs Patient Voices:</span>
          <span className={voiceCaps?.elevenLabsConfigured ? 'text-emerald-400' : 'text-amber-300'}>
            {voiceCaps?.elevenLabsConfigured ? 'Configured' : 'Add ELEVENLABS_API_KEY in .env'}
          </span>
        </div>
        <div className="flex justify-between text-slate-300">
          <span>Wispr Flow Medical STT:</span>
          <span className={voiceCaps?.wisprFlowConfigured ? 'text-emerald-400' : 'text-amber-300'}>
            {voiceCaps?.wisprFlowConfigured ? 'Configured' : 'Browser Speech / Text Fallback'}
          </span>
        </div>
        <div className="flex justify-between text-slate-300">
          <span>Persistent Object Storage (&gt;50MB):</span>
          <span className="text-emerald-400">
            {voiceCaps?.s3Configured ? 'S3 / R2 Presigned Direct Upload' : `Local Chunked Store (Max ${voiceCaps?.maxUploadMb || 500} MB)`}
          </span>
        </div>
      </div>
    </div>
  );
}
