import { GoogleGenAI } from '@google/genai';
import type {
  EmbeddingMethod,
  ResolvedProvider,
  RetrievedSource,
} from '../src/types/rag.ts';

const DEFAULT_SARVAM_URL = 'https://api.sarvam.ai/v2/chat/completions';
const DEFAULT_SARVAM_MODEL = 'sarvam-105b';
const GEMINI_EMBED_MODEL = 'gemini-embedding-2';

export class ProviderConfigError extends Error {
  code: string;
  statusCode: number;

  constructor(message: string, code = 'PROVIDER_NOT_CONFIGURED', statusCode = 503) {
    super(message);
    this.name = 'ProviderConfigError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function getSarvamKey(): string {
  return (process.env.SARVAM_API_KEY ?? '').trim();
}

function getGeminiKey(): string {
  return (process.env.GEMINI_API_KEY ?? '').trim();
}

function getSarvamModel(): string {
  return (process.env.SARVAM_MODEL ?? DEFAULT_SARVAM_MODEL).trim() || DEFAULT_SARVAM_MODEL;
}

function getValidatedSarvamUrl(): { url: string; host: string } {
  const raw = (process.env.SARVAM_API_URL ?? DEFAULT_SARVAM_URL).trim() || DEFAULT_SARVAM_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') {
      throw new Error('Only HTTPS endpoints are permitted');
    }
    const hostname = parsed.hostname.toLowerCase();
    // Guard against SSRF to loopback/private/link-local addresses
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname.startsWith('169.254.') ||
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)
    ) {
      return { url: DEFAULT_SARVAM_URL, host: new URL(DEFAULT_SARVAM_URL).hostname };
    }
    return { url: parsed.toString(), host: parsed.hostname };
  } catch {
    return { url: DEFAULT_SARVAM_URL, host: new URL(DEFAULT_SARVAM_URL).hostname };
  }
}

export function scrubSecrets(message: string): string {
  let clean = message || 'An unexpected provider error occurred.';
  const secrets = [getSarvamKey(), getGeminiKey()].filter((s) => s.length >= 6);
  for (const secret of secrets) {
    clean = clean.split(secret).join('[REDACTED]');
  }
  // Scrub accidental key-like patterns
  clean = clean
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{12,}/g, '[REDACTED]')
    .replace(/(api-subscription-key|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1: [REDACTED]');
  return clean.slice(0, 360);
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKeyRef = '';

function getGeminiClient(): GoogleGenAI | null {
  const key = getGeminiKey();
  if (!key) return null;
  if (cachedGeminiClient && cachedGeminiKeyRef === key) return cachedGeminiClient;
  cachedGeminiClient = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  cachedGeminiKeyRef = key;
  return cachedGeminiClient;
}

export function getProviderConfiguration() {
  const sarvamConfigured = getSarvamKey().length > 0;
  const geminiConfigured = getGeminiKey().length > 0;
  const { host: sarvamHost } = getValidatedSarvamUrl();

  return {
    sarvam: {
      configured: sarvamConfigured,
      model: getSarvamModel(),
      endpointHost: sarvamHost,
    },
    gemini: {
      configured: geminiConfigured,
      embeddingModel: GEMINI_EMBED_MODEL,
    },
  };
}

export async function generateEmbeddings(
  texts: string[]
): Promise<{ embeddings: Array<number[] | undefined>; method: EmbeddingMethod }> {
  if (texts.length === 0) return { embeddings: [], method: 'lexical-tfidf' };
  const ai = getGeminiClient();
  if (!ai) {
    return { embeddings: texts.map(() => undefined), method: 'lexical-tfidf' };
  }

  // Very large documents (>100 chunks) use instant lexical TF-IDF to avoid gateway timeouts
  if (texts.length > 100) {
    return { embeddings: texts.map(() => undefined), method: 'lexical-tfidf' };
  }

  const concurrency = 8;
  const allEmbeddings: Array<number[] | undefined> = new Array(texts.length).fill(undefined);
  let producedAny = false;

  try {
    for (let i = 0; i < texts.length; i += concurrency) {
      const slice = texts.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        slice.map(async (text) => {
          const res = await ai.models.embedContent({
            model: GEMINI_EMBED_MODEL,
            contents: text,
          });
          const vals = res.embeddings?.[0]?.values;
          return Array.isArray(vals) && vals.length > 0 ? vals : undefined;
        })
      );
      for (let j = 0; j < batchResults.length; j += 1) {
        if (batchResults[j]) {
          allEmbeddings[i + j] = batchResults[j];
          producedAny = true;
        }
      }
    }
    return {
      embeddings: allEmbeddings,
      method: producedAny ? 'gemini-embedding-2' : 'lexical-tfidf',
    };
  } catch (err) {
    console.warn(
      '[Embeddings] Falling back to lexical TF-IDF indexing:',
      scrubSecrets(err instanceof Error ? err.message : String(err))
    );
    return { embeddings: texts.map(() => undefined), method: 'lexical-tfidf' };
  }
}

export interface GroundedGenerationResult {
  grounded: boolean;
  answer: string;
  citedSources: number[];
  providerUsed: ResolvedProvider;
  modelUsed: string;
}

const SYSTEM_INSTRUCTION = `You are a strictly grounded document question-answering assistant.
Answer the user's question ONLY using facts explicitly stated in the provided source excerpts.

Rules:
1. Do NOT invent, assume, extrapolate, or use outside knowledge beyond the provided excerpts.
2. When the excerpts contain enough information, write a clear, direct, well-structured answer and cite the supporting excerpts inline as [Source 1], [Source 2], etc.
3. If the excerpts do NOT contain enough information to answer the question accurately, set "grounded" to false, leave "citedSources" empty, and set "answer" to:
   "I could not find enough information in the selected documents to answer this question."
4. Respond strictly in JSON with this exact shape:
   {"grounded": boolean, "answer": "string", "citedSources": [1, 2]}`;

function buildContextPrompt(question: string, sources: RetrievedSource[]): string {
  const formatted = sources
    .map(
      (src, idx) =>
        `[Source ${idx + 1}] Document: "${src.docTitle}" | Section: "${src.sectionHeading}" | Chunk #${src.chunkIndex + 1} | Relevance: ${(src.score * 100).toFixed(0)}%\n${src.text}`
    )
    .join('\n\n---\n\n');

  return `Retrieved Document Excerpts:\n\n${formatted}\n\nUser Question: ${question}`;
}

function parseModelJsonResponse(
  rawText: string,
  maxSourceIndex: number
): { grounded: boolean; answer: string; citedSources: number[] } {
  const trimmed = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed: { grounded?: unknown; answer?: unknown; citedSources?: unknown } | null = null;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(unfenced.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
    const cited = Array.isArray(parsed.citedSources)
      ? Array.from(
          new Set(
            parsed.citedSources
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxSourceIndex)
          )
        )
      : [];
    const grounded = parsed.grounded === true;
    return {
      grounded,
      answer: parsed.answer.trim(),
      citedSources: grounded ? cited : [],
    };
  }

  // Fallback for plain text responses from models that ignore JSON formatting
  const lower = trimmed.toLowerCase();
  const looksUnanswered =
    lower.includes('could not find enough information') ||
    lower.includes('cannot find enough information') ||
    lower.includes('do not contain enough information') ||
    lower.includes('not mentioned in the provided');

  const inlineCitations = new Set<number>();
  const matches = trimmed.matchAll(/\[Source\s+(\d+)\]/gi);
  for (const m of matches) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num >= 1 && num <= maxSourceIndex) {
      inlineCitations.add(num);
    }
  }

  return {
    grounded: !looksUnanswered && trimmed.length > 0,
    answer:
      trimmed ||
      'I could not find enough information in the selected documents to answer this question.',
    citedSources: looksUnanswered ? [] : Array.from(inlineCitations),
  };
}

async function callSarvamChat(
  question: string,
  sources: RetrievedSource[]
): Promise<GroundedGenerationResult> {
  const apiKey = getSarvamKey();
  if (!apiKey) {
    throw new ProviderConfigError(
      'Sarvam AI is not configured on this server. Add SARVAM_API_KEY to your local .env file or hosting provider environment variables to enable Sarvam AI responses.',
      'SARVAM_KEY_MISSING',
      503
    );
  }

  const { url } = getValidatedSarvamUrl();
  const model = getSarvamModel();
  const userPrompt = buildContextPrompt(question, sources);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.1,
        max_tokens: 2048,
        ...(model.toLowerCase().includes('sarvam-105b') && !model.toLowerCase().includes('conversations')
          ? { reasoning_effort: 'none' }
          : {}),
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new ProviderConfigError(
      rawMsg.toLowerCase().includes('timeout') || rawMsg.toLowerCase().includes('abort')
        ? 'The Sarvam AI request timed out. Please try again in a moment.'
        : 'Unable to reach the Sarvam AI endpoint. Check network connectivity and server configuration.',
      'SARVAM_NETWORK_ERROR',
      502
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ProviderConfigError(
        'Sarvam AI rejected the server credentials. Verify that SARVAM_API_KEY is valid in your server environment settings.',
        'SARVAM_AUTH_FAILED',
        502
      );
    }
    if (response.status === 429) {
      throw new ProviderConfigError(
        'Sarvam AI rate limit reached. Please wait a few seconds and try again.',
        'SARVAM_RATE_LIMITED',
        429
      );
    }
    const errBody = await response.text().catch(() => '');
    console.warn(`[Sarvam AI] HTTP ${response.status}:`, scrubSecrets(errBody));
    throw new ProviderConfigError(
      `Sarvam AI returned an error (HTTP ${response.status}). Verify SARVAM_MODEL and your server configuration.`,
      'SARVAM_UPSTREAM_ERROR',
      502
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | null; reasoning_content?: string | null };
    }>;
  };
  const firstChoice = payload.choices?.[0];
  const content = (firstChoice?.message?.content ?? '').trim();
  if (!content) {
    console.warn(
      `[Sarvam AI] Empty message content (finish_reason=${firstChoice?.finish_reason ?? 'unknown'}, hasReasoning=${Boolean(firstChoice?.message?.reasoning_content)})`
    );
    throw new ProviderConfigError(
      'Sarvam AI returned an empty response. Please try asking again.',
      'SARVAM_EMPTY_RESPONSE',
      502
    );
  }
  const parsed = parseModelJsonResponse(content, sources.length);
  return {
    ...parsed,
    providerUsed: 'sarvam',
    modelUsed: model,
  };
}

export async function generateGroundedAnswer(options: {
  question: string;
  sources: RetrievedSource[];
}): Promise<GroundedGenerationResult> {
  return callSarvamChat(options.question, options.sources);
}
