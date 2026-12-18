'use client';

import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import type { SourceCitation, SourceTrustLevel } from '@/types/medcore';

const TRUST_BADGE: Record<
  SourceTrustLevel,
  { label: string; classes: string; icon: React.ReactNode }
> = {
  textbook_supported: {
    label: 'Textbook-Supported',
    classes: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  ai_suggestion: {
    label: 'AI Learning Suggestion',
    classes: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: <Sparkles className="w-3.5 h-3.5" />,
  },
  general_knowledge: {
    label: 'General Knowledge (Not in Uploaded Books)',
    classes: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: <Info className="w-3.5 h-3.5" />,
  },
};

export function TrustBadge({ level }: { level: SourceTrustLevel }) {
  const cfg = TRUST_BADGE[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.classes}`}
    >
      {cfg.icon}
      {cfg.label}
    </span>
  );
}

export function SourceCitationList({ citations }: { citations: SourceCitation[] }) {
  const [activeCitation, setActiveCitation] = useState<SourceCitation | null>(null);

  if (!citations || citations.length === 0) return null;

  return (
    <div className="mt-3 space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        Sources ({citations.length})
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {citations.map((cit, idx) => (
          <button
            key={`${cit.documentId}-${cit.page}-${idx}`}
            type="button"
            onClick={() => setActiveCitation(cit)}
            className="text-left p-3 rounded-xl bg-slate-900/80 border border-slate-700/70 hover:border-teal-500/60 hover:bg-slate-800/80 transition group"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{cit.bookTitle}</span>
              </div>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                p. {cit.page}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-300 truncate">
              {cit.edition ? `${cit.edition} • ` : ''}
              {cit.chapter}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <TrustBadge level={cit.trustLevel} />
              <span className="text-[11px] text-teal-400 opacity-0 group-hover:opacity-100 transition">
                View passage →
              </span>
            </div>
          </button>
        ))}
      </div>

      {activeCitation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/60">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                  Textbook Source Passage
                </div>
                <h3 className="text-base font-semibold text-white mt-0.5">
                  {activeCitation.bookTitle}
                  {activeCitation.edition ? ` (${activeCitation.edition})` : ''}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCitation(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700">
                  Chapter: <strong className="text-white">{activeCitation.chapter}</strong>
                </span>
                {activeCitation.section && (
                  <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700">
                    Section: <strong className="text-white">{activeCitation.section}</strong>
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700">
                  Page: <strong className="text-teal-300">{activeCitation.page}</strong>
                </span>
                <TrustBadge level={activeCitation.trustLevel} />
              </div>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap max-h-80 overflow-y-auto">
                {activeCitation.supportingText}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
