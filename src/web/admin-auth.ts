import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {z} from 'zod';

const derive = promisify(scrypt);
const cookieName = 'animation_admin';
const lifetime = 60 * 60 * 1000;
const waitAfterFailures = 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const equalHex = (a: string, b: string) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const cookie = (value: string, seconds: number) => `${cookieName}=${value}; Path=/ops/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
const record = z.object({salt: z.string().regex(/^[a-f0-9]{32}$/), password: z.string().regex(/^[a-f0-9]{64}$/),
  recovery: z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();
type Credential = z.infer<typeof record>;
const shortCode = () => randomBytes(24).toString('base64url');

async function passwordHash(password: string, salt: string) {
  return (await derive(password, Buffer.from(salt, 'hex'), 32) as Buffer).toString('hex');
}

export async function createAdminAuth(directory: string, legacyPassword?: string) {
  const accountFile = join(directory, 'admin-account.json');
  const setupFile = join(directory, 'setup-code.txt');
  await mkdir(directory, {recursive: true, mode: 0o700});
  const raw = await readFile(accountFile, 'utf8').catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  });
  let account: Credential | undefined = raw ? record.parse(JSON.parse(raw)) : undefined;
  let setupHash: string | undefined;
  const sessions = new Map<string, number>();
  let failed = 0;
  let pauseUntil = 0;
  let mutating = false;

  async function persist(password: string, recovery?: string) {
    const salt = randomBytes(16).toString('hex');
    const next = {salt, password: await passwordHash(password, salt), recovery: recovery ? hash(recovery) : undefined};
    const temp = `${accountFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(next), {flag: 'wx', mode: 0o600});
      await rename(temp, accountFile);
      account = next;
      sessions.clear();
    } finally { await rm(temp, {force: true}); }
  }

  if (!account && legacyPassword) {
    if (legacyPassword.length < 12 || legacyPassword.length > 512) throw new Error('旧的 ANIMATION_ADMIN_PASSWORD 需要 12～512 个字符');
    await persist(legacyPassword);
  }
  if (!account) {
    try { await writeFile(setupFile, shortCode() + '\n', {flag: 'wx', mode: 0o600}); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    setupHash = hash((await readFile(setupFile, 'utf8')).trim());
  } else {
    await rm(setupFile, {force: true}).catch(() => {});
  }

  function token(req: IncomingMessage) {
    return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  }
  function authorized(req: IncomingMessage) {
    const current = token(req);
    return Boolean(current && (sessions.get(current) ?? 0) > Date.now());
  }
  function logout(req: IncomingMessage, res: ServerResponse) {
    const current = token(req);
    if (current) sessions.delete(current);
    res.setHeader('Set-Cookie', cookie('', 0));
  }
  function reject() {
    if (++failed >= 5) { failed = 0; pauseUntil = Date.now() + waitAfterFailures; }
    return 401;
  }
  async function change(res: ServerResponse, password: string, verify: () => boolean | Promise<boolean>) {
    if (Date.now() < pauseUntil) return {status: 429};
    if (mutating) return {status: 409};
    mutating = true;
    try {
      if (!(await verify())) return {status: reject()};
      const recoveryCode = shortCode();
      await persist(password, recoveryCode);
      failed = 0;
      setupHash = undefined;
      await rm(setupFile, {force: true}).catch(() => {});
      res.setHeader('Set-Cookie', cookie('', 0));
      return {status: 200, recoveryCode};
    } finally { mutating = false; }
  }

  return {
    initialized: () => Boolean(account),
    setupFile,
    authorized,
    logout,
    async login(req: IncomingMessage, res: ServerResponse, supplied: string) {
      if (!account) return 409;
      if (Date.now() < pauseUntil) return 429;
      const snapshot = account;
      if (!equalHex(snapshot.password, await passwordHash(supplied, snapshot.salt)) || snapshot !== account) return reject();
      failed = 0;
      const now = Date.now();
      for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
      const previous = token(req);
      if (previous) sessions.delete(previous);
      const id = shortCode();
      sessions.set(id, now + lifetime);
      res.setHeader('Set-Cookie', cookie(id, lifetime / 1000));
      return 200;
    },
    async setup(res: ServerResponse, code: string, password: string) {
      if (account) return {status: 409};
      return change(res, password, () => Boolean(setupHash && equalHex(setupHash, hash(code.trim()))));
    },
    async reset(res: ServerResponse, code: string, password: string) {
      if (!account) return {status: 409};
      return change(res, password, () => Boolean(account?.recovery && equalHex(account.recovery, hash(code.trim()))));
    },
    async changePassword(req: IncomingMessage, res: ServerResponse, oldPassword: string, password: string) {
      if (!account || !authorized(req)) return {status: 401};
      const snapshot = account;
      return change(res, password, async () => equalHex(snapshot.password, await passwordHash(oldPassword, snapshot.salt)) && authorized(req));
    },
  };
}
