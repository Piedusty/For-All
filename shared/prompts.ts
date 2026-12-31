import { PromptItem } from './types';

export const BUILTIN_PROMPTS: PromptItem[] = [
  {
    id: 'builtin_summarize',
    title: 'Executive Summary',
    category: 'Writing',
    template: 'Summarize the following content into a crisp TL;DR followed by 5 high-signal bullet points and any key takeaways:\n\n{{input}}',
    description: 'Distill long articles, docs, or threads into sharp takeaways.',
    builtin: true,
  },
  {
    id: 'builtin_explain_simple',
    title: 'Explain Like I’m 12',
    category: 'Learning',
    template: 'Explain this clearly using simple language and one concrete real-world analogy. Avoid unnecessary jargon:\n\n{{input}}',
    description: 'Turn dense concepts into intuitive explanations.',
    builtin: true,
  },
  {
    id: 'builtin_code_review',
    title: 'Senior Code Review',
    category: 'Coding',
    template: 'Review this code for bugs, security risks, edge cases, and readability improvements. Show concrete fixes:\n\n```\n{{input}}\n```',
    description: 'Spot bugs, performance wins, and cleaner patterns.',
    builtin: true,
  },
  {
    id: 'builtin_debug',
    title: 'Debug Error Fast',
    category: 'Coding',
    template: 'Diagnose the root cause of this error, explain why it happens, and give the minimal fix:\n\n{{input}}',
    description: 'Trace stack traces and pinpoint the exact fix.',
    builtin: true,
  },
  {
    id: 'builtin_rewrite_pro',
    title: 'Polish & Rewrite',
    category: 'Writing',
    template: 'Rewrite this so it sounds confident, clear, concise, and natural. Keep the exact meaning:\n\n{{input}}',
    description: 'Tighten emails, drafts, proposals, and messages.',
    builtin: true,
  },
  {
    id: 'builtin_email',
    title: 'Draft Reply Email',
    category: 'Productivity',
    template: 'Write a polite, concise email reply addressing the main points below. Include a clear next step:\n\n{{input}}',
    description: 'Generate ready-to-send email responses quickly.',
    builtin: true,
  },
  {
    id: 'builtin_translate',
    title: 'Natural Translation',
    category: 'Writing',
    template: 'Translate this naturally into English (preserving tone and nuance). If it is already English, translate to Spanish:\n\n{{input}}',
    description: 'Fluent, context-aware translation without robotic phrasing.',
    builtin: true,
  },
  {
    id: 'builtin_pros_cons',
    title: 'Pros, Cons & Verdict',
    category: 'Strategy',
    template: 'Analyze this decision objectively with key pros, cons, hidden risks, and a clear recommendation:\n\n{{input}}',
    description: 'Structure tough choices into a balanced decision memo.',
    builtin: true,
  },
  {
    id: 'builtin_flashcards',
    title: 'Study Flashcards',
    category: 'Learning',
    template: 'Turn this material into 8 concise Q&A flashcards plus 1 mini quiz question:\n\n{{input}}',
    description: 'Convert notes or pages into active-recall study cards.',
    builtin: true,
  },
];

export const PROMPT_CATEGORIES = ['All', 'Writing', 'Coding', 'Productivity', 'Learning', 'Strategy', 'Custom'] as const;

export function extractTemplateVars(template: string): string[] {
  const found = new Set<string>();
  const re = /\{\{([a-zA-Z0-9_-]+)\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template))) {
    const key = m[1];
    if (!['input', 'selection', 'page'].includes(key)) {
      found.add(key);
    }
  }
  return [...found];
}

export function getSlashSlug(prompt: PromptItem): string {
  return prompt.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
}

export function matchSlashPrompts(text: string, allPrompts: PromptItem[]): PromptItem[] {
  const m = text.match(/(?:^|\s)\/([a-z0-9_-]*)$/i);
  if (!m) return [];
  const q = m[1].toLowerCase();
  return allPrompts
    .filter((p) => {
      const slug = getSlashSlug(p);
      return !q || slug.includes(q) || p.title.toLowerCase().includes(q);
    })
    .slice(0, 6);
}

export function fillPromptTemplate(
  template: string,
  inputText = '',
  vars: Record<string, string> = {}
): string {
  const clean = (inputText || '').trim();
  let out = !clean
    ? template.replace(/\{\{input\}\}|\{\{selection\}\}|\{\{page\}\}/g, '[Paste text here]')
    : template.replace(/\{\{input\}\}|\{\{selection\}\}|\{\{page\}\}/g, () => clean);
  out = out.replace(/\{\{([a-zA-Z0-9_-]+)\}\}/g, (match, key: string) => {
    const val = vars[key];
    return typeof val === 'string' && val.trim() ? val.trim() : match;
  });
  return out;
}

export function expandSlashPrompt(
  text: string,
  prompt: PromptItem,
  vars: Record<string, string> = {}
): string {
  const expanded = fillPromptTemplate(prompt.template, '', vars);
  return text.replace(/(^|\s)\/[a-z0-9_-]*$/i, `$1${expanded}`);
}
