export const providers = {
  openai: {name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', models: 'https://api.openai.com/v1/models',
    keys: 'https://platform.openai.com/api-keys', pricing: 'https://platform.openai.com/pricing/'},
  google: {name: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', models: 'https://generativelanguage.googleapis.com/v1beta/models',
    keys: 'https://aistudio.google.com/apikey', pricing: 'https://ai.google.dev/gemini-api/docs/pricing'},
  anthropic: {name: 'Anthropic Claude', endpoint: 'https://api.anthropic.com/v1/messages', models: 'https://api.anthropic.com/v1/models',
    keys: 'https://platform.claude.com/keys/api-keys', pricing: 'https://platform.claude.com/docs/en/about-claude/pricing'},
  xai: {name: 'SpaceX / xAI Grok', endpoint: 'https://api.x.ai/v1/chat/completions', models: 'https://api.x.ai/v1/language-models',
    keys: 'https://console.x.ai/team/default/api-keys', pricing: 'https://docs.x.ai/developers/pricing'},
  'xai-us': {name: 'SpaceX / xAI Grok（美国区域）', endpoint: 'https://us.api.x.ai/v1/chat/completions', models: 'https://us.api.x.ai/v1/language-models',
    keys: 'https://console.x.ai/team/default/api-keys', pricing: 'https://docs.x.ai/developers/pricing'},
  deepseek: {name: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', models: 'https://api.deepseek.com/models',
    keys: 'https://platform.deepseek.com/api_keys', pricing: 'https://api-docs.deepseek.com/quick_start/pricing/'},
  qwen: {name: '通义千问 / 阿里云百炼（北京）', endpoint: 'https://{workspace}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
    models: 'https://{workspace}.cn-beijing.maas.aliyuncs.com/api/v1/models', keys: 'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key',
    pricing: 'https://help.aliyun.com/zh/model-studio/model-pricing', workspace: true},
  'qwen-intl': {name: '通义千问 / 阿里云百炼（新加坡）', endpoint: 'https://{workspace}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
    models: 'https://{workspace}.ap-southeast-1.maas.aliyuncs.com/api/v1/models', keys: 'https://modelstudio.console.alibabacloud.com/',
    pricing: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing', workspace: true},
  custom: {name: '自定义兼容服务', endpoint: '', models: '', keys: '', pricing: ''},
} as const;

export type Provider = keyof typeof providers;
export type ModelEntry = {id: string; label: string; price: string; source: 'official-api' | 'official-reference' | 'unknown'};

export function providerAddress(provider: Provider, workspace: string, type: 'endpoint' | 'models' = 'endpoint') {
  const preset = providers[provider];
  if ('workspace' in preset && !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(workspace)) return '';
  return preset[type].replace('{workspace}', workspace.toLowerCase());
}
