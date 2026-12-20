import { CustomSite, ProviderDef, SavedWorkspacePreset } from './types';
import { DEFAULT_RATIOS } from './constants';

/**
 * Web-only AI directory (reused from for-all-extension with ALL API fields strictly removed).
 */
export const DEFAULT_PROVIDERS: ProviderDef[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    company: 'OpenAI',
    tagline: 'Everyday assistant, canvas, reasoning & images',
    webUrl: 'https://chatgpt.com/',
    accent: '#10A37F',
    category: 'General',
    authNote: 'email-ok',
    authHint: 'Use email/password login inside Electron (Google SSO is blocked by Google).',
    featured: true,
  },
  {
    id: 'claude',
    name: 'Claude',
    company: 'Anthropic',
    tagline: 'Deep writing, analysis & clean code',
    webUrl: 'https://claude.ai/new',
    accent: '#D97757',
    category: 'General',
    authNote: 'email-ok',
    authHint: 'Use email magic-link login inside Electron (Google SSO is blocked by Google).',
    featured: true,
  },
  {
    id: 'gemini',
    name: 'Gemini',
    company: 'Google',
    tagline: 'Multimodal reasoning, search, coding & images',
    webUrl: 'https://gemini.google.com/app',
    accent: '#4F7CFF',
    category: 'General',
    authNote: 'google-blocked',
    authHint: 'Gemini requires Google Sign-In, which Google blocks inside embedded Electron views. Use "Open in Chrome Window" to sign in.',
    featured: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    company: 'DeepSeek',
    tagline: 'Fast reasoning & open-weights coding',
    webUrl: 'https://chat.deepseek.com/',
    accent: '#5B6CFF',
    category: 'Reasoning',
    authNote: 'email-ok',
    authHint: 'Use email/password or phone login inside Electron.',
    featured: true,
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    company: 'Perplexity',
    tagline: 'Live web research with citations',
    webUrl: 'https://www.perplexity.ai/',
    accent: '#20B8CD',
    category: 'Research',
    authNote: 'email-ok',
    authHint: 'Use email magic-link login inside Electron.',
    featured: true,
  },
  {
    id: 'grok',
    name: 'Grok',
    company: 'xAI',
    tagline: 'Real-time knowledge & bold reasoning',
    webUrl: 'https://grok.com/',
    accent: '#8B909A',
    category: 'Research',
    authNote: 'email-ok',
    authHint: 'Use email or X login inside Electron.',
    featured: true,
  },
  {
    id: 'copilot',
    name: 'Copilot',
    company: 'Microsoft',
    tagline: 'Microsoft web & productivity AI',
    webUrl: 'https://copilot.microsoft.com/',
    accent: '#3B82F6',
    category: 'General',
    authNote: 'microsoft',
    authHint: 'Sign in with Microsoft email/password (passkeys may require a standard browser).',
    featured: false,
  },
  {
    id: 'mistral',
    name: 'Mistral',
    company: 'Mistral AI',
    tagline: 'Fast European open & frontier models',
    webUrl: 'https://chat.mistral.ai/chat',
    accent: '#FA520F',
    category: 'Coding',
    authNote: 'email-ok',
    authHint: 'Use email/password login inside Electron.',
    featured: false,
  },
  {
    id: 'qwen',
    name: 'Qwen',
    company: 'Alibaba Cloud',
    tagline: 'Strong multilingual & coding assistant',
    webUrl: 'https://chat.qwen.ai/',
    accent: '#6E56CF',
    category: 'Coding',
    authNote: 'email-ok',
    authHint: 'Use email/password login inside Electron.',
    featured: false,
  },
  {
    id: 'meta',
    name: 'Meta AI',
    company: 'Meta',
    tagline: 'Llama-powered chat & image ideas',
    webUrl: 'https://www.meta.ai/',
    accent: '#0866FF',
    category: 'General',
    authNote: 'web',
    authHint: 'Use directly or sign in with a Meta account.',
    featured: false,
  },
];

export const DEFAULT_PRESETS: SavedWorkspacePreset[] = [
  {
    id: 'preset-coding',
    name: 'Coding Duo',
    layout: 'dual',
    providerIds: ['claude', 'chatgpt'],
    ratios: structuredClone(DEFAULT_RATIOS),
  },
  {
    id: 'preset-research',
    name: 'Research Trio',
    layout: 'triple-cols',
    providerIds: ['perplexity', 'deepseek', 'claude'],
    ratios: structuredClone(DEFAULT_RATIOS),
  },
  {
    id: 'preset-quad',
    name: 'All-In Quad',
    layout: 'quad',
    providerIds: ['chatgpt', 'claude', 'deepseek', 'perplexity'],
    ratios: structuredClone(DEFAULT_RATIOS),
  },
];

export function resolveProvider(
  providerId: string,
  customSites: CustomSite[] = []
): ProviderDef | undefined {
  const builtin = DEFAULT_PROVIDERS.find((p) => p.id === providerId);
  if (builtin) return builtin;
  const custom = customSites.find((s) => s.id === providerId);
  if (custom) {
    return {
      id: custom.id,
      name: custom.name,
      company: 'Custom Site',
      tagline: custom.url,
      webUrl: custom.url,
      accent: custom.accent || '#C58B5D',
      category: 'Custom',
      authNote: 'web',
      authHint: 'Custom website running in its own persistent Electron session.',
      featured: false,
      isCustom: true,
    };
  }
  return undefined;
}
