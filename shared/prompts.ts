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

export function fillPromptTemplate(template: string, inputText = ''): string {
  const clean = (inputText || '').trim();
  if (!clean) {
    return template.replace(/\{\{input\}\}|\{\{selection\}\}|\{\{page\}\}/g, '[Paste text here]');
  }
  return template.replace(/\{\{input\}\}|\{\{selection\}\}|\{\{page\}\}/g, () => clean);
}
