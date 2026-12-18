'use client';

import React, { useState } from 'react';
import { Calendar, CheckCircle2, Circle, Flame, RefreshCw, Target } from 'lucide-react';
import type { StudyPlan, TopicPerformance } from '@/types/medcore';

interface StudyPlanViewProps {
  studyPlan: StudyPlan;
  performance: TopicPerformance[];
  onRefresh: () => Promise<void>;
  onLaunchMode: (mode: StudyPlan['items'][number]['mode'], topic: string) => void;
}

export function StudyPlanView({
  studyPlan,
  performance,
  onRefresh,
  onLaunchMode,
}: StudyPlanViewProps) {
  const [mbbsYear, setMbbsYear] = useState(studyPlan.mbbsYear);
  const [examDate, setExamDate] = useState(studyPlan.examDate || '');
  const [dailyMinutes, setDailyMinutes] = useState(studyPlan.dailyMinutes);
  const [priorityText, setPriorityText] = useState(studyPlan.priorityTopics.join(', '));
  const [saving, setSaving] = useState(false);

  async function savePreferences(regenerate: boolean) {
    setSaving(true);
    try {
      await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_study_plan',
          mbbsYear,
          examDate: examDate || undefined,
          dailyMinutes: Number(dailyMinutes) || 60,
          priorityTopics: priorityText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          regenerate,
        }),
      });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function toggleItem(id: string) {
    await fetch('/api/study', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_study_plan', toggleItemId: id }),
    });
    await onRefresh();
  }

  const completedCount = studyPlan.items.filter((i) => i.completed).length;
  const pct =
    studyPlan.items.length > 0
      ? Math.round((completedCount / studyPlan.items.length) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <Target className="w-6 h-6 text-teal-400" />
            PERSONALIZED STUDY PLAN
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Tailored daily pharmacology schedule driven by your MBBS year, exam timeline, and weak-topic performance.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-sm font-semibold flex items-center gap-2">
            <Flame className="w-4 h-4" />
            {studyPlan.streakDays} Day Streak
          </div>
          <div className="px-4 py-2 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-300 text-sm font-semibold">
            {pct}% Today
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Preferences */}
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-400" />
            Student Profile & Goals
          </h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="text-slate-400 block mb-1">MBBS Year</label>
              <select
                value={mbbsYear}
                onChange={(e) => setMbbsYear(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
              >
                <option value="1st Year MBBS">1st Year MBBS</option>
                <option value="2nd Year MBBS">2nd Year MBBS</option>
                <option value="3rd Year MBBS">3rd Year MBBS</option>
                <option value="Final Year MBBS / Internship">Final Year MBBS / Internship</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Exam Date (Optional)</label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Daily Available Study Time (minutes)</label>
              <input
                type="number"
                min={15}
                max={480}
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Priority Topics (comma-separated)</label>
              <textarea
                rows={2}
                value={priorityText}
                onChange={(e) => setPriorityText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => savePreferences(true)}
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              {saving ? 'Updating Plan...' : 'Regenerate Smart Study Plan'}
            </button>
          </div>
        </div>

        {/* Today's Study Plan */}
        <div className="lg:col-span-2 rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">TODAY&apos;S STUDY PLAN</h3>
            <span className="text-xs text-slate-400">
              {completedCount} of {studyPlan.items.length} completed
            </span>
          </div>
          <div className="space-y-3">
            {studyPlan.items.map((item) => (
              <div
                key={item.id}
                className={`p-4 rounded-xl border flex items-center justify-between gap-4 transition ${
                  item.completed
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-slate-950 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    className="text-teal-400 hover:text-teal-300"
                  >
                    {item.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-500" />
                    )}
                  </button>
                  <div>
                    <div
                      className={`text-sm font-medium ${
                        item.completed ? 'line-through text-slate-400' : 'text-white'
                      }`}
                    >
                      {item.durationMinutes} minutes: {item.activity}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">Topic: {item.topic}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onLaunchMode(item.mode, item.topic)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-teal-600 text-xs text-white font-medium transition shrink-0"
                >
                  Start →
                </button>
              </div>
            ))}
          </div>

          {performance.length > 0 && (
            <div className="pt-3 border-t border-slate-800 text-xs text-slate-400">
              Weakest area detected:{' '}
              <strong className="text-amber-300">
                {[...performance].sort((a, b) => a.accuracy - b.accuracy)[0]?.topic}
              </strong>{' '}
              — prioritized in your next revision cycle.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
