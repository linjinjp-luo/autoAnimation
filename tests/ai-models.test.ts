import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fetchOfficialModels} from '../src/web/ai-models.js';
import {providerAddress} from '../src/web/ai-providers.js';
import {aiHttpError} from '../src/web/ai-errors.js';

test('AI generation distinguishes account quota, daily quota and temporary throttling without echoing upstream text', async () => {
  const quota = await aiHttpError(Response.json({error: {code: 'insufficient_quota', message: 'provider-only-project-id'}},
    {status: 429, headers: {'Retry-After': '10'}}));
  assert.match(quota.message, /额度不足/);
  assert.doesNotMatch(quota.message, /provider-only-project-id|等待 10 秒/);
  const zero = await aiHttpError(Response.json({error: {status: 'RESOURCE_EXHAUSTED',
    details: [{violations: [{quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '0'}]}]}}, {status: 429}));
  assert.match(zero.message, /额度为 0.*免费层/);
  const daily = await aiHttpError(Response.json({error: {status: 'RESOURCE_EXHAUSTED',
    details: [{violations: [{quotaId: 'GenerateRequestsPerDayPerProjectPerModel', quotaValue: 20}]}, {retryDelay: '1s'}]}}, {status: 429}));
  assert.match(daily.message, /每日调用额度/);
  assert.doesNotMatch(daily.message, /等待 1 秒/);
  const limited = await aiHttpError(Response.json({error: {type: 'rate_limit_error'}}, {status: 429, headers: {'Retry-After': '12'}}));
  assert.match(limited.message, /速率或并发限制.*等待 12 秒/);
  const unknown = await aiHttpError(new Response('not JSON', {status: 429}));
  assert.match(unknown.message, /HTTP 429.*未给出可识别/);
});

test('provider catalogs use official URLs, pagination and text-capable Gemini models', async () => {
  assert.equal(providerAddress('qwen', 'workspace-1'), 'https://workspace-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions');
  assert.equal(providerAddress('qwen', 'bad.example/'), '');
  let pages = 0;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://generativelanguage.googleapis.com');
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'fixture');
    assert.equal(init?.redirect, 'error');
    if (++pages === 1) return Response.json({models: [
      {name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent']},
      {name: 'models/embedding', supportedGenerationMethods: ['embedContent']},
    ], nextPageToken: 'page-2'});
    assert.equal(url.searchParams.get('pageToken'), 'page-2');
    return Response.json({models: [{name: 'models/gemini-new', supportedGenerationMethods: ['generateContent']}]});
  };
  const items = await fetchOfficialModels('google', '', 'fixture', request);
  assert.deepEqual(items.map(item => item.id), ['gemini-3.8-flash', 'gemini-new']);
  assert.match(items[0].price, /免费层/);
  assert.equal(items[1].source, 'unknown');
});

test('structured Qwen and Grok pricing keeps its source, units and regional scope', async () => {
  const xai = await fetchOfficialModels('xai-us', '', 'fixture', async (input, init) => {
    assert.equal(String(input), 'https://us.api.x.ai/v1/language-models');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture');
    return Response.json({models: [{id: 'grok-fixture', prompt_text_token_price: 22000, completion_text_token_price: 66000}]});
  });
  assert.match(xai[0].price, /1\.1 倍.*USD 2\.2 \/ 6\.6/);
  const qwen = await fetchOfficialModels('qwen', 'fixture-workspace', 'fixture', async input => {
    assert.equal(new URL(String(input)).searchParams.get('capabilities'), 'TG');
    return Response.json({output: {total: 1, models: [{model: 'qwen-demo', prices: [{range_name: 'Default', prices: [
      {price_name: '输入', price: '12', price_unit: '每百万 tokens'}, {price_name: '输出', price: '36', price_unit: '每百万 tokens'},
    ]}]}]}});
  });
  assert.equal(qwen[0].source, 'official-api');
  assert.match(qwen[0].price, /输入 12 每百万 tokens/);
});
