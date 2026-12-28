export type OptimizerMode =
  | 'quality'
  | 'concise'
  | 'code'
  | 'reasoning';

export interface OptimizerModeDef {
  id: OptimizerMode;
  label: string;
  tagline: string;
}

export const OPTIMIZER_MODES: OptimizerModeDef[] = [
  {
    id: 'quality',
    label: 'Quality First',
    tagline: 'Sharpest, highest-quality result with filler removed',
  },
  {
    id: 'concise',
    label: 'Min Tokens',
    tagline: 'Maximum compression while keeping every constraint',
  },
  {
    id: 'code',
    label: 'Code & Build',
    tagline: 'Focused on root cause, clean code, edge cases & minimal diff',
  },
  {
    id: 'reasoning',
    label: 'Deep Analysis',
    tagline: 'Structured assumptions, trade-offs, risks & clear verdict',
  },
];

export function estimateTokens(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  // Standard rough heuristic (~4 chars/token or ~1.3 tokens/word)
  const byChars = Math.ceil(clean.length / 4);
  const byWords = Math.ceil(clean.split(/\s+/).length * 1.28);
  return Math.round((byChars + byWords) / 2);
}

const FILLER_PATTERNS: Array<[RegExp, string | ((m: string) => string)]> = [
  [/^(?:(?:hey|hi|hello|dear ai|bro|can you please|could you please|would you mind|i was wondering if you could|i would really like you to|i need you to|can you|could you|would you|will you|please|kindly)\b[,!\s]*)+/i, ''],
  [/\b(?:please|kindly)\b[,\s]+/gi, ''],
  [/\b(?:basically|actually|honestly|literally|kind of|sort of|maybe perhaps|in order to)\b[ \t]+/gi, (m: string) => {
    const low = m.trim().toLowerCase();
    return low === 'in order to' ? 'to ' : '';
  }],
  [/\b(?:make it so that|the thing is that|what i mean is|as you know)\b[,\s]*/gi, ''],
  [/\b(?:thank you so much|thanks in advance|thank you|thanks|appreciate it)[.!\s]*$/i, ''],
  [/[ \t]{2,}/g, ' '],
  [/\n{3,}/g, '\n\n'],
];

function stripFiller(raw: string): string {
  // Preserve fenced code blocks verbatim so code/strings are never altered
  const segments = raw.trim().split(/(```[\s\S]*?```)/g);
  const cleanedSegments = segments.map((seg, idx) => {
    if (idx % 2 === 1) return seg;
    let out = seg;
    for (const [re, rep] of FILLER_PATTERNS) {
      out = typeof rep === 'string' ? out.replace(re, rep) : out.replace(re, rep);
    }
    return out;
  });
  let out = cleanedSegments.join('');
  out = out.replace(/^[,\s.:;-]+/, '').trim();
  if (out.length > 0 && !out.startsWith('```')) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  return out;
}

function detectIntent(text: string): string {
  const t = text.toLowerCase();
  if (/\b(code|bug|error|fix|function|script|api|app|css|html|react|python|electron|ts|js|build)\b/.test(t)) {
    return 'coding';
  }
  if (/\b(email|rewrite|write|draft|essay|summary|summarize|blog|message|translate)\b/.test(t)) {
    return 'writing';
  }
  if (/\b(compare|pros|cons|decide|plan|strategy|analyze|research|explain)\b/.test(t)) {
    return 'analysis';
  }
  return 'general';
}

export interface LocalOptimizationResult {
  optimized: string;
  rawTokens: number;
  optimizedTokens: number;
  savingsPct: number;
  intent: string;
  notes: string[];
}

/**
 * Instant local optimizer (zero API, zero latency).
 * Compresses filler and enforces crisp, high-signal task framing.
 */
export function optimizePromptLocally(
  rawInput: string,
  mode: OptimizerMode,
  customRule = ''
): LocalOptimizationResult {
  const raw = rawInput.trim();
  if (!raw) {
    return {
      optimized: '',
      rawTokens: 0,
      optimizedTokens: 0,
      savingsPct: 0,
      intent: 'general',
      notes: [],
    };
  }

  const cleaned = stripFiller(raw);
  const intent = detectIntent(cleaned);
  const notes: string[] = [];
  if (cleaned.length < raw.length - 6) {
    notes.push('Stripped conversational filler');
  }

  let body = cleaned;
  if (mode === 'quality') {
    const suffix =
      intent === 'coding'
        ? 'Output: working solution only, handle edge cases, brief explanation of key changes.'
        : intent === 'writing'
          ? 'Output: clear, natural, publication-ready draft. Preserve exact intent; avoid fluff.'
          : intent === 'analysis'
            ? 'Output: direct conclusion first, then crisp evidence, trade-offs, and concrete next steps.'
            : 'Output: accurate, concise, structured answer. State assumptions only if critical; verify correctness before replying.';
    body = `${cleaned}\n\nConstraints: prioritize accuracy & depth; zero filler.\n${suffix}`;
    notes.push(`Structured for ${intent} quality`);
  } else if (mode === 'concise') {
    body = `${cleaned}\nBe terse, exact, no preamble.`;
    notes.push('Applied max token compression');
  } else if (mode === 'code') {
    body = `Task: ${cleaned}\n\nRequirements:\n- Root cause + minimal, clean fix (no unrelated edits).\n- Cover edge cases & types.\n- Code first, concise bullet notes only if needed.`;
    notes.push('Framed for clean code & edge cases');
  } else {
    body = `Analyze: ${cleaned}\n\nRespond with:\n1. Direct verdict.\n2. Key reasoning, assumptions & risks.\n3. Concrete recommendation / next action.\nNo filler.`;
    notes.push('Structured for deep reasoning');
  }

  if (customRule.trim()) {
    body += `\n${customRule.trim()}`;
    notes.push('Added custom rule');
  }

  const rawTokens = estimateTokens(raw);
  const optimizedTokens = estimateTokens(body);
  const savingsPct =
    rawTokens > 0 ? Math.round(((rawTokens - optimizedTokens) / rawTokens) * 100) : 0;

  return {
    optimized: body,
    rawTokens,
    optimizedTokens,
    savingsPct,
    intent,
    notes,
  };
}

/**
 * Meta-prompt pasted into the user's chosen logged-in Default Optimizer AI (strictly NO API).
 */
export function buildOptimizerMetaPrompt(
  rawInput: string,
  mode: OptimizerMode,
  customRule = ''
): string {
  const goalDesc =
    mode === 'quality'
      ? 'Maximize final answer QUALITY, specificity, and accuracy while removing wasted tokens.'
      : mode === 'concise'
        ? 'Compress into the fewest tokens possible without losing a single requirement or constraint.'
        : mode === 'code'
          ? 'Optimize for senior-level engineering output: exact requirements, edge cases, minimal diff, clean code.'
          : 'Optimize for rigorous reasoning: explicit criteria, assumptions, trade-offs, and structured verdict.';

  const lines = [
    'Rewrite the user request below into ONE optimized prompt ready to paste into another AI.',
    `Goal: ${goalDesc}`,
    'Rules:',
    '- Preserve 100% of the user intent, language, and constraints (add brief clarity placeholders only if a critical detail is missing).',
    '- Cut filler, repetition, and polite fluff to save tokens.',
    '- Prioritize output quality over tiny token counts.',
  ];
  if (customRule.trim()) {
    lines.push(`- Extra user rule: ${customRule.trim()}`);
  }
  lines.push(
    '- Return ONLY the final rewritten prompt inside a single plain text block. Do NOT answer the request itself.',
    '',
    'User request:',
    `"""\n${rawInput.trim()}\n"""`
  );
  return lines.join('\n');
}
