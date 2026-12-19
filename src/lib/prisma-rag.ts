import { prisma } from './prisma';
import { cosineSimilarity, generateEmbedding, keywordScore } from './embeddings';
import type { ExtractedPharmaEntities, SourceCitation } from '@/types/medcore';

export interface RetrievedChunk {
  id: string;
  textbookId: string;
  bookTitle: string;
  chapter: string;
  section: string;
  pageNumber: number;
  content: string;
  entities: ExtractedPharmaEntities;
  similarity: number;
}

export async function searchTextbookChunks(
  userId: string,
  query: string,
  options?: { textbookId?: string; limit?: number; minScore?: number }
): Promise<RetrievedChunk[]> {
  const limit = options?.limit ?? 6;
  const minScore = options?.minScore ?? 0.14;
  const qVec = await generateEmbedding(query);

  const chunks = await prisma.textbookChunk.findMany({
    where: {
      textbook: { userId },
      ...(options?.textbookId ? { textbookId: options.textbookId } : {}),
    },
    include: { embedding: true },
  });

  const scored: RetrievedChunk[] = chunks.map((c) => {
    let vec: number[] = [];
    try {
      vec = c.embedding ? (JSON.parse(c.embedding.vectorJson) as number[]) : [];
    } catch {
      vec = [];
    }
    const vecSim = vec.length > 0 ? cosineSimilarity(qVec, vec) : 0;
    const kwSim = keywordScore(query, c.content, c.chapter, c.section);
    const similarity = Number((0.62 * vecSim + 0.38 * kwSim).toFixed(4));
    let entities: ExtractedPharmaEntities = {
      drugNames: [],
      mechanisms: [],
      indications: [],
      contraindications: [],
      adverseEffects: [],
      interactions: [],
      dosages: [],
      examPoints: [],
    };
    try {
      entities = { ...entities, ...JSON.parse(c.entities) };
    } catch {
      // ignore parse error
    }

    return {
      id: c.id,
      textbookId: c.textbookId,
      bookTitle: c.bookTitle,
      chapter: c.chapter,
      section: c.section,
      pageNumber: c.pageNumber,
      content: c.content,
      entities,
      similarity,
    };
  });

  return scored
    .filter((c) => c.similarity >= minScore)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

export function toCitations(chunks: RetrievedChunk[]): SourceCitation[] {
  return chunks.map((c) => ({
    documentId: c.textbookId,
    bookTitle: c.bookTitle,
    chapter: c.chapter,
    section: c.section,
    page: c.pageNumber,
    supportingText: c.content.slice(0, 420),
    trustLevel: 'textbook_supported',
  }));
}

export async function callConfiguredLLM(systemPrompt: string, userPrompt: string): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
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
      // fallback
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
      // fallback
    }
  }
  return null;
}

export async function askTextbookTutorPrisma(
  userId: string,
  question: string,
  options?: { textbookId?: string; includeGeneralKnowledge?: boolean }
) {
  const chunks = await searchTextbookChunks(userId, question, {
    textbookId: options?.textbookId,
    limit: 6,
    minScore: 0.14,
  });

  if (chunks.length === 0) {
    let generalKnowledgeFallback: string | undefined;
    if (options?.includeGeneralKnowledge) {
      const llm = await callConfiguredLLM(
        'You are an MBBS pharmacology tutor. The topic was not found in the student uploaded textbooks. Provide a concise general-knowledge summary clearly marked as supplemental.',
        question
      );
      generalKnowledgeFallback =
        llm ||
        `Supplemental General Note (Not in your uploaded textbooks): No matching passage was found for "${question}". Upload the relevant textbook in Textbook Library for verified citations.`;
    }
    return {
      foundInTextbooks: false,
      answer: 'Not found in your uploaded textbooks.',
      citations: [] as SourceCitation[],
      mechanisms: [] as string[],
      examPoints: [] as string[],
      generalKnowledgeFallback,
    };
  }

  const evidence = chunks
    .map((c, idx) => `[Source ${idx + 1}: ${c.bookTitle} | ${c.chapter} | p. ${c.pageNumber}]\n${c.content}`)
    .join('\n\n');

  const llm = await callConfiguredLLM(
    'You are MedCore AI Textbook Tutor. Answer ONLY using the retrieved textbook evidence. Cite [Source N]. Never invent citations or page numbers.',
    `Question: ${question}\n\nEvidence:\n${evidence}`
  );

  const deterministic = chunks
    .slice(0, 3)
    .map((c) => `From ${c.bookTitle} (${c.chapter}, p. ${c.pageNumber}): ${c.content.slice(0, 360)}`)
    .join('\n\n');

  return {
    foundInTextbooks: true,
    answer: llm || deterministic,
    citations: toCitations(chunks),
    mechanisms: Array.from(new Set(chunks.flatMap((c) => c.entities.mechanisms))).slice(0, 4),
    examPoints: Array.from(new Set(chunks.flatMap((c) => c.entities.examPoints))).slice(0, 4),
  };
}
