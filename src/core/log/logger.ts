// The one logger (graft 2). Every server log line goes through redact(): no request variables,
// bodies, passwords, codes, tokens, cookies or API keys ever reach stdout/stderr, even when an
// error message quotes them. console.* is banned elsewhere in src by eslint (no-console).

const SECRET_KEY =
  /^(variables|body|query|password|newPassword|currentPassword|secret|manualKey|token|stepUpCode|code|otp|totp|key|apiKey|authorization|cookie|set-cookie|qrSvg|otpauthUrl)$|password|secret|token|apikey/i;
// Shapes of secrets that may hide inside free text (error messages, provider bodies).
const SECRET_TEXT: readonly RegExp[] = [
  /«[^»]*»\S*/g,
  /\bsk-[A-Za-z0-9_-]{6,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{6,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  /\bAIza[0-9A-Za-z_-]{16,}/g,
  /\bBearer\s+\S+/gi,
  /\botpauth:\/\/\S+/gi,
  /\b\d{6}\b/g,
];
const MAX_TEXT = 500;
const MAX_DEPTH = 4;
export const REDACTED = '[redacted]';

export function redactText(text: string): string {
  let out = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
  for (const pattern of SECRET_TEXT) out = out.replace(pattern, REDACTED);
  return out;
}

function redactError(error: Error, depth: number): Record<string, unknown> {
  const extra = error as Error & { code?: unknown; type?: unknown; status?: unknown };
  const frames = (error.stack ?? '').split('\n').slice(1, 8).join('\n');
  return {
    name: error.name,
    message: redactText(error.message),
    ...(typeof extra.code === 'string' || typeof extra.code === 'number'
      ? { code: extra.code }
      : {}),
    ...(typeof extra.type === 'string' ? { type: extra.type } : {}),
    ...(frames ? { stack: redactText(frames) } : {}),
    ...(error.cause !== undefined && depth < MAX_DEPTH
      ? { cause: redact(error.cause, depth + 1) }
      : {}),
  };
}

/** A copy safe to log: secret-named keys dropped, secret-shaped text masked, depth capped. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return redactError(value, depth);
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return '[nested]';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? REDACTED : redact(item, depth + 1);
  }
  return out;
}

type Level = 'info' | 'warn' | 'error';

function write(level: Level, message: string, meta?: Record<string, unknown>): void {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    level,
    msg: redactText(message),
    ...(meta ? (redact(meta) as Record<string, unknown>) : {}),
  });
  if (level === 'error') console.error(line);
  else console.log(line);
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => write('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => write('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => write('error', message, meta),
};
