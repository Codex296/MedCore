'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Brain,
  ShieldCheck,
  Stethoscope,
  Target,
} from 'lucide-react';
import type {
  Achievement,
  ConsultationRecord,
  Flashcard,
  McqQuestion,
  PatientCase,
  StudyPlan,
  TextbookChapter,
  TopicPerformance,
  UploadedDocument,
} from '@/types/medcore';
import { MedicalLibrary } from '@/components/MedicalLibrary';
import { StudyMode } from '@/components/StudyMode';
import { ClinicGame } from '@/components/ClinicGame';
import { StudyPlanView } from '@/components/StudyPlanView';

type MainSection = 'library' | 'study' | 'clinic' | 'plan';

export default function MedCoreApp() {
  const [activeSection, setActiveSection] = useState<MainSection>('library');
  const [studyInitialTab, setStudyInitialTab] = useState<
    'tutor' | 'revision' | 'flashcards' | 'mcq' | 'recall' | 'weakness'
  >('tutor');
  const [studyInitialTopic, setStudyInitialTopic] = useState('');

  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [chapters, setChapters] = useState<TextbookChapter[]>([]);
  const [preferredBookId, setPreferredBookId] = useState<string | undefined>();
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [mcqs, setMcqs] = useState<McqQuestion[]>([]);
  const [performance, setPerformance] = useState<TopicPerformance[]>([]);
  const [cases, setCases] = useState<PatientCase[]>([]);
  const [consultations, setConsultations] = useState<ConsultationRecord[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [studyPlan, setStudyPlan] = useState<StudyPlan>({
    mbbsYear: '2nd Year MBBS',
    dailyMinutes: 50,
    priorityTopics: ['Autonomic Pharmacology', 'Cardiovascular Pharmacology'],
    streakDays: 1,
    items: [],
    updatedAt: '',
  });

  const refreshAll = useCallback(async () => {
    try {
      const [docRes, studyRes, caseRes] = await Promise.all([
        fetch('/api/documents'),
        fetch('/api/study'),
        fetch('/api/cases'),
      ]);
      if (docRes.ok) {
        const d = await docRes.json();
        setDocuments(d.documents || []);
        setChapters(d.chapters || []);
        setPreferredBookId(d.preferredBookId);
      }
      if (studyRes.ok) {
        const s = await studyRes.json();
        setFlashcards(s.flashcards || []);
        setMcqs(s.mcqs || []);
        setPerformance(s.performance || []);
        if (s.studyPlan) setStudyPlan(s.studyPlan);
        setAchievements(s.achievements || []);
      }
      if (caseRes.ok) {
        const c = await caseRes.json();
        setCases(c.cases || []);
        setConsultations(c.consultations || []);
      }
    } catch {
      // Ignore transient load errors
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  function handleReviseTopic(topic: string) {
    setStudyInitialTopic(topic);
    setStudyInitialTab('tutor');
    setActiveSection('study');
  }

  async function handleGenerateMcqsFromCase(topic: string) {
    await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generate_mcqs', topic, count: 5 }),
    });
    await refreshAll();
    setStudyInitialTopic(topic);
    setStudyInitialTab('mcq');
    setActiveSection('study');
  }

  function handleLaunchFromPlan(
    mode: StudyPlan['items'][number]['mode'],
    topic: string
  ) {
    setStudyInitialTopic(topic);
    if (mode === 'clinic_3d') {
      setActiveSection('clinic');
      return;
    }
    const map: Record<string, typeof studyInitialTab> = {
      flashcards: 'flashcards',
      chapter_revision: 'revision',
      mcq: 'mcq',
      active_recall: 'recall',
    };
    setStudyInitialTab(map[mode] || 'tutor');
    setActiveSection('study');
  }

  const navItems: Array<{ id: MainSection; label: string; icon: React.ReactNode; badge?: number }> = [
    {
      id: 'library',
      label: 'MY MEDICAL LIBRARY',
      icon: <BookOpen className="w-4 h-4" />,
      badge: documents.length,
    },
    {
      id: 'study',
      label: 'STUDY MODE',
      icon: <Brain className="w-4 h-4" />,
    },
    {
      id: 'clinic',
      label: '3D CLINIC GAME',
      icon: <Stethoscope className="w-4 h-4" />,
      badge: cases.filter((c) => c.verificationStatus === 'approved').length,
    },
    {
      id: 'plan',
      label: 'STUDY PLAN',
      icon: <Target className="w-4 h-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-sky-600 flex items-center justify-center font-bold text-white shadow-lg shadow-teal-900/40">
              M
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-white leading-none">
                MEDCORE
              </div>
              <div className="text-[11px] text-teal-400 font-medium mt-0.5 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                Textbook-First MBBS Pharmacology
              </div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1.5">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                  activeSection === item.id
                    ? 'bg-teal-600 text-white shadow-lg shadow-teal-900/30'
                    : 'text-slate-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                {item.icon}
                {item.label}
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-slate-950/50 text-[10px]">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        {/* Mobile Nav */}
        <div className="md:hidden flex overflow-x-auto gap-1.5 px-4 pb-2.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                activeSection === item.id
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-900 text-slate-300'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeSection === 'library' && (
          <MedicalLibrary
            documents={documents}
            chapters={chapters}
            preferredBookId={preferredBookId}
            onRefresh={refreshAll}
          />
        )}

        {activeSection === 'study' && (
          <StudyMode
            documents={documents}
            chapters={chapters}
            flashcards={flashcards}
            mcqs={mcqs}
            performance={performance}
            initialTab={studyInitialTab}
            initialTopic={studyInitialTopic}
            onRefresh={refreshAll}
          />
        )}

        {activeSection === 'clinic' && (
          <ClinicGame
            cases={cases}
            consultations={consultations}
            achievements={achievements}
            onRefresh={refreshAll}
            onReviseTopic={handleReviseTopic}
            onGenerateMcqsFromCase={handleGenerateMcqsFromCase}
          />
        )}

        {activeSection === 'plan' && (
          <StudyPlanView
            studyPlan={studyPlan}
            performance={performance}
            onRefresh={refreshAll}
            onLaunchMode={handleLaunchFromPlan}
          />
        )}
      </main>
    </div>
  );
}
