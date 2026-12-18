'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SearchResultChunk, TextbookChapter, UploadedDocument } from '@/types/medcore';

interface MedicalLibraryProps {
  documents: UploadedDocument[];
  chapters: TextbookChapter[];
  preferredBookId?: string;
  onRefresh: () => Promise<void>;
}

export function MedicalLibrary({
  documents,
  chapters,
  preferredBookId,
  onRefresh,
}: MedicalLibraryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [edition, setEdition] = useState('');
  const [subject, setSubject] = useState('Pharmacology');
  const [tags, setTags] = useState('MBBS, Pharmacology');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultChunk[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<UploadedDocument | null>(null);
  const [reportDoc, setReportDoc] = useState<UploadedDocument | null>(null);

  async function handleFilesUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      Array.from(fileList).forEach((f) => formData.append('files', f));
      if (title.trim()) formData.append('title', title.trim());
      if (author.trim()) formData.append('author', author.trim());
      if (edition.trim()) formData.append('edition', edition.trim());
      formData.append('subject', subject);
      formData.append('tags', tags);

      const res = await fetch('/api/documents', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Upload failed');
      }
      setTitle('');
      setAuthor('');
      setEdition('');
      if (data.document) {
        setReportDoc(data.document);
      }
      await onRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSeedSample() {
    setUploading(true);
    setUploadError(null);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_sample' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load sample textbook');
      if (data.document) setReportDoc(data.document);
      await onRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to load sample');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    if (selectedDoc?.id === id) setSelectedDoc(null);
    await onRefresh();
  }

  async function handleReprocess(id: string) {
    setUploading(true);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: 'POST' });
      const data = await res.json();
      if (data.document) setReportDoc(data.document);
      await onRefresh();
    } finally {
      setUploading(false);
    }
  }

  async function handleSetPreferred(id: string) {
    await fetch('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set_preferred', documentId: id }),
    });
    await onRefresh();
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/documents?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await res.json();
      setSearchResults(data.searchResults || []);
    } finally {
      setSearching(false);
    }
  }

  const docChapters = selectedDoc
    ? chapters.filter((c) => c.documentId === selectedDoc.id)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <BookOpen className="w-6 h-6 text-teal-400" />
            MY MEDICAL LIBRARY
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Upload your MBBS pharmacology textbooks (PDF, scanned PDF with OCR, DOCX, TXT). Every AI answer, flashcard, MCQ, and 3D patient case is grounded in these books.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSeedSample}
          disabled={uploading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/30 text-sm font-medium transition disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          Load Sample Katzung Extract
        </button>
      </div>

      {/* Upload Dropzone & Metadata */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFilesUpload(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`lg:col-span-2 cursor-pointer rounded-2xl border-2 border-dashed p-8 flex flex-col items-center justify-center text-center transition ${
            isDragging
              ? 'border-teal-400 bg-teal-500/10'
              : 'border-slate-700 bg-slate-900/60 hover:border-teal-500/60 hover:bg-slate-900'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt"
            className="hidden"
            onChange={(e) => handleFilesUpload(e.target.files)}
          />
          <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-400 mb-3">
            <Upload className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-white">
            {uploading ? 'Extracting, OCR & Indexing Textbook...' : 'Drop textbooks or study notes here'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md">
            Supports PDF textbooks, scanned PDFs (OCR), DOCX lecture notes, and TXT study guides up to 50 MB. Preserves chapter, section, and page-level metadata.
          </p>
          {uploadError && (
            <div className="mt-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {uploadError}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Optional Book Metadata
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Book Title (e.g. KD Tripathi)"
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Author"
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
            />
            <input
              type="text"
              value={edition}
              onChange={(e) => setEdition(e.target.value)}
              placeholder="Edition (e.g. 8th Ed)"
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
            />
          </div>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
          />
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Tags (comma-separated)"
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
          />
        </div>
      </div>

      {/* Cross-Textbook Semantic & Keyword Search */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search across all uploaded textbooks (e.g., beta blockers contraindications, sumatriptan, atropine)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium transition"
        >
          {searching ? 'Searching...' : 'Search Library'}
        </button>
        {searchResults && (
          <button
            type="button"
            onClick={() => {
              setSearchResults(null);
              setSearchQuery('');
            }}
            className="px-3 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-sm"
          >
            Clear
          </button>
        )}
      </form>

      {searchResults && (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-3">
          <div className="text-sm font-semibold text-white">
            Search Results ({searchResults.length})
          </div>
          {searchResults.length === 0 ? (
            <p className="text-sm text-slate-400">
              No matching passages found in your uploaded textbooks.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {searchResults.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-teal-400">{r.bookTitle}</span>
                    <span className="text-slate-400">
                      p. {r.pageStart} • {(r.similarity * 100).toFixed(0)}% match
                    </span>
                  </div>
                  <div className="text-xs text-slate-300 font-medium">
                    {r.chapter} — {r.section}
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-3">{r.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Document Grid */}
      {documents.length === 0 ? (
        <div className="rounded-2xl bg-slate-900/50 border border-slate-800 p-10 text-center">
          <FileText className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-white">Your Medical Library is Empty</h3>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            Upload your pharmacology PDFs or notes above, or click &ldquo;Load Sample Katzung Extract&rdquo; to explore the full textbook-grounded workflow immediately.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {documents.map((doc) => {
            const isPreferred = preferredBookId === doc.id;
            return (
              <div
                key={doc.id}
                className="rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition overflow-hidden flex flex-col"
              >
                <div
                  className="h-2 w-full"
                  style={{ backgroundColor: doc.coverColor || '#0f766e' }}
                />
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-white leading-snug">
                        {doc.title}
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        {doc.processingStatus}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {doc.author || 'Unknown Author'}
                      {doc.edition ? ` • ${doc.edition}` : ''} • {doc.fileType.toUpperCase()}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {doc.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-md bg-slate-800 text-[11px] text-slate-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-800 text-center">
                    <div>
                      <div className="text-sm font-semibold text-white">{doc.pageCount}</div>
                      <div className="text-[11px] text-slate-400">Pages</div>
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">{doc.chapterCount}</div>
                      <div className="text-[11px] text-slate-400">Chapters</div>
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-teal-400">{doc.chunkCount}</div>
                      <div className="text-[11px] text-slate-400">Chunks</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedDoc(doc)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white flex items-center gap-1"
                      >
                        <Layers className="w-3.5 h-3.5 text-teal-400" />
                        Chapters
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportDoc(doc)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                      >
                        Report
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Set as preferred primary textbook"
                        onClick={() => handleSetPreferred(doc.id)}
                        className={`p-1.5 rounded-lg transition ${
                          isPreferred
                            ? 'text-amber-400 bg-amber-500/15'
                            : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800'
                        }`}
                      >
                        <Star className="w-4 h-4" fill={isPreferred ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        title="Reprocess document"
                        onClick={() => handleReprocess(doc.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-teal-300 hover:bg-slate-800"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete document"
                        onClick={() => handleDelete(doc.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Chapters Drawer Modal */}
      {selectedDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <div>
                <div className="text-xs text-teal-400 font-semibold uppercase">Extracted Chapters</div>
                <h3 className="text-base font-semibold text-white">{selectedDoc.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto space-y-2.5">
              {docChapters.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium text-white">{c.chapterTitle}</div>
                    {c.keyDrugs.length > 0 && (
                      <div className="text-xs text-slate-400 mt-1">
                        Key drugs: {c.keyDrugs.join(', ')}
                      </div>
                    )}
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded bg-slate-800 text-teal-300 shrink-0">
                    pp. {c.pageStart}–{c.pageEnd}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Processing Report Modal (STEP 7) */}
      {reportDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <div>
                <div className="text-xs text-emerald-400 font-semibold uppercase">
                  Ingestion Processing Report
                </div>
                <h3 className="text-base font-semibold text-white">{reportDoc.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReportDoc(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">Pages Processed</div>
                  <div className="text-lg font-bold text-white">
                    {reportDoc.processingReport.pagesProcessed}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">Pages Extracted</div>
                  <div className="text-lg font-bold text-emerald-400">
                    {reportDoc.processingReport.pagesSuccessfullyExtracted}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">OCR Pages</div>
                  <div className="text-lg font-bold text-amber-300">
                    {reportDoc.processingReport.ocrPages}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">Chapters Identified</div>
                  <div className="text-lg font-bold text-white">
                    {reportDoc.processingReport.chaptersIdentified}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">Chunks Indexed</div>
                  <div className="text-lg font-bold text-teal-400">
                    {reportDoc.processingReport.chunksIndexed}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs text-slate-400">Drugs Detected</div>
                  <div className="text-lg font-bold text-sky-400">
                    {reportDoc.processingReport.extractedDrugsCount}
                  </div>
                </div>
              </div>
              {reportDoc.processingReport.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                  <div className="font-semibold">Processing Warnings:</div>
                  {reportDoc.processingReport.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
