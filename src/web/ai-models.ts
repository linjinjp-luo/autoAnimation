import {z} from 'zod';
import {providerAddress, type ModelEntry, type Provider} from './ai-providers.js';

const ids = z.object({data: z.array(z.object({id: z.string(), display_name: z.string().optional()})),
  has_more: z.boolean().optional(), last_id: z.string().optional()});
const google = z.object({models: z.array(z.object({name: z.string(), displayName: z.string().optional(), supportedGenerationMethods: z.array(z.string()).optional()})),
  nextPageToken: z.string().optional()});
const grok = z.object({models: z.array(z.object({id: z.string(), prompt_text_token_price: z.number().nonnegative().optional(),
  completion_text_token_price: z.number().nonnegative().optional(), prompt_text_token_price_long_context: z.number().positive().optional(),
  completion_text_token_price_long_context: z.number().positive().optional(), long_context_threshold: z.number().positive().optional()}))});
const qwen = z.object({output: z.object({total: z.number().nonnegative(), models: z.array(z.object({model: z.string(), name: z.string().optional(),
  prices: z.array(z.object({range_name: z.string().nullish(), prices: z.array(z.object({price_name: z.string().nullish(),
    type: z.string().nullish(), price: z.union([z.string(), z.number()]), price_unit: z.string().nullish(), time_band: z.string().nullish()}))})).nullish()}))})});

const officialReference: Partial<Record<Provider, Record<string, string>>> = {
  google: {'gemini-3.8-flash': '部分地区和符合条件的账户有免费层；付费以官方计价页为准'},
  openai: {'gpt-5.6-sol': '短上下文标准 USD 4 / 20 每百万输入 / 输出 token'},
  anthropic: {'claude-opus-5': '标准 USD 5 / 25 每百万输入 / 输出 token'},
  deepseek: {'deepseek-flash': '高峰未缓存输入 / 输出 USD 0.30 / 1.20 每百万 token；非高峰五折',
    'deepseek-v4-pro': '高峰未缓存输入 / 输出 USD 1.32 / 3.96 每百万 token；非高峰五折'},
};

function referenced(provider: Provider, id: string, label = id): ModelEntry {
  const price = Object.hasOwn(officialReference[provider] ?? {}, id) ? officialReference[provider]![id] : undefined;
  return {id, label, price: price ? `${price}（2026-12-08 核对）` : '需查官方计价页', source: price ? 'official-reference' : 'unknown'};
}

function connectionError(error: unknown) {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return new Error('官方模型目录响应超时，请检查工作台主机的网络后重试。');
  }
  const cause = error instanceof Error ? error.cause as NodeJS.ErrnoException | undefined : undefined;
  const code = cause?.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new Error('无法解析官方模型目录域名，请检查工作台主机的 DNS；百炼请同时核对地区和工作空间 ID。');
  if (code && /CERT|TLS|UNABLE_TO_VERIFY/.test(code)) return new Error('官方模型目录的 HTTPS 证书校验失败，请检查工作台主机的系统时间和受信任证书。');
  if (code === 'EACCES' || code === 'EPERM') return new Error('工作台进程没有访问外网的权限，请在允许出站网络的环境中启动。');
  return new Error('无法连接官方模型目录，请检查工作台主机能否访问所选服务商。');
}

export async function fetchOfficialModels(provider: Provider, workspace: string, key: string, request = fetch): Promise<ModelEntry[]> {
  const address = providerAddress(provider, workspace, 'models');
  if (!address) throw new Error(provider === 'custom' ? '自定义服务请手动填写模型 ID。' : '请先填写有效的百炼工作空间 ID。');
  const headers = provider === 'anthropic' ? {'x-api-key': key, 'anthropic-version': '2023-06-01'}
    : provider === 'google' ? {'x-goog-api-key': key} : {Authorization: `Bearer ${key}`};
  const signal = AbortSignal.timeout(20_000);
  const entries: ModelEntry[] = [];
  let next = '';
  for (let page = 1; page <= 20; page++) {
    const url = new URL(address);
    if (provider === 'qwen' || provider === 'qwen-intl') {
      for (const [field, value] of Object.entries({page_no: page, page_size: 100, capabilities: 'TG', providers: 'qwen'})) url.searchParams.set(field, String(value));
    } else if (provider === 'anthropic') {
      url.searchParams.set('limit', '100');
      if (next) url.searchParams.set('after_id', next);
    } else if (provider === 'google') {
      url.searchParams.set('pageSize', '100');
      if (next) url.searchParams.set('pageToken', next);
    }
    const response = await request(url, {headers: new Headers(Object.entries(headers) as [string, string][]), redirect: 'error', signal})
      .catch(error => { throw connectionError(error); });
    if (response.status === 401) throw new Error('官方模型目录已连通，但 API 密钥未通过验证（HTTP 401）。');
    if (response.status === 403) throw new Error('官方模型目录拒绝访问（HTTP 403），请核对密钥权限、项目和服务地区。');
    if (!response.ok) throw new Error(`官方模型目录返回 HTTP ${response.status}，请稍后重试或查看厂商状态。`);
    const payload: unknown = await response.json().catch(error => {
      if (signal.aborted) throw connectionError(signal.reason);
      if (error instanceof SyntaxError) throw new Error('官方模型目录的响应不是可解析的 JSON。');
      throw connectionError(error);
    });
    const previous = next;
    next = '';
    if (provider === 'google') {
      const data = google.parse(payload);
      next = data.nextPageToken ?? '';
      entries.push(...data.models.filter(model => model.supportedGenerationMethods?.includes('generateContent') &&
        !/-tts|-image|-live|computer-use/i.test(model.name)).map(model => referenced(provider, model.name.replace(/^models\//, ''), model.displayName)));
    } else if (provider === 'qwen' || provider === 'qwen-intl') {
      const {output} = qwen.parse(payload);
      next = page * 100 < output.total ? String(page + 1) : '';
      entries.push(...output.models.map(model => {
        const prices = model.prices?.flatMap(tier => tier.prices.map(price => [tier.range_name === 'Default' ? '' : tier.range_name,
          price.time_band === 'standard' ? '' : price.time_band, price.price_name ?? price.type,
          `${price.price} ${price.price_unit ?? ''}`.trim()].filter(Boolean).join(' ')));
        const price = prices?.join('；');
        return price ? {id: model.model, label: model.name ?? model.model, price, source: 'official-api' as const} : referenced(provider, model.model, model.name);
      }));
    } else if (provider === 'xai' || provider === 'xai-us') {
      entries.push(...grok.parse(payload).models.map(model => {
        const cost = (input: number, output: number) => `USD ${input / 10_000} / ${output / 10_000} 每百万输入 / 输出 token`;
        const known = model.prompt_text_token_price !== undefined && model.completion_text_token_price !== undefined;
        const regional = provider === 'xai-us' ? '美国区域相对全球标准费率 1.1 倍；下列为接口返回价。' : '';
        const short = known ? cost(model.prompt_text_token_price!, model.completion_text_token_price!) : '需查官方计价页';
        const long = model.long_context_threshold && model.prompt_text_token_price_long_context && model.completion_text_token_price_long_context
          ? `；≥ ${model.long_context_threshold} token：${cost(model.prompt_text_token_price_long_context, model.completion_text_token_price_long_context)}` : '';
        return {id: model.id, label: model.id, price: regional + short + long, source: known ? 'official-api' as const : 'unknown' as const};
      }));
    } else {
      const data = ids.parse(payload);
      if (provider === 'anthropic') next = data.has_more ? data.last_id ?? '' : '';
      const unsupported = /embedding|moderation|tts|whisper|transcri|realtime|^dall-e|^gpt-image|^sora|^babbage|^davinci|^gpt-live|codex|^gpt-rosalind|^gpt-[\d.]+-cyber/i;
      entries.push(...data.data.filter(model => provider !== 'openai' || !unsupported.test(model.id))
        .map(model => referenced(provider, model.id, model.display_name)));
    }
    if (!next) return [...new Map(entries.map(entry => [entry.id, entry])).values()].sort((a, b) => a.id.localeCompare(b.id));
    if (next === previous) throw new Error('官方模型目录返回了重复的分页标记。');
  }
  throw new Error('官方模型目录超过单次查询上限，请输入模型 ID 或查看官方目录。');
}
