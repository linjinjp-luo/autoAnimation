import {z} from 'zod';

const errorBody = z.object({code: z.string().optional(), message: z.string().optional(), error: z.object({
  code: z.union([z.string(), z.number()]).optional(), type: z.string().optional(), status: z.string().optional(),
  message: z.string().optional(), details: z.array(z.object({retryDelay: z.string().optional(),
    violations: z.array(z.object({quotaId: z.string().optional(), quotaMetric: z.string().optional(),
      quotaValue: z.union([z.string(), z.number()]).optional()})).optional()})).optional(),
}).optional()});

async function readError(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 32_768) return undefined;
      chunks.push(value);
    }
    return errorBody.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8'))).data;
  } catch {
    return undefined;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function retrySeconds(header: string | null, retryDelay?: string) {
  const seconds = header && !/^\d+(?:\.\d+)?$/.test(header)
    ? (Date.parse(header) - Date.now()) / 1000 : Number(header ?? retryDelay?.match(/^(\d+(?:\.\d+)?)s$/)?.[1]);
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 86_400 ? Math.ceil(seconds) : undefined;
}

export async function aiHttpError(response: Response) {
  const status = response.status;
  if (status === 402) {
    void response.body?.cancel().catch(() => {});
    return new Error('AI 服务余额不足（HTTP 402）。请检查服务商控制台的余额与计费设置。');
  }
  if (status !== 429) {
    void response.body?.cancel().catch(() => {});
    return new Error(`AI 服务返回 HTTP ${status}`);
  }

  const body = await readError(response);
  const error = body?.error;
  const details = error?.details ?? [];
  const violations = details.flatMap(item => item.violations ?? []);
  const code = [body?.code, error?.code, error?.type, error?.status].join(' ');
  const message = error?.message ?? body?.message ?? '';
  const quotaIds = violations.map(item => `${item.quotaId ?? ''} ${item.quotaMetric ?? ''}`).join(' ');
  const freeTier = /free.?tier/i.test(quotaIds + ' ' + message);
  const zeroLimit = violations.some(item => String(item.quotaValue) === '0') || /\blimit\s*:\s*0\b/i.test(message);
  if (zeroLimit) return new Error(`AI 服务额度为 0（HTTP 429）。请检查当前项目是否有权调用所选模型${freeTier ? '，以及免费层资格或计费状态' : '，以及配额与计费状态'}。`);
  if (/insufficient[_ .-]*(quota|balance|funds|credit)|billing[_ .-]*(hard[_ .-]*limit|not[_ .-]*active)|spend[_ .-]*limit|budget[_ .-]*exceeded/i.test(code) ||
      /insufficient (balance|funds|credits)|spend cap|prepaid balance|check your plan and billing details/i.test(message) && !quotaIds) {
    return new Error('AI 服务额度不足或已达消费上限（HTTP 429）。请到服务商控制台核对该密钥所属项目的余额、计费和消费上限。');
  }
  if (/per.?day|daily/i.test(quotaIds)) return new Error('AI 服务已达到每日调用额度（HTTP 429）。请查看服务商控制台的重置时间，或切换到其他有额度的服务。');

  const retry = retrySeconds(response.headers.get('retry-after'), details.find(item => item.retryDelay)?.retryDelay);
  const wait = retry ? `服务商建议等待 ${retry} 秒后手动重试。` : '请稍后手动重试。';
  if (/rate.?limit|throttl|too.?many.?requests|concurrency/i.test(code) || /per.?minute|per.?second/i.test(quotaIds)) {
    return new Error(`AI 服务触发速率或并发限制（HTTP 429）。${wait}`);
  }
  return new Error(`AI 服务返回 HTTP 429，未给出可识别的具体原因。请在服务商控制台检查模型额度和速率限制。${retry ? wait : ''}`);
}
