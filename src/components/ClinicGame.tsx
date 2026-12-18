'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Moon,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Siren,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { Achievement, ConsultationRecord, PatientCase } from '@/types/medcore';
import { SourceCitationList } from './SourceCitationCard';

const ClinicScene3D = dynamic(
  () => import('./ClinicScene3D').then((m) => m.ClinicScene3D),
  { ssr: false, loading: () => <div className="h-[340px] rounded-2xl bg-slate-900 animate-pulse" /> }
);

interface ClinicGameProps {
  cases: PatientCase[];
  consultations: ConsultationRecord[];
  achievements: Achievement[];
  onRefresh: () => Promise<void>;
  onReviseTopic: (topic: string) => void;
  onGenerateMcqsFromCase: (topic: string) => Promise<void>;
}

export function ClinicGame({
  cases,
  consultations,
  achievements,
  onRefresh,
  onReviseTopic,
  onGenerateMcqsFromCase,
}: ClinicGameProps) {
  const [mode, setMode] = useState<'standard' | 'emergency' | 'night_shift' | 'daily_challenge'>('standard');
  const [topicInput, setTopicInput] = useState('Antimigraine drugs');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const approvedCases = cases.filter((c) => c.verificationStatus === 'approved');
  const pendingCases = cases.filter((c) => c.verificationStatus === 'pending_review');

  const [activeCaseId, setActiveCaseId] = useState<string>(
    approvedCases[0]?.caseId || cases[0]?.caseId || ''
  );
  const activeCase = cases.find((c) => c.caseId === activeCaseId) || approvedCases[0] || cases[0];

  // Consultation form fields
  const [drug, setDrug] = useState('');
  const [drugClass, setDrugClass] = useState('');
  const [mechanism, setMechanism] = useState('');
  const [contraindications, setContraindications] = useState('');
  const [adverseEffects, setAdverseEffects] = useState('');
  const [interactions, setInteractions] = useState('');
  const [dosageAndRoute, setDosageAndRoute] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [learningReport, setLearningReport] = useState<{
    record: ConsultationRecord;
    caseData: PatientCase;
  } | null>(null);

  async function handleGenerateCase() {
    setGenerating(true);
    setGenError(null);
    try {
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', topic: topicInput, difficulty }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate case');
      setActiveCaseId(data.case.caseId);
      setLearningReport(null);
      await onRefresh();
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Failed to generate case');
    } finally {
      setGenerating(false);
    }
  }

  async function handleReviewCase(caseId: string, status: 'approved' | 'rejected') {
    await fetch('/api/cases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', caseId, status }),
    });
    await onRefresh();
  }

  async function handleSubmitConsultation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCase) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'evaluate_consultation',
          caseId: activeCase.caseId,
          mode,
          answers: {
            drug,
            drugClass,
            mechanism,
            contraindications,
            adverseEffects,
            interactions,
            dosageAndRoute,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Consultation failed');
        return;
      }
      setLearningReport({ record: data.record, caseData: data.case });
      await onRefresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Modes */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <Stethoscope className="w-6 h-6 text-teal-400" />
            3D CLINIC SIMULATION
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Apply your textbook pharmacology in an interactive 3D clinic. Every patient case and answer key is grounded in your uploaded books and verified before play.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'standard', label: 'Standard Clinic', icon: <Stethoscope className="w-3.5 h-3.5" /> },
            { id: 'emergency', label: 'Emergency', icon: <Siren className="w-3.5 h-3.5" /> },
            { id: 'night_shift', label: 'Night Shift', icon: <Moon className="w-3.5 h-3.5" /> },
            { id: 'daily_challenge', label: 'Daily Challenge', icon: <Trophy className="w-3.5 h-3.5" /> },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id as typeof mode)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                mode === m.id
                  ? 'bg-teal-600 text-white border-teal-500'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              {m.icon}
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3D Clinic Canvas */}
      <ClinicScene3D
        mode={mode}
        patientName={activeCase?.patient.name}
        vitals={activeCase?.patient.vitals}
        treated={learningReport?.record.passed}
      />

      {/* Generate Textbook-Grounded Case */}
      <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={topicInput}
          onChange={(e) => setTopicInput(e.target.value)}
          placeholder="Case topic from your textbooks (e.g., Antimigraine drugs, Beta blockers)..."
          className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
        />
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
          className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
        >
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <button
          type="button"
          onClick={handleGenerateCase}
          disabled={generating}
          className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium flex items-center gap-2"
        >
          <Sparkles className="w-4 h-4" />
          {generating ? 'Generating...' : 'Generate Textbook Case'}
        </button>
        {genError && (
          <div className="w-full text-xs text-rose-300 flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4" /> {genError}
          </div>
        )}
      </div>

      {/* Pending Verification Queue (Anti-Hallucination Gate) */}
      {pendingCases.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <ShieldCheck className="w-4 h-4" />
            Pending Case Verification ({pendingCases.length}) — Review Textbook Evidence Before Play
          </div>
          {pendingCases.map((pc) => (
            <div
              key={pc.caseId}
              className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-white">
                  {pc.caseId}: {pc.topic} ({pc.difficulty})
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReviewCase(pc.caseId, 'approved')}
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                  >
                    Approve for Clinic
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewCase(pc.caseId, 'rejected')}
                    className="px-3 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-medium"
                  >
                    Reject
                  </button>
                </div>
              </div>
              <div className="text-xs text-slate-300">
                Expected Drug: <strong className="text-teal-300">{pc.expectedAnswer.drug}</strong> • Class: {pc.expectedAnswer.drugClass}
              </div>
              <SourceCitationList citations={pc.sourceEvidence} />
            </div>
          ))}
        </div>
      )}

      {/* Active Consultation & Learning Report */}
      {activeCase && activeCase.verificationStatus === 'approved' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Patient Chart */}
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-teal-400 font-semibold uppercase">
                  Active Patient Case • {activeCase.caseId}
                </div>
                <h3 className="text-lg font-bold text-white">
                  {activeCase.patient.name} ({activeCase.patient.age}y {activeCase.patient.sex})
                </h3>
              </div>
              {approvedCases.length > 1 && (
                <select
                  value={activeCase.caseId}
                  onChange={(e) => {
                    setActiveCaseId(e.target.value);
                    setLearningReport(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {approvedCases.map((c) => (
                    <option key={c.caseId} value={c.caseId}>
                      {c.caseId} — {c.topic}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div>
                <span className="text-slate-400">Chief Complaint: </span>
                <strong className="text-white">{activeCase.patient.chiefComplaint}</strong>
              </div>
              <div className="text-slate-300 leading-relaxed">{activeCase.patient.history}</div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-teal-300">
                <div>BP: {activeCase.patient.vitals.bp}</div>
                <div>HR: {activeCase.patient.vitals.hr}</div>
                <div>SpO₂: {activeCase.patient.vitals.spo2}</div>
              </div>
            </div>

            {/* Consultation Form */}
            <form onSubmit={handleSubmitConsultation} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  type="text"
                  value={drug}
                  onChange={(e) => setDrug(e.target.value)}
                  placeholder="1. Drug selection *"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <input
                  required
                  type="text"
                  value={drugClass}
                  onChange={(e) => setDrugClass(e.target.value)}
                  placeholder="2. Drug class *"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <textarea
                required
                rows={2}
                value={mechanism}
                onChange={(e) => setMechanism(e.target.value)}
                placeholder="3. Mechanism of action *"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  type="text"
                  value={contraindications}
                  onChange={(e) => setContraindications(e.target.value)}
                  placeholder="4. Key contraindications *"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <input
                  required
                  type="text"
                  value={adverseEffects}
                  onChange={(e) => setAdverseEffects(e.target.value)}
                  placeholder="5. Key adverse effects *"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={interactions}
                  onChange={(e) => setInteractions(e.target.value)}
                  placeholder="6. Interactions (optional)"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <input
                  type="text"
                  value={dosageAndRoute}
                  onChange={(e) => setDosageAndRoute(e.target.value)}
                  placeholder="7. Dosage & route (optional)"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold transition"
              >
                {submitting ? 'Evaluating Treatment...' : 'Prescribe & Evaluate Consultation'}
              </button>
            </form>
          </div>

          {/* Learning Report */}
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
            {!learningReport ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 text-sm">
                <ClipboardCheck className="w-10 h-10 text-slate-600 mb-3" />
                Submit your prescription & pharmacology reasoning on the left to receive a textbook-grounded Learning Report.
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  className={`p-4 rounded-xl border ${
                    learningReport.record.passed
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}
                >
                  <div className="text-xs font-bold uppercase tracking-wider">
                    {learningReport.record.passed
                      ? 'PATIENT SUCCESSFULLY TREATED'
                      : 'CONSULTATION NEEDS REVISION'}
                  </div>
                  <div className="text-lg font-bold text-white mt-0.5">
                    Score: {learningReport.record.score}% • Your answer:{' '}
                    {learningReport.record.submittedAnswers.drug}
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  {learningReport.record.feedback.map((fb) => (
                    <div
                      key={fb.field}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-start gap-2"
                    >
                      {fb.correct ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-white">{fb.field}</div>
                        <div className="text-slate-300">{fb.note}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {learningReport.caseData.expectedAnswer.examTip && (
                  <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
                    <strong>Exam Tip:</strong> {learningReport.caseData.expectedAnswer.examTip}
                  </div>
                )}

                <SourceCitationList citations={learningReport.caseData.sourceEvidence} />

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => onReviseTopic(learningReport.caseData.topic)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
                  >
                    REVISE THIS TOPIC
                  </button>
                  <button
                    type="button"
                    onClick={() => onGenerateMcqsFromCase(learningReport.caseData.topic)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold transition"
                  >
                    GENERATE 5 MCQs FROM THIS CASE
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center text-sm text-slate-400">
          Generate a textbook-grounded patient case above and approve it in the verification queue to start your 3D clinic consultation.
        </div>
      )}

      {/* Achievements & History */}
      {(achievements.length > 0 || consultations.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Award className="w-4 h-4" /> Achievements ({achievements.length})
            </div>
            {achievements.map((a) => (
              <div key={a.code} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <div className="font-semibold text-white">{a.title}</div>
                <div className="text-slate-400">{a.description}</div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
              Recent Consultations ({consultations.length})
            </div>
            {consultations.slice(0, 4).map((c) => (
              <div key={c.id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs flex justify-between">
                <span className="text-white">{c.caseId} • {c.topic}</span>
                <span className={c.passed ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                  {c.score}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
