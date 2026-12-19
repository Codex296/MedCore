'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  FilePlus2,
  Mic,
  MicOff,
  Play,
  Send,
  Settings,
  Sparkles,
  Stethoscope,
  Volume2,
} from 'lucide-react';
import { useMedCoreStore } from '@/store/useMedCoreStore';
import { SourceCitationList } from '@/components/SourceCitationCard';

interface ActiveSessionData {
  id: string;
  status: string;
  dialogues: Array<{ id: string; speaker: string; message: string }>;
  evaluation?: {
    score: number;
    passed: boolean;
    xpAwarded: number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    feedback: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    citations: any[];
  } | null;
  patientCase: {
    caseCode: string;
    topic: string;
    chiefComplaint: string;
    vitals: { bp: string; hr: string; rr: string; temp: string; spo2: string };
    patient: {
      name: string;
      age: number;
      gender: string;
      voiceProfile?: { demographicKey: string } | null;
    };
    revealedSymptoms: Array<{ id: string; symptom: string }>;
  };
}

interface ClinicHudProps {
  doctorName: string;
  level: number;
  totalXp: number;
  activeSession: ActiveSessionData | null;
  subtitlesEnabled: boolean;
  onRefresh: () => Promise<void>;
}

export function ClinicHud({
  doctorName,
  level,
  totalXp,
  activeSession,
  subtitlesEnabled,
  onRefresh,
}: ClinicHudProps) {
  const {
    setSidebarOpen,
    setActiveStation,
    patienceSeconds,
    setPatienceSeconds,
    decrementPatience,
    isPatientSpeaking,
    setIsPatientSpeaking,
    isAiGenerating,
    setIsAiGenerating,
    isStudentSpeaking,
    setIsStudentSpeaking,
    setIsNetworkBusy,
    subtitles,
    setSubtitles,
    setAudioLevel,
    cameraFocus,
    setCameraFocus,
  } = useMedCoreStore();

  const [caseTopic, setCaseTopic] = useState('Beta blockers');
  const [inputMsg, setInputMsg] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rxOpen, setRxOpen] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  // Prescription form
  const [diagnosis, setDiagnosis] = useState('');
  const [drugName, setDrugName] = useState('');
  const [drugClass, setDrugClass] = useState('');
  const [dosage, setDosage] = useState('');
  const [mechanism, setMechanism] = useState('');
  const [contraindications, setContraindications] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Active decision timer (pauses automatically during speech/AI/network)
  useEffect(() => {
    if (!activeSession || activeSession.status !== 'active') return;
    const id = setInterval(() => {
      decrementPatience();
    }, 1000);
    return () => clearInterval(id);
  }, [activeSession, decrementPatience]);

  async function playPatientVoice(text: string) {
    if (!text.trim()) return;
    setSubtitles(text);
    setTtsNotice(null);

    try {
      setIsPatientSpeaking(true);
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          demographicKey: activeSession?.patientCase.patient.voiceProfile?.demographicKey || 'young_female',
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setTtsNotice(err.error || 'ElevenLabs TTS not configured');
        setIsPatientSpeaking(false);
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;

      // Amplitude-driven animation loop during playback
      const pulse = setInterval(() => {
        setAudioLevel(0.35 + Math.random() * 0.55);
      }, 110);

      audio.onended = () => {
        clearInterval(pulse);
        setAudioLevel(0);
        setIsPatientSpeaking(false);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        clearInterval(pulse);
        setAudioLevel(0);
        setIsPatientSpeaking(false);
      };
      await audio.play();
    } catch {
      setIsPatientSpeaking(false);
      setAudioLevel(0);
    }
  }

  async function handleStartCase() {
    setIsNetworkBusy(true);
    setIsAiGenerating(true);
    try {
      const res = await fetch('/api/clinic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start_case', topic: caseTopic }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Could not start case');
        return;
      }
      setPatienceSeconds(15);
      setRxOpen(false);
      await onRefresh();
      if (data.openingLine) {
        await playPatientVoice(data.openingLine);
      }
    } finally {
      setIsAiGenerating(false);
      setIsNetworkBusy(false);
    }
  }

  async function handleSendQuestion(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!activeSession || !inputMsg.trim()) return;
    const msg = inputMsg.trim();
    setInputMsg('');
    setIsAiGenerating(true);
    setIsNetworkBusy(true);
    try {
      const res = await fetch('/api/clinic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ask_patient', sessionId: activeSession.id, message: msg }),
      });
      const data = await res.json();
      await onRefresh();
      if (data.reply) {
        await playPatientVoice(data.reply);
      }
      setPatienceSeconds(15);
    } finally {
      setIsAiGenerating(false);
      setIsNetworkBusy(false);
    }
  }

  async function handleExamine() {
    if (!activeSession) return;
    setCameraFocus('examination');
    setIsNetworkBusy(true);
    try {
      await fetch('/api/clinic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'examine_patient', sessionId: activeSession.id }),
      });
      await onRefresh();
    } finally {
      setIsNetworkBusy(false);
    }
  }

  async function handleSubmitRx(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setIsNetworkBusy(true);
    try {
      await fetch('/api/clinic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_prescription',
          sessionId: activeSession.id,
          diagnosis,
          drugName,
          drugClass,
          dosage,
          mechanism,
          contraindications,
        }),
      });
      setRxOpen(false);
      await onRefresh();
    } finally {
      setIsNetworkBusy(false);
    }
  }

  function handleVoiceInput() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Speech recognition is unavailable in this browser. Please type your question.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    setIsStudentSpeaking(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (ev: any) => {
      const transcript = ev.results[0][0].transcript;
      setInputMsg((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setIsStudentSpeaking(false);
    };
    rec.onerror = () => setIsStudentSpeaking(false);
    rec.onend = () => setIsStudentSpeaking(false);
    rec.start();
  }

  const lastPatientLine =
    activeSession?.dialogues
      .filter((d) => d.speaker === 'patient')
      .slice(-1)[0]?.message || '';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
      {/* B. MINIMAL TOP HUD */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveStation('library');
              setSidebarOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-900 backdrop-blur-md border border-slate-700/80 text-white text-xs font-semibold flex items-center gap-2 shadow-lg transition"
          >
            <BookOpen className="w-4 h-4 text-teal-400" />
            <span>Library &amp; Menu</span>
          </button>

          <div className="px-3.5 py-2 rounded-xl bg-slate-950/80 backdrop-blur-md border border-slate-700/80 text-xs flex items-center gap-2.5 shadow-lg">
            <span className="font-bold tracking-wider text-teal-400">MEDCORE</span>
            <span className="text-slate-500">|</span>
            <span className="text-white font-medium">{doctorName}</span>
            <span className="px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 text-[11px] font-semibold">
              Lv.{level} • {totalXp} XP
            </span>
          </div>
        </div>

        {/* Camera & Settings Controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl bg-slate-950/80 backdrop-blur-md border border-slate-700/80">
            {(['consultation', 'examination', 'desk'] as const).map((cam) => (
              <button
                key={cam}
                type="button"
                onClick={() => setCameraFocus(cam)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize flex items-center gap-1 transition ${
                  cameraFocus === cam
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Camera className="w-3 h-3" />
                {cam}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveStation('settings');
              setSidebarOpen(true);
            }}
            className="p-2 rounded-xl bg-slate-950/80 hover:bg-slate-900 backdrop-blur-md border border-slate-700/80 text-slate-300 hover:text-white shadow-lg"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* C. FLOATING PATIENT INFORMATION PANEL (Top-Right under HUD) */}
      <div className="pointer-events-auto self-end w-full max-w-xs space-y-2 my-auto">
        {!activeSession || activeSession.status === 'completed' ? (
          <div className="p-4 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-slate-700/80 shadow-2xl space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Next Patient Arrival
            </div>
            <input
              type="text"
              value={caseTopic}
              onChange={(e) => setCaseTopic(e.target.value)}
              placeholder="Textbook topic (e.g. Beta blockers)"
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleStartCase}
              disabled={isAiGenerating}
              className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition"
            >
              <Play className="w-3.5 h-3.5" />
              {isAiGenerating ? 'Preparing Patient...' : 'Call Next Patient'}
            </button>

            {activeSession?.evaluation && (
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-2 max-h-64 overflow-y-auto">
                <div className="font-bold text-white">
                  Last Case: {activeSession.evaluation.passed ? 'PASSED' : 'NEEDS REVIEW'} (
                  {activeSession.evaluation.score}% • +{activeSession.evaluation.xpAwarded} XP)
                </div>
                {activeSession.evaluation.feedback.map((f, i) => (
                  <div key={i} className="text-[11px] text-slate-300">
                    {f.correct ? '✓' : '✗'} <strong>{f.field}:</strong> {f.expected}
                  </div>
                ))}
                <SourceCitationList citations={activeSession.evaluation.citations} />
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-slate-700/80 shadow-2xl space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white text-sm">
                {activeSession.patientCase.patient.name}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-semibold flex items-center gap-1 ${
                  patienceSeconds <= 5
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-teal-500/20 text-teal-300'
                }`}
              >
                <Clock className="w-3 h-3" />
                {patienceSeconds}s
              </span>
            </div>
            <div className="text-slate-400">
              {activeSession.patientCase.patient.age}y • {activeSession.patientCase.patient.gender} •{' '}
              <span className="text-teal-300">{activeSession.patientCase.caseCode}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-slate-200">
              {activeSession.patientCase.chiefComplaint}
            </div>
            {activeSession.patientCase.revealedSymptoms.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-slate-800">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Discovered Clues
                </div>
                {activeSession.patientCase.revealedSymptoms.map((s) => (
                  <div key={s.id} className="text-[11px] text-emerald-300">
                    • {s.symptom}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* D. BOTTOM CONSULTATION INTERFACE */}
      <div className="pointer-events-auto max-w-4xl w-full mx-auto space-y-2">
        {/* Subtitles */}
        {subtitlesEnabled && (subtitles || lastPatientLine) && (
          <div className="px-4 py-2 rounded-xl bg-slate-950/85 backdrop-blur-md border border-slate-800 text-center text-xs sm:text-sm text-white shadow-lg">
            &ldquo;{subtitles || lastPatientLine}&rdquo;
            {ttsNotice && <div className="text-[10px] text-amber-300 mt-0.5">{ttsNotice}</div>}
          </div>
        )}

        {/* Collapsible Conversation History */}
        {historyOpen && activeSession && (
          <div className="p-3 rounded-2xl bg-slate-950/90 backdrop-blur-xl border border-slate-800 max-h-44 overflow-y-auto space-y-1.5 text-xs">
            {activeSession.dialogues.map((d) => (
              <div key={d.id} className="text-slate-300">
                <strong
                  className={
                    d.speaker === 'student'
                      ? 'text-teal-400'
                      : d.speaker === 'patient'
                      ? 'text-sky-300'
                      : 'text-amber-300'
                  }
                >
                  {d.speaker.toUpperCase()}:
                </strong>{' '}
                {d.message}
              </div>
            ))}
          </div>
        )}

        {/* Collapsible Prescription Mode */}
        {rxOpen && activeSession && activeSession.status === 'active' && (
          <form
            onSubmit={handleSubmitRx}
            className="p-4 rounded-2xl bg-slate-950/92 backdrop-blur-xl border border-teal-500/40 shadow-2xl space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between font-bold text-teal-300">
              <span>PRESCRIPTION &amp; DIAGNOSIS PAD</span>
              <button type="button" onClick={() => setRxOpen(false)} className="text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                required
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Diagnosis / Condition *"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
              <input
                required
                value={drugName}
                onChange={(e) => setDrugName(e.target.value)}
                placeholder="Primary Drug *"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
              <input
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="Dosage & Route"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                value={drugClass}
                onChange={(e) => setDrugClass(e.target.value)}
                placeholder="Drug Class"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
              <input
                required
                value={mechanism}
                onChange={(e) => setMechanism(e.target.value)}
                placeholder="Mechanism of Action *"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
              <input
                required
                value={contraindications}
                onChange={(e) => setContraindications(e.target.value)}
                placeholder="Key Contraindications *"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold"
            >
              Submit Treatment &amp; Evaluate
            </button>
          </form>
        )}

        {/* Main Bottom Action Bar */}
        <div className="p-2.5 rounded-2xl bg-slate-950/88 backdrop-blur-xl border border-slate-700/80 shadow-2xl flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen(!historyOpen)}
            className="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1"
          >
            {historyOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            Log
          </button>

          <button
            type="button"
            onClick={handleVoiceInput}
            className={`p-2.5 rounded-xl border text-xs transition ${
              isStudentSpeaking
                ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Speak to patient"
          >
            {isStudentSpeaking ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <form onSubmit={handleSendQuestion} className="flex-1 flex gap-2 min-w-[180px]">
            <input
              type="text"
              value={inputMsg}
              onChange={(e) => setInputMsg(e.target.value)}
              disabled={!activeSession || activeSession.status !== 'active'}
              placeholder={
                activeSession?.status === 'active'
                  ? 'Ask patient about symptoms, allergies, history...'
                  : 'Call next patient to begin consultation...'
              }
              className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!activeSession || activeSession.status !== 'active' || isAiGenerating}
              className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </form>

          <button
            type="button"
            onClick={() => playPatientVoice(lastPatientLine)}
            disabled={!lastPatientLine || isPatientSpeaking}
            title="Replay patient speech"
            className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-40"
          >
            <Volume2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleExamine}
            disabled={!activeSession || activeSession.status !== 'active'}
            className="px-3 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
          >
            <Stethoscope className="w-3.5 h-3.5" />
            Examine
          </button>

          <button
            type="button"
            onClick={() => setRxOpen(!rxOpen)}
            disabled={!activeSession || activeSession.status !== 'active'}
            className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Prescribe
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStation('progress');
              setSidebarOpen(true);
            }}
            className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white"
            title="Doctor Performance"
          >
            <Activity className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
