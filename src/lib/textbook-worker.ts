import mammoth from 'mammoth';
import { prisma } from './prisma';
import { readObjectBuffer } from './object-storage';
import { generateEmbedding } from './embeddings';
import type { ExtractedPharmaEntities } from '@/types/medcore';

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

function extractPharmaEntities(text: string): ExtractedPharmaEntities {
  const drugs = new Set<string>();
  const suffixMatches = text.match(DRUG_SUFFIX_REGEX) || [];
  for (const m of suffixMatches) drugs.add(m.toLowerCase());
  const lower = text.toLowerCase();
  for (const d of COMMON_MBBS_DRUGS) {
    if (new RegExp(`\\b${d}\\b`, 'i').test(lower)) drugs.add(d);
  }
  const lines = text.split(/(?<=[.!?])\s+|\n+/).map((l) => l.trim()).filter((l) => l.length > 12);
  const pick = (kws: string[]) => lines.filter((l) => kws.some((k) => l.toLowerCase().includes(k))).slice(0, 4);
  const dosages = Array.from(new Set((text.match(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|mL|IU|units)(?:\/(?:kg|day|hr|min))?\b/gi) || []).slice(0, 8)));
  return {
    drugNames: Array.from(drugs).slice(0, 15),
    mechanisms: pick(['mechanism', 'acts by', 'inhibits', 'agonist', 'antagonist', 'blocks', 'binds to']),
    indications: pick(['indication', 'used in', 'treatment of', 'indicated for', 'drug of choice', 'first-line']),
    contraindications: pick(['contraindicated', 'contraindication', 'avoid in', 'do not use']),
    adverseEffects: pick(['adverse effect', 'side effect', 'toxicity', 'adverse reaction', 'causes']),
    interactions: pick(['interaction', 'interacts with', 'potentiates', 'synergistic', 'antagonizes']),
    dosages,
    examPoints: pick(['exam', 'high-yield', 'high yield', 'drug of choice', 'antidote', 'important', 'note:']),
  };
}

function isChapterHeading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 110) return null;
  if (/^(?:chapter|unit|section)\s+\d+[\s:.-]+.+$/i.test(trimmed)) return trimmed;
  if (/^CHAPTER\s+[IVXLC\d]+.*$/i.test(trimmed)) return trimmed;
  if (/^\d{1,2}\.\s+[A-Z][A-Za-z\s,&-]{4,65}$/.test(trimmed)) return trimmed;
  return null;
}

function isSubheading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 85) return null;
  if (/^\d+\.\d+\s+[A-Z].+$/.test(trimmed)) return trimmed;
  if (/^[A-Z][A-Z\s/&-]{4,60}$/.test(trimmed) && !trimmed.includes('.')) return trimmed;
  return null;
}

async function runOcrFallback(buffer: Buffer): Promise<string | null> {
  try {
    const Tesseract = await import('tesseract.js');
    const res = await Tesseract.recognize(buffer, 'eng');
    const text = res?.data?.text?.trim() || '';
    return text.length > 20 ? text : null;
  } catch {
    return null;
  }
}

export async function processTextbookJob(jobId: string): Promise<void> {
  const job = await prisma.textbookProcessingJob.findUnique({
    where: { id: jobId },
    include: { textbook: { include: { files: true } } },
  });
  if (!job || !job.textbook) return;

  const textbook = job.textbook;
  const file = textbook.files[0];
  if (!file) {
    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: { status: 'failed', errorMessage: 'No textbook file attached to job' },
    });
    return;
  }

  try {
    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: {
        status: 'running',
        progressPct: 10,
        currentStage: 'Reading file from persistent object storage',
        attempts: { increment: 1 },
        errorMessage: null,
      },
    });

    await prisma.textbook.update({
      where: { id: textbook.id },
      data: { processingStatus: 'processing', errorMessage: null },
    });

    const buffer = await readObjectBuffer(file.storageKey, file.storageType);
    const warnings: string[] = [];
    const pageTexts: Array<{ pageNumber: number; text: string; isOcr: boolean }> = [];
    let ocrPagesCount = 0;

    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: { progressPct: 30, currentStage: `Extracting text (${file.fileType.toUpperCase()})` },
    });

    if (file.fileType === 'pdf') {
      const pdfParseModule = await import('pdf-parse');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfParse = ((pdfParseModule as any).default || pdfParseModule) as (
        dataBuffer: Buffer,
        options?: { pagerender?: (pageData: unknown) => Promise<string> }
      ) => Promise<{ numpages: number; text: string }>;

      const rawPages: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pagerender = async (pageData: any) => {
        const textContent = await pageData.getTextContent();
        let lastY: number | undefined;
        let text = '';
        for (const item of textContent.items) {
          if (lastY === item.transform[5] || lastY === undefined) text += item.str + ' ';
          else text += '\n' + item.str + ' ';
          lastY = item.transform[5];
        }
        rawPages.push(text.trim());
        return text;
      };

      const parsed = await pdfParse(buffer, { pagerender });
      const pages = rawPages.length > 0 ? rawPages : parsed.text.split(/\f+/);

      for (let i = 0; i < pages.length; i++) {
        let txt = (pages[i] || '').trim();
        let isOcr = false;
        if (txt.length < 35) {
          const ocrText = await runOcrFallback(buffer);
          if (ocrText) {
            txt = ocrText;
            isOcr = true;
            ocrPagesCount += 1;
          } else {
            warnings.push(`Page ${i + 1} had minimal selectable text.`);
          }
        }
        if (txt.length > 0) {
          pageTexts.push({ pageNumber: i + 1, text: txt, isOcr });
        }
      }
    } else if (file.fileType === 'docx') {
      const res = await mammoth.extractRawText({ buffer });
      const full = res.value.trim();
      const pageSize = 2400;
      const total = Math.max(1, Math.ceil(full.length / pageSize));
      for (let i = 0; i < total; i++) {
        const slice = full.slice(i * pageSize, (i + 1) * pageSize).trim();
        if (slice) pageTexts.push({ pageNumber: i + 1, text: slice, isOcr: false });
      }
    } else {
      const full = buffer.toString('utf-8').trim();
      const explicit = full.split(/\n---\s*Page\s+\d+\s*---\n/i);
      if (explicit.length > 1) {
        explicit.forEach((p, idx) => {
          if (p.trim()) pageTexts.push({ pageNumber: idx + 1, text: p.trim(), isOcr: false });
        });
      } else {
        const pageSize = 2400;
        const total = Math.max(1, Math.ceil(full.length / pageSize));
        for (let i = 0; i < total; i++) {
          const slice = full.slice(i * pageSize, (i + 1) * pageSize).trim();
          if (slice) pageTexts.push({ pageNumber: i + 1, text: slice, isOcr: false });
        }
      }
    }

    const totalChars = pageTexts.reduce((a, p) => a + p.text.length, 0);
    if (totalChars < 30 || pageTexts.length === 0) {
      throw new Error('Document appears empty or unreadable (no extractable text or OCR text found).');
    }

    // Clear previous derived data on retry
    await prisma.textbookChunk.deleteMany({ where: { textbookId: textbook.id } });
    await prisma.textbookChapter.deleteMany({ where: { textbookId: textbook.id } });

    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: { progressPct: 55, currentStage: 'Structuring chapters, sections & semantic chunks' },
    });

    let currentChapterTitle = 'Chapter 1: General Pharmacology';
    let currentChapterId: string | null = null;
    let currentSectionTitle = 'Overview';
    let currentSectionId: string | null = null;
    let bufferText = '';
    let bufferPage = pageTexts[0].pageNumber;

    const ensureChapter = async (title: string, pageNum: number) => {
      const count = await prisma.textbookChapter.count({ where: { textbookId: textbook.id } });
      const ch = await prisma.textbookChapter.create({
        data: {
          textbookId: textbook.id,
          chapterNumber: count + 1,
          title,
          pageStart: pageNum,
          pageEnd: pageNum,
        },
      });
      currentChapterId = ch.id;
      currentChapterTitle = title;
      return ch;
    };

    const ensureSection = async (title: string, pageNum: number) => {
      if (!currentChapterId) await ensureChapter(currentChapterTitle, pageNum);
      const sec = await prisma.textbookSection.create({
        data: {
          chapterId: currentChapterId!,
          title,
          pageStart: pageNum,
          pageEnd: pageNum,
        },
      });
      currentSectionId = sec.id;
      currentSectionTitle = title;
      return sec;
    };

    await ensureChapter(currentChapterTitle, pageTexts[0].pageNumber);

    const pendingChunks: Array<{
      chapterId: string | null;
      sectionId: string | null;
      chapter: string;
      section: string;
      pageNumber: number;
      content: string;
    }> = [];

    const flush = () => {
      const trimmed = bufferText.trim();
      if (trimmed.length >= 60) {
        pendingChunks.push({
          chapterId: currentChapterId,
          sectionId: currentSectionId,
          chapter: currentChapterTitle,
          section: currentSectionTitle,
          pageNumber: bufferPage,
          content: trimmed,
        });
      }
      bufferText = '';
    };

    for (const p of pageTexts) {
      const lines = p.text.split('\n');
      for (const line of lines) {
        const chTitle = isChapterHeading(line);
        if (chTitle) {
          flush();
          await ensureChapter(chTitle, p.pageNumber);
          currentSectionId = null;
          currentSectionTitle = 'Overview';
          bufferPage = p.pageNumber;
          continue;
        }
        const subTitle = isSubheading(line);
        if (subTitle) {
          flush();
          await ensureSection(subTitle, p.pageNumber);
          bufferPage = p.pageNumber;
          continue;
        }
        if (!bufferText) bufferPage = p.pageNumber;
        bufferText += (bufferText ? '\n' : '') + line;
        if (bufferText.length >= 1100) {
          flush();
          bufferPage = p.pageNumber;
        }
      }
      if (currentChapterId) {
        await prisma.textbookChapter.update({
          where: { id: currentChapterId },
          data: { pageEnd: p.pageNumber },
        });
      }
    }
    flush();

    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: { progressPct: 75, currentStage: `Generating embeddings for ${pendingChunks.length} chunks` },
    });

    for (const pc of pendingChunks) {
      const entities = extractPharmaEntities(pc.content);
      const vector = await generateEmbedding(`${pc.chapter} ${pc.section} ${pc.content}`);
      const chunk = await prisma.textbookChunk.create({
        data: {
          textbookId: textbook.id,
          chapterId: pc.chapterId,
          sectionId: pc.sectionId,
          bookTitle: textbook.title,
          chapter: pc.chapter,
          section: pc.section,
          pageNumber: pc.pageNumber,
          content: pc.content,
          entities: JSON.stringify(entities),
        },
      });
      await prisma.textbookEmbedding.create({
        data: {
          chunkId: chunk.id,
          vectorJson: JSON.stringify(vector),
        },
      });
    }

    const chapterCount = await prisma.textbookChapter.count({ where: { textbookId: textbook.id } });

    await prisma.textbook.update({
      where: { id: textbook.id },
      data: {
        processingStatus: 'indexed',
        indexingStatus: 'indexed',
        pageCount: pageTexts.length,
        chapterCount,
        chunkCount: pendingChunks.length,
        ocrPagesCount,
      },
    });

    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: {
        status: 'completed',
        progressPct: 100,
        currentStage: 'Indexed and ready for clinical simulation',
        warningsJson: JSON.stringify(warnings),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Textbook processing failed';
    await prisma.textbook.update({
      where: { id: textbook.id },
      data: { processingStatus: 'failed', errorMessage: message },
    });
    await prisma.textbookProcessingJob.update({
      where: { id: jobId },
      data: { status: 'failed', errorMessage: message, currentStage: 'Failed' },
    });
  }
}
