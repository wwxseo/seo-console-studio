export const aiProviders: [string, string, string][] = [
  ['Gemini', 'gemini.google.com bard.google.com', 'gemini bard'],
  ['ChatGPT', 'chatgpt.com openai.com', 'chatgpt openai'],
  ['Claude', 'claude.ai', 'claude'],
  ['Perplexity', 'perplexity.ai', 'perplexity'],
  ['Copilot', 'copilot.microsoft.com copilot.cloud.microsoft', 'copilot microsoft_copilot'],
  ['Grok', 'grok.com', 'grok'],
  ['DeepSeek', 'deepseek.com', 'deepseek'],
  ['Kimi', 'kimi.com kimi.moonshot.cn', 'kimi'],
  ['豆包', 'doubao.com', 'doubao 豆包'],
  ['通义千问', 'qwen.ai qianwen.com tongyi.aliyun.com', 'qwen tongyi 通义千问'],
  ['Meta AI', 'meta.ai', 'meta_ai metaai'],
  ['You.com', 'you.com', 'youcom'],
  ['Poe', 'poe.com', 'poe'],
];
export const aiSources = aiProviders.map(([name]) => name);
const pattern = (col: 1 | 2) =>
  aiProviders.map((x) => x[col].replaceAll('.', '\\.').replaceAll(' ', '|')).join('|');
export const aiPattern = '^(([^.]+\\.)*(' + pattern(1) + ')|' + pattern(2) + ')$';
