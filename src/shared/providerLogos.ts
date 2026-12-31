import antigravityLogo from './logos/antigravity.png';
import chatgptLogo from './logos/chatgpt.png';
import claudeLogo from './logos/claude.ico';
import codexLogo from './logos/codex.png';
import copilotLogo from './logos/copilot.png';
import deepseekLogo from './logos/deepseek.png';
import duckaiLogo from './logos/duckai.ico';
import geminiLogo from './logos/gemini.svg';
import grokLogo from './logos/grok.png';
import metaLogo from './logos/meta.jpg';
import mistralLogo from './logos/mistral.png';
import perplexityLogo from './logos/perplexity.svg';
import qwenLogo from './logos/qwen.png';

export const PROVIDER_LOGOS: Record<string, string> = {
  chatgpt: chatgptLogo,
  claude: claudeLogo,
  gemini: geminiLogo,
  deepseek: deepseekLogo,
  perplexity: perplexityLogo,
  grok: grokLogo,
  copilot: copilotLogo,
  mistral: mistralLogo,
  qwen: qwenLogo,
  duckai: duckaiLogo,
  codex: codexLogo,
  meta: metaLogo,
  antigravity: antigravityLogo,
  'antigravity-ide': antigravityLogo,
  'antigravity-hub': antigravityLogo,
  'codex-cli': codexLogo,
};

export function getProviderLogo(id: string | undefined): string | undefined {
  if (!id) return undefined;
  return PROVIDER_LOGOS[id];
}
