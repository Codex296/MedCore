'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Stethoscope,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useMedCoreStore, type StationMode } from '@/store/useMedCoreStore';

export interface TextbookItem {
  id: string;
  title: string;
  author?: string | null;
  edition?: string | null;
  processingStatus: string;
  indexingStatus: string;
  pageCount: number;
  chapterCount: number;
  chunkCount: number;
  ocrPagesCount: number;
  errorMessage?: string | null;
  createdAt: string;
  files: Array<{ fileName: string; fileSizeBytes: number }>;
  chapters: Array<{ id: string; chapterNumber: number; title: string; pageStart: number; pageEnd: number }>;
  jobs: Array<{ id: string; status: string; progressPct: number; currentStage: string; errorMessage?: string | null }>;
}

interface OverlaySidebarProps {
  textbooks: TextbookItem[];
  onRefreshTextbooks: () => Promise<void>;
  children?: React.ReactNode; // Station workstation content when station !== 'clinic' && !== 'library'
}

export function OverlaySidebar({
  textbooks,
  onRefreshTextbooks,
  children,
}: OverlaySidebarProps) {
  const { sidebarOpen, setSidebarOpen, activeStation, setActiveStation } = useMedCoreStore();

  // Large-file (>50MB) chunked/direct upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const [uploadState, setUploadState] = useState<{
    active: boolean;
    paused: boolean;
    fileName: string;
    pct: number;
    speedMbps: number;
    etaSec: number;
    error: string | null;
  }>({
    active: false,
    paused: false,
    fileName: '',
    pct: 0,
    speedMbps: 0,
    etaSec: 0,
    error: null,
  });

  const [searchQ, setSearchQ] = useState('');
  const [expandedBookId, setExpandedBookId] = useState<string | null>(null);

  // Escape key closes drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
        setActiveStation('clinic');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen, setSidebarOpen, setActiveStation]);

  // Poll processing jobs while any textbook is processing
  useEffect(() => {
    const hasProcessing = textbooks.some(
      (t) => t.processingStatus === 'processing' || t.processingStatus === 'uploading'
    );
    if (!hasProcessing) return;
    const id = setInterval(() => {
      onRefreshTextbooks();
    }, 2000);
    return () => clearInterval(id);
  }, [textbooks, onRefreshTextbooks]);

  async function handleLargeFileUpload(file: File | undefined) {
    if (!file) return;
    pausedRef.current = false;
    abortRef.current = new AbortController();
    setUploadState({
      active: true,
      paused: false,
      fileName: file.name,
      pct: 0,
      speedMbps: 0,
      etaSec: 0,
      error: null,
    });

    try {
      // 1. Request upload session
      const initRes = await fetch('/api/uploads/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          fileSizeBytes: file.size,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok) throw new Error(initData.error || 'Upload init failed');

      const startedAt = Date.now();

      if (initData.uploadMode === 's3_presigned' && initData.presignedUrl) {
        // Direct-to-S3/R2 upload
        const putRes = await fetch(initData.presignedUrl, {
          method: 'PUT',
          body: file,
          signal: abortRef.current.signal,
        });
        if (!putRes.ok) throw new Error('Direct object storage upload failed');
        setUploadState((u) => ({ ...u, pct: 100 }));
      } else {
        // Chunked persistent upload (supports >50MB files without serverless body limits)
        const chunkSize: number = initData.chunkSizeBytes || 2 * 1024 * 1024;
        let offset = 0;

        while (offset < file.size) {
          if (abortRef.current.signal.aborted) {
            throw new Error('Upload cancelled');
          }
          while (pausedRef.current) {
            await new Promise((r) => setTimeout(r, 250));
          }

          const end = Math.min(file.size, offset + chunkSize);
          const slice = file.slice(offset, end);
          const chunkRes = await fetch(initData.chunkEndpoint, {
            method: 'PUT',
            headers: { 'x-offset': String(offset) },
            body: slice,
            signal: abortRef.current.signal,
          });
          if (!chunkRes.ok) throw new Error('Chunk upload failed');

          offset = end;
          const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
          const mbSent = offset / (1024 * 1024);
          const speedMbps = Number((mbSent / elapsedSec).toFixed(2));
          const remainingMb = (file.size - offset) / (1024 * 1024);
          const etaSec = speedMbps > 0 ? Math.round(remainingMb / speedMbps) : 0;
          const pct = Math.round((offset / file.size) * 100);

          setUploadState((u) => ({ ...u, pct, speedMbps, etaSec }));
        }
      }

      // 2. Finalize upload & trigger background extraction/OCR/chunking worker
      await fetch('/api/uploads/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          textbookId: initData.textbookId,
          fileId: initData.fileId,
          jobId: initData.jobId,
        }),
      });

      setUploadState((u) => ({ ...u, active: false, pct: 100 }));
      await onRefreshTextbooks();
    } catch (err) {
      setUploadState((u) => ({
        ...u,
        active: false,
        error: err instanceof Error ? err.message : 'Upload failed',
      }));
    }
  }

  async function handleSeedSample() {
    await fetch('/api/textbooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'seed_sample' }),
    });
    await onRefreshTextbooks();
  }

  async function handleDeleteBook(id: string) {
    await fetch(`/api/textbooks/${id}`, { method: 'DELETE' });
    await onRefreshTextbooks();
  }

  async function handleRetryBook(id: string) {
    await fetch(`/api/textbooks/${id}`, { method: 'POST' });
    await onRefreshTextbooks();
  }

  async function handleRenameBook(id: string, currentTitle: string) {
    const next = window.prompt('Rename textbook:', currentTitle);
    if (!next || !next.trim()) return;
    await fetch(`/api/textbooks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: next.trim() }),
    });
    await onRefreshTextbooks();
  }

  const navItems: Array<{ id: StationMode; label: string; icon: React.ReactNode }> = [
    { id: 'clinic', label: 'Clinic', icon: <Stethoscope className="w-4 h-4" /> },
    { id: 'library', label: 'Textbook Library', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'study', label: 'Study Room', icon: <Brain className="w-4 h-4" /> },
    { id: 'mcq', label: 'MCQ Practice', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'flashcards', label: 'Flashcards', icon: <Layers className="w-4 h-4" /> },
    { id: 'progress', label: 'Progress', icon: <Activity className="w-4 h-4" /> },
    { id: 'profile', label: 'Doctor Profile', icon: <User className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const filteredBooks = textbooks.filter(
    (b) =>
      !searchQ.trim() ||
      b.title.toLowerCase().includes(searchQ.toLowerCase()) ||
      (b.author || '').toLowerCase().includes(searchQ.toLowerCase())
  );

  return (
    <AnimatePresence>
      {sidebarOpen && (
        <>
          {/* Subtle Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              setSidebarOpen(false);
              setActiveStation('clinic');
            }}
            className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px]"
          />

          {/* Overlay Drawer (Left: 360px on desktop, full width on mobile) */}
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="fixed top-0 left-0 bottom-0 z-50 w-full sm:w-[375px] bg-slate-950/92 backdrop-blur-xl border-r border-slate-800/80 shadow-2xl flex flex-col text-slate-100"
          >
            {/* Drawer Header */}
            <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-teal-600 flex items-center justify-center text-xs font-bold">
                  M
                </div>
                <span className="text-sm font-bold tracking-wide">MEDCORE TERMINAL</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setActiveStation('clinic');
                }}
                aria-label="Close sidebar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 8-Item Navigation */}
            <div className="grid grid-cols-2 gap-1.5 p-3 border-b border-slate-800/80">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveStation(item.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition ${
                    activeStation === item.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>

            {/* Library Panel inside Drawer */}
            {activeStation === 'library' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => handleLargeFileUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadState.active}
                    className="flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Textbook (&gt;50MB OK)
                  </button>
                  <button
                    type="button"
                    onClick={handleSeedSample}
                    title="Load Sample Katzung Extract"
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 text-xs font-medium flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Sample
                  </button>
                </div>

                {/* Active Upload Progress */}
                {(uploadState.active || uploadState.error) && (
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium truncate text-white">{uploadState.fileName}</span>
                      <span className="text-teal-400 font-semibold">{uploadState.pct}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-teal-500 transition-all" style={{ width: `${uploadState.pct}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{uploadState.speedMbps} MB/s • ETA {uploadState.etaSec}s</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            pausedRef.current = !pausedRef.current;
                            setUploadState((u) => ({ ...u, paused: pausedRef.current }));
                          }}
                          className="p-1 rounded bg-slate-800 hover:text-white"
                        >
                          {uploadState.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => abortRef.current?.abort()}
                          className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    {uploadState.error && (
                      <div className="text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> {uploadState.error}
                      </div>
                    )}
                  </div>
                )}

                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Search uploaded books..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white"
                  />
                </div>

                {/* Book List */}
                <div className="space-y-2.5">
                  {filteredBooks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
                      <FileText className="w-7 h-7 mx-auto mb-2 text-slate-600" />
                      No textbooks uploaded yet. Upload a PDF/DOCX/TXT or click Sample.
                    </div>
                  ) : (
                    filteredBooks.map((book) => {
                      const job = book.jobs[0];
                      const sizeMb = book.files[0]
                        ? (book.files[0].fileSizeBytes / (1024 * 1024)).toFixed(2)
                        : '0';
                      const isExpanded = expandedBookId === book.id;
                      return (
                        <div
                          key={book.id}
                          className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-semibold text-white">{book.title}</div>
                              <div className="text-[11px] text-slate-400">
                                {book.author || 'Unknown Author'} • {sizeMb} MB • {book.chapterCount} ch
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                book.processingStatus === 'indexed'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : book.processingStatus === 'failed'
                                  ? 'bg-rose-500/15 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {book.processingStatus}
                            </span>
                          </div>

                          {job && job.status === 'running' && (
                            <div className="text-[11px] text-teal-300">
                              {job.currentStage} ({job.progressPct}%)
                            </div>
                          )}

                          {book.errorMessage && (
                            <div className="text-[11px] text-rose-300">{book.errorMessage}</div>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                            <button
                              type="button"
                              onClick={() => setExpandedBookId(isExpanded ? null : book.id)}
                              className="text-[11px] text-teal-400 hover:underline"
                            >
                              {isExpanded ? 'Hide Chapters' : `Chapters (${book.chapters.length})`}
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleRenameBook(book.id, book.title)}
                                className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 hover:text-white"
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRetryBook(book.id)}
                                title="Retry processing"
                                className="p-1 rounded text-slate-400 hover:text-teal-300"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBook(book.id)}
                                title="Delete textbook"
                                className="p-1 rounded text-slate-400 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="pt-2 space-y-1 max-h-40 overflow-y-auto">
                              {book.chapters.map((ch) => (
                                <div
                                  key={ch.id}
                                  className="px-2 py-1 rounded bg-slate-950 text-[11px] text-slate-300 flex justify-between"
                                >
                                  <span className="truncate">{ch.title}</span>
                                  <span className="text-slate-500 shrink-0 ml-2">p.{ch.pageStart}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </motion.aside>

          {/* In-World Hospital Workstation Modal for Study / MCQ / Flashcards / Progress / Profile / Settings */}
          {activeStation !== 'clinic' && activeStation !== 'library' && children && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="fixed top-4 right-4 bottom-4 left-4 sm:left-[395px] z-50 rounded-2xl bg-slate-950/92 backdrop-blur-xl border border-slate-700/80 shadow-2xl overflow-y-auto p-6 text-slate-100"
            >
              {children}
            </motion.div>
          )}
        </>
      )}
    </AnimatePresence>
  );
}
