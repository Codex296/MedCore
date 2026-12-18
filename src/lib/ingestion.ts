import { v4 as uuidv4 } from 'uuid';
import mammoth from 'mammoth';
import type {
  DocumentChunk,
  DocumentPage,
  ExtractedPharmaEntities,
  ProcessingReport,
  TextbookChapter,
  UploadedDocument,
} from '@/types/medcore';
import { generateEmbedding } from './embeddings';
import { readDb, saveRawUploadedFile, writeDb } from './store';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

const COVER_COLORS = [
  '#0f766e',
  '#1d4ed8',
  '#7c3aed',
  '#be123c',
  '#b45309',
  '#0369a1',
  '#047857',
];

const DRUG_SUFFIX_REGEX =
  /\b([A-Z]?[a-z]{3,}(?:olol|pril|sartan|statin|mycin|cillin|azole|prazole|dipine|zepam|zolam|caine|triptan|mab|nib|vir|floxacin|cycline|gliptin|gliflozin|parin|setron|tidine|phylline|conazole|barbital))\b/gi;

const COMMON_MBBS_DRUGS = [
  'atropine', 'adrenaline', 'epinephrine', 'noradrenaline', 'norepinephrine',
  'dopamine', 'dobutamine', 'acetylcholine', 'pilocarpine', 'neostigmine',
  'physostigmine', 'succinylcholine', 'pancuronium', 'morphine', 'fentanyl',
  'naloxone', 'aspirin', 'paracetamol', 'acetaminophen', 'ibuprofen', 'diclofenac',
  'digoxin', 'furosemide', 'hydrochlorothiazide', 'spironolactone', 'mannitol',
  'warfarin', 'heparin', 'enoxaparin', 'clopidogrel', 'streptokinase', 'alteplase',
  'insulin', 'metformin', 'glibenclamide', 'glimepiride', 'levothyroxine',
  'phenytoin', 'carbamazepine', 'valproate', 'valproic acid', 'levetiracetam',
  'lithium', 'haloperidol', 'chlorpromazine', 'risperidone', 'clozapine',
  'fluoxetine', 'sertraline', 'amitriptyline', 'imipramine',
  'isoniazid', 'rifampicin', 'pyrazinamide', 'ethambutol', 'chloroquine',
  'artemisinin', 'metronidazole', 'vancomycin', 'gentamicin', 'amikacin',
  'streptomycin', 'chloramphenicol', 'cotrimoxazole', 'sumatriptan', 'ergotamine',
  'propranolol', 'atenolol', 'metoprolol', 'carvedilol', 'labetalol',
  'nifedipine', 'amlodipine', 'verapamil', 'diltiazem', 'nitroglycerin',
  'isosorbide', 'hydralazine', 'prazosin', 'clonidine', 'methyldopa',
  'salbutamol', 'albuterol', 'ipratropium', 'tiotropium', 'budesonide', 'montelukast',
  'omeprazole', 'pantoprazole', 'ranitidine', 'ondansetron', 'metoclopramide',
  'prednisolone', 'dexamethasone', 'hydrocortisone',
];

export function extractPharmaEntities(text: string): ExtractedPharmaEntities {
  const drugs = new Set<string>();
  const suffixMatches = text.match(DRUG_SUFFIX_REGEX) || [];
  for (const m of suffixMatches) {
    drugs.add(m.toLowerCase());
  }
  const lower = text.toLowerCase();
  for (const d of COMMON_MBBS_DRUGS) {
    if (new RegExp(`\\b${d}\\b`, 'i').test(lower)) {
      drugs.add(d);
    }
  }

  const lines = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 12);

  const pickByKeywords = (keywords: string[]) =>
    lines
      .filter((l) => keywords.some((k) => l.toLowerCase().includes(k)))
      .slice(0, 4);

  const dosages = Array.from(
    new Set(
      (text.match(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|mL|IU|units)(?:\/(?:kg|day|hr|min))?\b/gi) || []).slice(0, 8)
    )
  );

  return {
    drugNames: Array.from(drugs).slice(0, 15),
    mechanisms: pickByKeywords(['mechanism', 'acts by', 'inhibits', 'agonist', 'antagonist', 'blocks', 'binds to']),
    indications: pickByKeywords(['indication', 'used in', 'treatment of', 'indicated for', 'drug of choice', 'first-line']),
    contraindications: pickByKeywords(['contraindicated', 'contraindication', 'avoid in', 'do not use']),
    adverseEffects: pickByKeywords(['adverse effect', 'side effect', 'toxicity', 'adverse reaction', 'causes']),
    interactions: pickByKeywords(['interaction', 'interacts with', 'potentiates', 'synergistic', 'antagonizes']),
    dosages,
    examPoints: pickByKeywords(['exam', 'high-yield', 'high yield', 'drug of choice', 'antidote', 'important', 'note:']),
  };
}

function detectMetadataFromText(fullText: string, fileName: string) {
  const firstPage = fullText.slice(0, 2500);
  const editionMatch = firstPage.match(/(\d+(?:st|nd|rd|th)\s+edition|edition\s+\d+)/i);
  const authorMatch = firstPage.match(/(?:by|author[s]?:?)\s+([A-Z][a-zA-Z.\s,]{3,50})/i);
  const cleanTitle = fileName.replace(/\.(pdf|docx|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
  return {
    inferredTitle: cleanTitle,
    inferredAuthor: authorMatch ? authorMatch[1].trim() : undefined,
    inferredEdition: editionMatch ? editionMatch[1].trim() : undefined,
  };
}

function isChapterHeading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 110) return null;
  if (/^(?:chapter|unit|section)\s+\d+[\s:.-]+.+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^CHAPTER\s+[IVXLC\d]+.*$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{1,2}\.\s+[A-Z][A-Za-z\s,&-]{4,65}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function isSubheading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 85) return null;
  if (/^\d+\.\d+\s+[A-Z].+$/.test(trimmed)) return trimmed;
  if (/^[A-Z][A-Z\s/&-]{4,60}$/.test(trimmed) && !trimmed.includes('.')) {
    return trimmed;
  }
  return null;
}

async function runOcrOnBuffer(buffer: Buffer): Promise<{ text: string; confidence: number } | null> {
  try {
    const Tesseract = await import('tesseract.js');
    const result = await Tesseract.recognize(buffer, 'eng');
    const text = result?.data?.text?.trim() || '';
    const confidence = result?.data?.confidence ?? 0;
    if (text.length > 15) {
      return { text, confidence };
    }
    return null;
  } catch {
    return null;
  }
}

export interface IngestInput {
  fileName: string;
  buffer: Buffer;
  title?: string;
  author?: string;
  edition?: string;
  subject?: string;
  tags?: string[];
}

export async function ingestTextbookDocument(input: IngestInput): Promise<UploadedDocument> {
  const startTime = Date.now();
  const warnings: string[] = [];

  // STEP 1 — FILE VALIDATION
  const extMatch = input.fileName.toLowerCase().match(/\.(pdf|docx|txt)$/);
  if (!extMatch) {
    throw new Error('Unsupported file format. Please upload PDF, DOCX, or TXT files.');
  }
  const fileType = extMatch[1] as 'pdf' | 'docx' | 'txt';

  if (!input.buffer || input.buffer.length === 0) {
    throw new Error('Uploaded file is empty (0 bytes).');
  }
  if (input.buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new Error('File exceeds the 50 MB size limit.');
  }

  const documentId = uuidv4();
  const storagePath = saveRawUploadedFile(documentId, input.fileName, input.buffer);

  // STEP 2 — TEXT EXTRACTION (Preserving page numbers)
  const extractedPages: DocumentPage[] = [];
  let ocrPagesCount = 0;

  if (fileType === 'pdf') {
    const pdfParseModule = await import('pdf-parse');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pdfParse = ((pdfParseModule as any).default || pdfParseModule) as (
      dataBuffer: Buffer,
      options?: { pagerender?: (pageData: unknown) => Promise<string> }
    ) => Promise<{ numpages: number; text: string }>;

    const pageTexts: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pagerender = async (pageData: any) => {
      const textContent = await pageData.getTextContent();
      let lastY: number | undefined;
      let text = '';
      for (const item of textContent.items) {
        if (lastY === item.transform[5] || lastY === undefined) {
          text += item.str + ' ';
        } else {
          text += '\n' + item.str + ' ';
        }
        lastY = item.transform[5];
      }
      pageTexts.push(text.trim());
      return text;
    };

    const parsed = await pdfParse(input.buffer, { pagerender });
    const pages = pageTexts.length > 0 ? pageTexts : parsed.text.split(/\f+/);

    for (let i = 0; i < pages.length; i++) {
      let rawText = (pages[i] || '').trim();
      let extractionMethod: 'pdf_text' | 'ocr' = 'pdf_text';
      let ocrConfidence: number | undefined;

      if (rawText.length < 35) {
        // Attempt OCR fallback for scanned page
        const ocrResult = await runOcrOnBuffer(input.buffer);
        if (ocrResult) {
          rawText = ocrResult.text;
          extractionMethod = 'ocr';
          ocrConfidence = ocrResult.confidence;
          ocrPagesCount += 1;
        } else {
          warnings.push(`Page ${i + 1} had minimal selectable text (scanned/image page).`);
        }
      }

      if (rawText.length > 0) {
        extractedPages.push({
          id: uuidv4(),
          documentId,
          pageNumber: i + 1,
          rawText,
          extractionMethod,
          ocrConfidence,
          hasTables: /\|.+\||\t.+/.test(rawText),
        });
      }
    }
  } else if (fileType === 'docx') {
    const result = await mammoth.extractRawText({ buffer: input.buffer });
    const fullText = result.value.trim();
    const pageSize = 2400;
    const totalPages = Math.max(1, Math.ceil(fullText.length / pageSize));
    for (let i = 0; i < totalPages; i++) {
      const slice = fullText.slice(i * pageSize, (i + 1) * pageSize).trim();
      if (slice) {
        extractedPages.push({
          id: uuidv4(),
          documentId,
          pageNumber: i + 1,
          rawText: slice,
          extractionMethod: 'docx',
          hasTables: /\t/.test(slice),
        });
      }
    }
  } else {
    // TXT
    const fullText = input.buffer.toString('utf-8').trim();
    const explicitPages = fullText.split(/\n---\s*Page\s+\d+\s*---\n/i);
    if (explicitPages.length > 1) {
      explicitPages.forEach((p, idx) => {
        if (p.trim()) {
          extractedPages.push({
            id: uuidv4(),
            documentId,
            pageNumber: idx + 1,
            rawText: p.trim(),
            extractionMethod: 'txt',
            hasTables: /\|.+\|/.test(p),
          });
        }
      });
    } else {
      const pageSize = 2400;
      const totalPages = Math.max(1, Math.ceil(fullText.length / pageSize));
      for (let i = 0; i < totalPages; i++) {
        const slice = fullText.slice(i * pageSize, (i + 1) * pageSize).trim();
        if (slice) {
          extractedPages.push({
            id: uuidv4(),
            documentId,
            pageNumber: i + 1,
            rawText: slice,
            extractionMethod: 'txt',
            hasTables: /\|.+\|/.test(slice),
          });
        }
      }
    }
  }

  const totalChars = extractedPages.reduce((acc, p) => acc + p.rawText.length, 0);
  if (totalChars < 30 || extractedPages.length === 0) {
    throw new Error(
      'Document appears empty or unreadable (no extractable text or OCR text found).'
    );
  }

  const combinedText = extractedPages.map((p) => p.rawText).join('\n');
  const inferred = detectMetadataFromText(combinedText, input.fileName);
  const bookTitle = input.title?.trim() || inferred.inferredTitle;
  const author = input.author?.trim() || inferred.inferredAuthor;
  const edition = input.edition?.trim() || inferred.inferredEdition;
  const subject = input.subject?.trim() || 'Pharmacology';

  // STEP 3 & 4 — DOCUMENT STRUCTURING & SEMANTIC CHUNKING
  const chapters: TextbookChapter[] = [];
  const rawChunks: Array<{
    chapter: string;
    section: string;
    pageStart: number;
    pageEnd: number;
    content: string;
  }> = [];

  let currentChapter = 'Chapter 1: General Pharmacology';
  let currentSection = 'Overview';
  let bufferText = '';
  let bufferPageStart = extractedPages[0].pageNumber;
  let bufferPageEnd = extractedPages[0].pageNumber;

  const flushBuffer = () => {
    const trimmed = bufferText.trim();
    if (trimmed.length >= 60) {
      rawChunks.push({
        chapter: currentChapter,
        section: currentSection,
        pageStart: bufferPageStart,
        pageEnd: bufferPageEnd,
        content: trimmed,
      });
    }
    bufferText = '';
  };

  for (const page of extractedPages) {
    const lines = page.rawText.split('\n');
    for (const line of lines) {
      const chap = isChapterHeading(line);
      if (chap) {
        flushBuffer();
        currentChapter = chap;
        currentSection = 'Overview';
        bufferPageStart = page.pageNumber;
        bufferPageEnd = page.pageNumber;
        if (!chapters.some((c) => c.chapterTitle === chap)) {
          chapters.push({
            id: uuidv4(),
            documentId,
            chapterNumber: chapters.length + 1,
            chapterTitle: chap,
            pageStart: page.pageNumber,
            pageEnd: page.pageNumber,
            keyDrugs: [],
          });
        }
        continue;
      }

      const sub = isSubheading(line);
      if (sub) {
        flushBuffer();
        currentSection = sub;
        bufferPageStart = page.pageNumber;
        bufferPageEnd = page.pageNumber;
        continue;
      }

      if (!bufferText) {
        bufferPageStart = page.pageNumber;
      }
      bufferText += (bufferText ? '\n' : '') + line;
      bufferPageEnd = page.pageNumber;

      if (bufferText.length >= 1100) {
        flushBuffer();
        bufferPageStart = page.pageNumber;
      }
    }

    // Update chapter pageEnd
    if (chapters.length > 0) {
      chapters[chapters.length - 1].pageEnd = page.pageNumber;
    }
  }
  flushBuffer();

  if (chapters.length === 0) {
    chapters.push({
      id: uuidv4(),
      documentId,
      chapterNumber: 1,
      chapterTitle: currentChapter,
      pageStart: 1,
      pageEnd: extractedPages[extractedPages.length - 1].pageNumber,
      keyDrugs: [],
    });
  }

  // STEP 5 & 6 — EMBEDDINGS & ENTITY EXTRACTION
  const chunks: DocumentChunk[] = [];
  const allDrugs = new Set<string>();

  for (const rc of rawChunks) {
    const entities = extractPharmaEntities(rc.content);
    entities.drugNames.forEach((d) => allDrugs.add(d));
    const embedding = await generateEmbedding(
      `${rc.chapter} ${rc.section} ${rc.content}`
    );
    chunks.push({
      id: uuidv4(),
      documentId,
      bookTitle,
      edition,
      chapter: rc.chapter,
      section: rc.section,
      pageStart: rc.pageStart,
      pageEnd: rc.pageEnd,
      content: rc.content,
      subject,
      entities,
      embedding,
    });
  }

  // Populate chapter keyDrugs
  for (const chap of chapters) {
    const chapDrugs = new Set<string>();
    chunks
      .filter((c) => c.chapter === chap.chapterTitle)
      .forEach((c) => c.entities.drugNames.forEach((d) => chapDrugs.add(d)));
    chap.keyDrugs = Array.from(chapDrugs).slice(0, 12);
  }

  // STEP 7 — PROCESSING REPORT
  const processingReport: ProcessingReport = {
    pagesProcessed: extractedPages.length,
    pagesSuccessfullyExtracted: extractedPages.filter((p) => p.rawText.length > 0).length,
    ocrPages: ocrPagesCount,
    chaptersIdentified: chapters.length,
    chunksIndexed: chunks.length,
    warnings,
    extractedDrugsCount: allDrugs.size,
    durationMs: Date.now() - startTime,
  };

  const db = readDb();
  const doc: UploadedDocument = {
    id: documentId,
    title: bookTitle,
    author,
    edition,
    subject,
    tags: input.tags?.length ? input.tags : [subject, 'MBBS'],
    fileName: input.fileName,
    fileType,
    fileSizeBytes: input.buffer.length,
    storagePath,
    processingStatus: 'indexed',
    pageCount: extractedPages.length,
    chapterCount: chapters.length,
    chunkCount: chunks.length,
    processingReport,
    coverColor: COVER_COLORS[db.documents.length % COVER_COLORS.length],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.documents.unshift(doc);
  db.pages.push(...extractedPages);
  db.chapters.push(...chapters);
  db.chunks.push(...chunks);
  writeDb(db);

  return doc;
}
