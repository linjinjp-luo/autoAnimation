import {readFile} from 'node:fs/promises';
import {z} from 'zod';

export const text = z.string().refine(value => value.trim().length > 0 && value.isWellFormed(), 'Expected nonempty Unicode text');
export const expressions = ['neutral', 'smile', 'surprised'] as const;
export const mouths = ['closed', 'small', 'open'] as const;
export const sides = ['left', 'right'] as const;
export const shots = ['counter_two_shot', 'reaction_closeup', 'prop_closeup'] as const;
const emotions = ['neutral', 'happy', 'surprised', 'nervous'] as const;
const duration = z.number().int().min(1).max(10000);

const teachingBase = z.object({
  term: text, reading: text, zh: text, pos: z.enum(['noun', 'verb', 'adjective']),
  trigger: z.enum(['line_start', 'line_end']), durationMs: z.number().int().min(200).max(5000),
});
const teaching = z.discriminatedUnion('effect', [
  teachingBase.extend({effect: z.literal('card'), prop: text.optional()}).strict(),
  teachingBase.extend({effect: z.literal('prop_closeup'), prop: text}).strict(),
  teachingBase.extend({effect: z.literal('action_demo'), prop: text}).strict(),
  teachingBase.extend({effect: z.literal('size_compare'), prop: text}).strict(),
]);

const dialogue = z.object({
  type: z.literal('dialogue'), speaker: z.enum(sides), ja: text, zh: text,
  spokenJa: text.optional(), jaReading: text.optional(), emotion: z.enum(emotions).optional(),
  expression: z.enum(expressions).optional(),
  action: z.enum(['idle', 'nod', 'shake_head']).default('idle'),
  shot: z.enum(['counter_two_shot', 'reaction_closeup']).default('counter_two_shot'),
  teaching: teaching.optional(),
}).strict();

const scene = z.object({
  id: text, background: text, cast: z.object({left: text, right: text}).strict(),
  locationTag: text.optional(),
  voiceOverrides: z.object({left: text.optional(), right: text.optional()}).strict().optional(),
  beats: z.array(z.discriminatedUnion('type', [
    dialogue,
    z.object({type: z.literal('pause'), durationMs: duration}).strict(),
    z.object({type: z.literal('insert'), prop: text, durationMs: duration}).strict(),
  ])).min(1),
}).strict();

export const scriptSchema = z.object({
  schemaVersion: z.literal(1), title: text, scenes: z.array(scene).min(1),
}).strict().superRefine(({scenes}, context) => {
  const seen = new Set<string>();
  scenes.forEach(({id}, index) => {
    if (seen.has(id)) context.addIssue({code: 'custom', path: ['scenes', index, 'id'], message: 'Duplicate scene ID'});
    seen.add(id);
  });
});

export type Script = z.infer<typeof scriptSchema>;
export type Dialogue = z.infer<typeof dialogue>;
export type Teaching = z.infer<typeof teaching>;
export type Expression = typeof expressions[number];
export type Mouth = typeof mouths[number];
export type Side = typeof sides[number];

const emotionExpressions: Record<typeof emotions[number], Expression> = {
  neutral: 'neutral', happy: 'smile', surprised: 'surprised', nervous: 'neutral',
};

export function resolveExpression(beat: Dialogue): Expression {
  return beat.expression ?? emotionExpressions[beat.emotion ?? 'neutral'];
}

export function pointer(path: (string | number)[]) {
  return path.map(part => '/' + String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join('') || '/';
}

export class Invalid extends Error {
  constructor(file: string, path: (string | number)[], reason: string) {
    super(`${file} ${pointer(path)}: ${reason}`);
  }
}

export async function loadJson<T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
  let raw: unknown;
  try {
    const bytes = await readFile(file);
    raw = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch (error) {
    throw new Invalid(file, [], String(error));
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue.code === 'unrecognized_keys' ? [...issue.path, issue.keys[0]] : issue.path;
  throw new Invalid(file, path, issue.message);
}
