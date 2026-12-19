const DIM = 384;

function hashString(str: string, seed = 0): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 384-dimensional hybrid embedding using word unigrams,
 * medical bigrams, and character 4-grams. Works offline and matches
 * the portable 384-dim vector storage in SQLite/Turso.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float32Array(DIM);
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return Array.from(vec);
  }

  const tokens = normalized.split(' ').filter((t) => t.length > 1);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    // Word unigram (weight 2.0)
    const idx1 = hashString(tok, 11) % DIM;
    const sign1 = (hashString(tok, 17) & 1) === 0 ? 1 : -1;
    vec[idx1] += sign1 * 2.0;

    // Word bigram (weight 1.5)
    if (i < tokens.length - 1) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      const idx2 = hashString(bigram, 23) % DIM;
      const sign2 = (hashString(bigram, 29) & 1) === 0 ? 1 : -1;
      vec[idx2] += sign2 * 1.5;
    }

    // Character 4-grams for morphological drug-class matching (e.g., -olol, -pril, -mycin)
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 4; j++) {
        const gram = tok.slice(j, j + 4);
        const idx3 = hashString(gram, 37) % DIM;
        const sign3 = (hashString(gram, 41) & 1) === 0 ? 1 : -1;
        vec[idx3] += sign3 * 0.6;
      }
    }
  }

  // L2 normalize
  let norm = 0;
  for (let i = 0; i < DIM; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm) || 1;
  const result = new Array<number>(DIM);
  for (let i = 0; i < DIM; i++) {
    result[i] = Number((vec[i] / norm).toFixed(6));
  }
  return result;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  // Optional: use OpenAI embeddings projected/truncated to 384 dims if configured
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: text.slice(0, 8000),
          dimensions: 384,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.data?.[0]?.embedding)) {
          return data.data[0].embedding;
        }
      }
    } catch {
      // Fallback to local embedding
    }
  }

  return computeLocalEmbedding(text);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

export function keywordScore(query: string, content: string, chapter = '', section = ''): number {
  const qTerms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
  if (qTerms.length === 0) return 0;

  const haystack = `${chapter} ${section} ${content}`.toLowerCase();
  let matches = 0;
  for (const term of qTerms) {
    if (haystack.includes(term)) {
      matches += 1;
      // Bonus for chapter/section title match
      if (chapter.toLowerCase().includes(term) || section.toLowerCase().includes(term)) {
        matches += 0.5;
      }
    }
  }
  return Math.min(1, matches / qTerms.length);
}
