import {createCipheriv, createDecipheriv, randomBytes, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {z} from 'zod';
import {providers, providerAddress, type Provider} from './ai-providers.js';

export type AiSettings = {endpoint: string; model: string; key?: string; provider?: Provider};
const settingsSchema = z.object({endpoint: z.string().url(), model: z.string().min(1), key: z.string().optional()}).strict();
const providerSchema = z.custom<Provider>(value => typeof value === 'string' && Object.hasOwn(providers, value), '未知服务商');
const billingSchema = z.enum(['official', 'free', 'discount', 'multiplier']);
const profileSchema = settingsSchema.extend({id: z.string(), name: z.string(), provider: providerSchema, workspace: z.string(),
  billing: billingSchema, factor: z.number().optional()});
const profilesSchema = z.object({activeId: z.string().nullable(), profiles: z.array(profileSchema)}).strict();
type Profile = z.infer<typeof profileSchema>;
export const adminDataDirectory = resolve(process.env.ANIMATION_ADMIN_DATA_DIR || '.local/workbench-admin');
const directory = adminDataDirectory;
const configFile = join(directory, 'ai-settings.json');
const keyFile = join(directory, 'storage.key');
let stored: z.infer<typeof profilesSchema> = {activeId: null, profiles: []};

export function aiSettings(): AiSettings | undefined {
  const active = stored.profiles.find(profile => profile.id === stored.activeId);
  if (active) return active;
  const endpoint = process.env.ANIMATION_AI_URL;
  const model = process.env.ANIMATION_AI_MODEL;
  return endpoint && model ? {endpoint, model, key: process.env.ANIMATION_AI_API_KEY} : undefined;
}

export function publicAiSettings() {
  const current = aiSettings();
  let endpoint = '';
  if (current) {
    try {
      const visible = new URL(current.endpoint);
      visible.username = visible.password = visible.search = visible.hash = '';
      endpoint = visible.href;
    } catch { /* Invalid environment presets are repaired through the admin form. */ }
  }
  return {endpoint, model: current?.model ?? '', hasKey: Boolean(current?.key),
    source: stored.activeId ? 'admin' : current ? 'environment' : 'unconfigured'};
}

function validateEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.hash || url.search) {
    throw new Error('请填写 HTTPS API 地址。本机模型可用 HTTP 地址。地址中请勿包含账号、参数或密钥。');
  }
  const allowed = process.env.ANIMATION_AI_ALLOWED_ORIGINS?.split(',').map(item => item.trim()).filter(Boolean);
  if (allowed?.length && !allowed.includes(url.origin)) throw new Error('该模型服务不在服务器允许的地址列表中。');
  return url;
}

export function candidateAiSettings(raw: unknown): AiSettings {
  const input = z.object({endpoint: z.string().trim().max(2048).url(), model: z.string().trim().min(1).max(200),
    key: z.string().trim().max(4096).optional(), removeKey: z.boolean().optional()}).strict().parse(raw);
  const url = validateEndpoint(input.endpoint);
  const current = aiSettings();
  const key = input.removeKey ? undefined : input.key || (current && new URL(current.endpoint).origin === url.origin ? current.key : undefined);
  return {endpoint: url.href, model: input.model, key};
}

function profileConnection(raw: unknown) {
  const input = z.object({id: z.string().max(128).optional(), provider: providerSchema, workspace: z.string().trim().max(63).default(''),
    endpoint: z.string().trim().max(2048).default(''), key: z.string().trim().max(4096).optional(), removeKey: z.boolean().optional()}).strict().parse(raw);
  const existing = input.id ? stored.profiles.find(profile => profile.id === input.id) : undefined;
  if (input.id && !existing) throw new Error('AI 服务已不存在，请刷新页面。');
  const address = input.provider === 'custom' ? input.endpoint : providerAddress(input.provider, input.workspace);
  if (!address) throw new Error('请先填写接口地址或百炼工作空间 ID。');
  const url = validateEndpoint(address);
  const key = input.removeKey ? undefined : input.key || (existing?.provider === input.provider &&
    new URL(existing.endpoint).origin === url.origin ? existing.key : undefined);
  if (input.provider !== 'custom' && !key) throw new Error('请先填写该服务商的 API 密钥。');
  return {id: existing?.id, provider: input.provider, workspace: input.workspace, endpoint: url.href, key};
}

export function modelConnection(raw: unknown) {
  const connection = profileConnection(raw);
  const endpoint = providerAddress(connection.provider, connection.workspace, 'models');
  if (endpoint) validateEndpoint(endpoint);
  return connection;
}

export function candidateProfile(raw: unknown): Profile {
  const {name, model, billing, factor, ...rest} = z.object({name: z.string().trim().min(1).max(80),
    model: z.string().trim().min(1).max(200), billing: billingSchema, factor: z.number().min(0.01).max(100).optional()}).passthrough().parse(raw);
  const connection = profileConnection(rest);
  if (billing === 'discount' && !(factor && factor < 1)) throw new Error('折扣倍率必须小于 1，例如 0.8。');
  if (billing === 'multiplier' && !factor) throw new Error('请输入倍率，例如 1.1。');
  if (stored.profiles.some(item => item.id !== connection.id && item.name.toLowerCase() === name.toLowerCase())) throw new Error('已有相同名称的 AI 服务。');
  if (!connection.id && stored.profiles.length >= 30) throw new Error('最多保存 30 个 AI 服务。');
  return {...connection, id: connection.id ?? randomUUID(), name, model, billing,
    factor: billing === 'discount' || billing === 'multiplier' ? factor : undefined};
}

export function publicProfiles() {
  return {activeId: stored.activeId, profiles: stored.profiles.map(({key, ...profile}) => ({...profile, hasKey: Boolean(key)}))};
}

export async function saveProfile(profile: Profile, activate: boolean) {
  await persist({activeId: activate ? profile.id : stored.activeId,
    profiles: stored.profiles.some(item => item.id === profile.id) ? stored.profiles.map(item => item.id === profile.id ? profile : item) : [...stored.profiles, profile]});
}

export function configuredProfile(id: string) {
  const profile = stored.profiles.find(item => item.id === id);
  if (!profile) throw new Error('AI 服务已不存在。');
  validateEndpoint(profile.endpoint);
  return profile;
}

export async function removeProfile(id: string) {
  if (stored.activeId === id) throw new Error('请先切换到另一套服务再删除当前服务。');
  await persist({...stored, profiles: stored.profiles.filter(item => item.id !== id)});
}

async function storageKey(create: boolean) {
  if (create) {
    await mkdir(directory, {recursive: true, mode: 0o700});
    try { await writeFile(keyFile, randomBytes(32), {flag: 'wx', mode: 0o600}); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  return readFile(keyFile);
}

export async function loadAiSettings() {
  const raw = await readFile(configFile, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!raw) return;
  const {iv, tag, cipher} = z.object({iv: z.string(), tag: z.string(), cipher: z.string()}).parse(JSON.parse(raw));
  const decipher = createDecipheriv('aes-256-gcm', await storageKey(false), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const value: unknown = JSON.parse(Buffer.concat([decipher.update(Buffer.from(cipher, 'base64')), decipher.final()]).toString('utf8'));
  const collection = profilesSchema.safeParse(value);
  if (collection.success) stored = collection.data;
  else stored = {activeId: 'legacy', profiles: [{...settingsSchema.parse(value), id: 'legacy', name: '原有 AI 服务', provider: 'custom', workspace: '', billing: 'official'}]};
}

export async function saveAiSettings(config: AiSettings) {
  const active = stored.profiles.find(item => item.id === stored.activeId);
  await saveProfile({endpoint: config.endpoint, model: config.model, key: config.key, id: active?.id ?? randomUUID(),
    name: active?.name ?? '原有 AI 服务', provider: 'custom', workspace: '', billing: 'official'}, true);
}

async function persist(config: z.infer<typeof profilesSchema>) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await storageKey(true), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(config)), cipher.final()]);
  const temporary = `${configFile}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
      cipher: data.toString('base64')}), {flag: 'wx', mode: 0o600});
    await rename(temporary, configFile);
    stored = config;
  } finally {
    await rm(temporary, {force: true});
  }
}
