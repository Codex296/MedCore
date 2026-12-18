import { v4 as uuidv4 } from 'uuid';
import type {
  DocumentChunk,
  Flashcard,
  McqQuestion,
  McqType,
  PatientCase,
  SearchResultChunk,
  SourceCitation,
} from '@/types/medcore';
import { readDb, searchChunksHybrid, writeDb } from './store';

export interface TutorResponse {
  foundInTextbooks: boolean;
  answer: string;
  sections: {
    explanation: string;
    mechanisms: string[];
    examPoints: string[];
    adverseEffects: string[];
    contraindications: string[];
    memoryAid?: string;
    tableRows?: Array<{ drug: string; classOrMoa: string; keyUseOrAdverse: string }>;
  };
  citations: SourceCitation[];
  disagreement?: {
    detected: boolean;
    summary: string;
    sources: Array<{ bookTitle: string; excerpt: string; page: number }>;
  };
  generalKnowledgeFallback?: string;
}

async function callOptionalLLM(systemPrompt: string, userPrompt: string): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.choices?.[0]?.message?.content || null;
      }
    } catch {
      // Fall back to deterministic synthesis
    }
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
            generationConfig: { temperature: 0.2 },
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
      }
    } catch {
      // Fall back to deterministic synthesis
    }
  }

  return null;
}

function chunksToCitations(chunks: DocumentChunk[]): SourceCitation[] {
  return chunks.map((c) => ({
    documentId: c.documentId,
    bookTitle: c.bookTitle,
    edition: c.edition,
    chapter: c.chapter,
    section: c.section,
    page: c.pageStart,
    pageEnd: c.pageEnd,
    supportingText: c.content.slice(0, 420),
    trustLevel: 'textbook_supported',
  }));
}

function detectDisagreement(chunks: SearchResultChunk[]) {
  const byBook = new Map<string, SearchResultChunk[]>();
  for (const c of chunks) {
    const arr = byBook.get(c.bookTitle) || [];
    arr.push(c);
    byBook.set(c.bookTitle, arr);
  }
  if (byBook.size < 2) return undefined;

  const books = Array.from(byBook.entries());
  const firstBook = books[0];
  const secondBook = books[1];

  const firstDrugs = new Set(firstBook[1].flatMap((c) => c.entities.drugNames));
  const secondDrugs = new Set(secondBook[1].flatMap((c) => c.entities.drugNames));
  const onlyInFirst = Array.from(firstDrugs).filter((d) => !secondDrugs.has(d));
  const onlyInSecond = Array.from(secondDrugs).filter((d) => !firstDrugs.has(d));

  const hasDosageDiff =
    firstBook[1].some((c) => c.entities.dosages.length > 0) &&
    secondBook[1].some((c) => c.entities.dosages.length > 0) &&
    firstBook[1][0].entities.dosages[0] !== secondBook[1][0].entities.dosages[0];

  if (onlyInFirst.length > 0 || onlyInSecond.length > 0 || hasDosageDiff) {
    return {
      detected: true,
      summary: `Multiple uploaded textbooks cover this topic with differing emphasis or regimens (${firstBook[0]} vs ${secondBook[0]}). Both sources are shown below; you can select your preferred primary textbook in My Medical Library.`,
      sources: [
        {
          bookTitle: firstBook[0],
          excerpt: firstBook[1][0].content.slice(0, 220),
          page: firstBook[1][0].pageStart,
        },
        {
          bookTitle: secondBook[0],
          excerpt: secondBook[1][0].content.slice(0, 220),
          page: secondBook[1][0].pageStart,
        },
      ],
    };
  }
  return undefined;
}

export async function askTextbookTutor(
  question: string,
  options?: { documentId?: string; includeGeneralKnowledge?: boolean }
): Promise<TutorResponse> {
  const db = readDb();
  const chunks = await searchChunksHybrid(question, {
    documentId: options?.documentId,
    limit: 6,
    minScore: 0.16,
  });

  if (chunks.length === 0) {
    let generalKnowledgeFallback: string | undefined;
    if (options?.includeGeneralKnowledge) {
      const llm = await callOptionalLLM(
        'You are an MBBS pharmacology tutor. The user asked a question not found in their uploaded textbooks. Provide a concise, accurate general-knowledge explanation clearly marked as NOT from their uploaded books.',
        question
      );
      generalKnowledgeFallback =
        llm ||
        `General Pharmacology Note (Not from your uploaded textbooks): No matching passage was indexed in your library for "${question}". Upload the relevant pharmacology textbook chapter in My Medical Library for source-grounded citations.`;
    }

    return {
      foundInTextbooks: false,
      answer: 'Not found in your uploaded textbooks.',
      sections: {
        explanation:
          'Not found in your uploaded textbooks. Please upload the relevant pharmacology textbook or notes in My Medical Library, or verify the spelling of the drug/topic.',
        mechanisms: [],
        examPoints: [],
        adverseEffects: [],
        contraindications: [],
      },
      citations: [],
      generalKnowledgeFallback,
    };
  }

  // Prioritize preferred book if set
  const orderedChunks = [...chunks].sort((a, b) => {
    if (db.preferredBookId) {
      if (a.documentId === db.preferredBookId && b.documentId !== db.preferredBookId) return -1;
      if (b.documentId === db.preferredBookId && a.documentId !== db.preferredBookId) return 1;
    }
    return b.similarity - a.similarity;
  });

  const citations = chunksToCitations(orderedChunks);
  const disagreement = detectDisagreement(orderedChunks);

  const mechanisms = Array.from(
    new Set(orderedChunks.flatMap((c) => c.entities.mechanisms))
  ).slice(0, 5);
  const examPoints = Array.from(
    new Set(orderedChunks.flatMap((c) => c.entities.examPoints))
  ).slice(0, 5);
  const adverseEffects = Array.from(
    new Set(orderedChunks.flatMap((c) => c.entities.adverseEffects))
  ).slice(0, 5);
  const contraindications = Array.from(
    new Set(orderedChunks.flatMap((c) => c.entities.contraindications))
  ).slice(0, 5);

  const evidenceContext = orderedChunks
    .map(
      (c, idx) =>
        `[Source ${idx + 1}: ${c.bookTitle} | ${c.chapter} | Page ${c.pageStart}]\n${c.content}`
    )
    .join('\n\n');

  const llmAnswer = await callOptionalLLM(
    `You are MedCore AI Textbook Tutor. GOLDEN RULE: Answer ONLY using the provided textbook excerpts. Never invent facts, book titles, chapters, or page numbers. Cite [Source N] inline. If a detail is not in the excerpts, say it is not specified in the uploaded text.`,
    `Question: ${question}\n\nRetrieved Textbook Evidence:\n${evidenceContext}`
  );

  const deterministicExplanation = orderedChunks
    .slice(0, 3)
    .map(
      (c) =>
        `From ${c.bookTitle} (${c.chapter}, p. ${c.pageStart}): ${c.content.slice(0, 380).trim()}${c.content.length > 380 ? '...' : ''}`
    )
    .join('\n\n');

  const drugs = Array.from(new Set(orderedChunks.flatMap((c) => c.entities.drugNames))).slice(0, 5);
  const tableRows = drugs.map((d) => {
    const relevantChunk = orderedChunks.find((c) => c.entities.drugNames.includes(d)) || orderedChunks[0];
    return {
      drug: d.charAt(0).toUpperCase() + d.slice(1),
      classOrMoa: relevantChunk.entities.mechanisms[0]?.slice(0, 90) || relevantChunk.section,
      keyUseOrAdverse:
        relevantChunk.entities.adverseEffects[0]?.slice(0, 90) ||
        relevantChunk.entities.indications[0]?.slice(0, 90) ||
        `See ${relevantChunk.bookTitle} p. ${relevantChunk.pageStart}`,
    };
  });

  return {
    foundInTextbooks: true,
    answer: llmAnswer || deterministicExplanation,
    sections: {
      explanation: llmAnswer || deterministicExplanation,
      mechanisms,
      examPoints,
      adverseEffects,
      contraindications,
      memoryAid:
        drugs.length > 0
          ? `Key drugs in retrieved passage: ${drugs.map((d) => d.toUpperCase()).join(' • ')}`
          : undefined,
      tableRows: tableRows.length > 0 ? tableRows : undefined,
    },
    citations,
    disagreement,
  };
}

export async function generateFlashcardsFromTextbooks(
  topicOrQuery: string,
  count = 6,
  documentId?: string
): Promise<Flashcard[]> {
  const db = readDb();
  const chunks = await searchChunksHybrid(topicOrQuery || 'pharmacology mechanism', {
    documentId,
    limit: Math.max(count, 6),
    minScore: 0.05,
  });

  const pool = chunks.length > 0 ? chunks : db.chunks.slice(0, count);
  if (pool.length === 0) return [];

  const deckId = uuidv4();
  const deckTitle = topicOrQuery ? `${topicOrQuery} Deck` : 'Textbook Pharmacology Deck';
  db.decks.unshift({
    id: deckId,
    documentId,
    title: deckTitle,
    topic: topicOrQuery || 'General Pharmacology',
    createdAt: new Date().toISOString(),
  });

  const cards: Flashcard[] = [];
  for (let i = 0; i < Math.min(count, pool.length * 2); i++) {
    const chunk = pool[i % pool.length];
    const drug = chunk.entities.drugNames[i % Math.max(1, chunk.entities.drugNames.length)];
    const moa = chunk.entities.mechanisms[0];
    const ae = chunk.entities.adverseEffects[0];
    const ci = chunk.entities.contraindications[0];

    let front = '';
    let back = '';

    if (drug && moa && i % 3 === 0) {
      front = `What is the mechanism of action of ${drug}?`;
      back = moa;
    } else if (drug && ae && i % 3 === 1) {
      front = `List key adverse effects of ${drug} documented in ${chunk.bookTitle}.`;
      back = ae;
    } else if (drug && ci) {
      front = `What is an important contraindication for ${drug}?`;
      back = ci;
    } else {
      const sentences = chunk.content.split(/(?<=[.!?])\s+/).filter((s) => s.length > 25);
      front = `Summarize key pharmacology concept from ${chunk.chapter} (${chunk.section}):`;
      back = sentences.slice(0, 2).join(' ') || chunk.content.slice(0, 220);
    }

    const card: Flashcard = {
      id: uuidv4(),
      deckId,
      front,
      back,
      topic: topicOrQuery || chunk.chapter,
      difficulty: i % 3 === 0 ? 'easy' : i % 3 === 1 ? 'medium' : 'hard',
      sourceCitation: {
        documentId: chunk.documentId,
        bookTitle: chunk.bookTitle,
        edition: chunk.edition,
        chapter: chunk.chapter,
        section: chunk.section,
        page: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        supportingText: chunk.content.slice(0, 320),
        trustLevel: 'textbook_supported',
      },
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewAt: new Date().toISOString(),
    };
    cards.push(card);
  }

  db.flashcards.unshift(...cards);
  writeDb(db);
  return cards;
}

export async function generateMcqsFromTextbooks(options: {
  topic?: string;
  documentId?: string;
  chapter?: string;
  count: number;
  questionType?: McqType;
}): Promise<McqQuestion[]> {
  const db = readDb();
  const query = options.topic || options.chapter || 'pharmacology drug mechanism';
  let chunks: DocumentChunk[] = await searchChunksHybrid(query, {
    documentId: options.documentId,
    limit: Math.max(options.count, 8),
    minScore: 0.05,
  });

  if (options.chapter && chunks.length === 0) {
    chunks = db.chunks.filter((c) =>
      c.chapter.toLowerCase().includes(options.chapter!.toLowerCase())
    );
  }
  if (chunks.length === 0) {
    chunks = db.chunks.slice(0, 10);
  }
  if (chunks.length === 0) return [];

  const allDrugs = Array.from(
    new Set(db.chunks.flatMap((c) => c.entities.drugNames))
  );
  const fallbackDistractors = ['Atropine', 'Propranolol', 'Furosemide', 'Metformin', 'Morphine', 'Warfarin'];

  const generated: McqQuestion[] = [];
  for (let i = 0; i < options.count; i++) {
    const chunk = chunks[i % chunks.length];
    const targetDrug = chunk.entities.drugNames[0] || 'the primary agent';
    const capitalizedDrug = targetDrug.charAt(0).toUpperCase() + targetDrug.slice(1);
    const moa = chunk.entities.mechanisms[0] || chunk.content.split(/(?<=[.!?])\s+/)[0] || chunk.content.slice(0, 180);
    const ae = chunk.entities.adverseEffects[0];
    const ci = chunk.entities.contraindications[0];

    const qType: McqType =
      options.questionType ||
      (['single_best', 'clinical_scenario', 'assertion_reason', 'multiple_choice'][i % 4] as McqType);

    const distractors = allDrugs
      .filter((d) => d.toLowerCase() !== targetDrug.toLowerCase())
      .map((d) => d.charAt(0).toUpperCase() + d.slice(1));
    while (distractors.length < 3) {
      const fb = fallbackDistractors[distractors.length % fallbackDistractors.length];
      if (fb.toLowerCase() !== targetDrug.toLowerCase()) distractors.push(fb);
      else distractors.push('Digoxin');
    }

    let questionText = '';
    let optionTexts: string[] = [];
    let correctId = 'A';
    let explanation = '';

    if (qType === 'clinical_scenario') {
      questionText = `A patient presents with a condition discussed in ${chunk.chapter}. Based on your uploaded textbook (${chunk.bookTitle}, p. ${chunk.pageStart}), which drug is most appropriate given: "${moa.slice(0, 140)}"?`;
      optionTexts = [capitalizedDrug, distractors[0], distractors[1], distractors[2]];
      explanation = `${capitalizedDrug} is supported by ${chunk.bookTitle} (${chunk.chapter}, p. ${chunk.pageStart}): ${moa}`;
    } else if (qType === 'assertion_reason') {
      questionText = `Assertion (A): ${capitalizedDrug} is used in ${chunk.section}.\nReason (R): ${moa.slice(0, 150)}`;
      optionTexts = [
        'Both A and R are true, and R is the correct explanation of A',
        'Both A and R are true, but R is NOT the correct explanation of A',
        'A is true, but R is false',
        'A is false, but R is true',
      ];
      explanation = `Verified in ${chunk.bookTitle}, ${chunk.chapter}, p. ${chunk.pageStart}.`;
    } else if (ae && i % 2 === 1) {
      questionText = `Which adverse effect or precaution is associated with ${capitalizedDrug} according to ${chunk.bookTitle}?`;
      optionTexts = [
        ae.slice(0, 120),
        'Isolated benign hyperpigmentation only',
        'Complete absence of systemic effects',
        'Immediate reversal of all renal clearance',
      ];
      explanation = `Documented in ${chunk.bookTitle} (${chunk.chapter}, p. ${chunk.pageStart}): ${ae}`;
    } else {
      questionText = `According to ${chunk.bookTitle} (${chunk.chapter}, p. ${chunk.pageStart}), what is the key pharmacological action of ${capitalizedDrug}?`;
      optionTexts = [
        moa.slice(0, 130),
        ci ? `Contraindication confused as action: ${ci.slice(0, 90)}` : 'Irreversible DNA alkylation at all doses',
        'Purely osmotic diuresis in the collecting duct',
        'Direct inhibition of bacterial 30S ribosomal subunit',
      ];
      explanation = `Textbook evidence (${chunk.bookTitle}, p. ${chunk.pageStart}): ${moa}`;
    }

    // Deterministic rotation of correct option so A isn't always right
    const shift = i % 4;
    const rotated = optionTexts.map((_, idx) => optionTexts[(idx - shift + 4) % 4]);
    const letters = ['A', 'B', 'C', 'D'];
    correctId = letters[shift];

    const mcq: McqQuestion = {
      id: uuidv4(),
      documentId: chunk.documentId,
      topic: options.topic || chunk.chapter,
      chapter: chunk.chapter,
      questionType: qType,
      difficulty: i % 3 === 0 ? 'easy' : i % 3 === 1 ? 'medium' : 'hard',
      question: questionText,
      options: letters.map((id, idx) => ({ id, text: rotated[idx] })),
      correctAnswer: correctId,
      explanation,
      incorrectExplanations: Object.fromEntries(
        letters
          .filter((l) => l !== correctId)
          .map((l) => [l, `Incorrect based on ${chunk.bookTitle} (p. ${chunk.pageStart}).`])
      ),
      sourceCitation: {
        documentId: chunk.documentId,
        bookTitle: chunk.bookTitle,
        edition: chunk.edition,
        chapter: chunk.chapter,
        section: chunk.section,
        page: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        supportingText: chunk.content.slice(0, 320),
        trustLevel: 'textbook_supported',
      },
    };
    generated.push(mcq);
  }

  db.mcqs.unshift(...generated);
  writeDb(db);
  return generated;
}

export async function generatePatientCaseFromTextbooks(
  topic: string,
  difficulty: 'easy' | 'medium' | 'hard' = 'medium'
): Promise<PatientCase | null> {
  const db = readDb();
  const chunks = await searchChunksHybrid(topic, { limit: 4, minScore: 0.08 });
  const pool: DocumentChunk[] = chunks.length > 0 ? chunks : db.chunks.slice(0, 3);
  if (pool.length === 0) return null;

  const primary = pool[0];
  const drug = primary.entities.drugNames[0] || 'First-line agent';
  const capDrug = drug.charAt(0).toUpperCase() + drug.slice(1);
  const moa = primary.entities.mechanisms[0] || primary.content.slice(0, 180);
  const ci = primary.entities.contraindications.slice(0, 3);
  const ae = primary.entities.adverseEffects.slice(0, 3);
  const interactions = primary.entities.interactions.slice(0, 2);
  const dosage = primary.entities.dosages[0];
  const examTip = primary.entities.examPoints[0];

  const caseNumber = String(db.cases.length + 1).padStart(3, '0');
  const patientNames = ['Aarav Sharma', 'Priya Nair', 'Rohan Mehta', 'Ananya Iyer', 'Vikram Patel'];
  const name = patientNames[db.cases.length % patientNames.length];

  const newCase: PatientCase = {
    caseId: `MC_${caseNumber}`,
    topic: topic || primary.chapter,
    difficulty,
    patient: {
      name,
      age: 28 + ((db.cases.length * 7) % 38),
      sex: db.cases.length % 2 === 0 ? 'Male' : 'Female',
      chiefComplaint: `Clinical presentation requiring ${topic || primary.section} management`,
      history: `Patient presents with symptoms aligned with ${primary.chapter} (${primary.section}). Textbook context: ${primary.content.slice(0, 240)}...`,
      vitals: {
        bp: '132/84 mmHg',
        hr: '88 bpm',
        rr: '18 /min',
        temp: '98.6 °F',
        spo2: '98%',
      },
      allergies: 'No known drug allergies',
    },
    expectedAnswer: {
      drug: capDrug,
      drugClass: primary.section || primary.chapter,
      mechanism: moa,
      contraindications: ci.length > 0 ? ci : [`Hypersensitivity to ${capDrug}`],
      adverseEffects: ae.length > 0 ? ae : ['Monitor for dose-dependent toxicity per textbook'],
      interactions,
      dosageAndRoute: dosage || 'Standard textbook regimen',
      examTip: examTip || `Review ${primary.chapter} in ${primary.bookTitle} (p. ${primary.pageStart}).`,
    },
    acceptableAlternatives: primary.entities.drugNames
      .slice(1, 3)
      .map((d) => d.charAt(0).toUpperCase() + d.slice(1)),
    sourceEvidence: chunksToCitations(pool),
    verificationStatus: 'pending_review',
    createdAt: new Date().toISOString(),
  };

  db.cases.unshift(newCase);
  writeDb(db);
  return newCase;
}

export async function evaluateActiveRecall(topic: string, studentAnswer: string) {
  const chunks = await searchChunksHybrid(topic, { limit: 4, minScore: 0.08 });
  if (chunks.length === 0) {
    return {
      foundInTextbooks: false,
      score: 0,
      recalledConcepts: [],
      missingConcepts: [],
      incorrectConcepts: [],
      citations: [],
    };
  }

  const keyStatements = Array.from(
    new Set([
      ...chunks.flatMap((c) => c.entities.mechanisms),
      ...chunks.flatMap((c) => c.entities.indications),
      ...chunks.flatMap((c) => c.entities.adverseEffects),
      ...chunks.flatMap((c) => c.entities.contraindications),
      ...chunks.flatMap((c) => c.entities.drugNames.map((d) => `Drug: ${d}`)),
    ])
  ).slice(0, 8);

  const studentLower = studentAnswer.toLowerCase();
  const recalledConcepts: string[] = [];
  const missingConcepts: string[] = [];

  for (const concept of keyStatements) {
    const words = concept
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const matchedWords = words.filter((w) => studentLower.includes(w));
    const ratio = words.length > 0 ? matchedWords.length / words.length : 0;
    if (ratio >= 0.35 || (words.length <= 2 && matchedWords.length >= 1)) {
      recalledConcepts.push(concept);
    } else {
      missingConcepts.push(concept);
    }
  }

  const total = Math.max(1, keyStatements.length);
  const score = Math.round((recalledConcepts.length / total) * 100);

  return {
    foundInTextbooks: true,
    score,
    recalledConcepts,
    missingConcepts,
    incorrectConcepts: [] as string[],
    citations: chunksToCitations(chunks),
  };
}
