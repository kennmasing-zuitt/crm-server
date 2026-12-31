import { AppError } from '../../../core/errors/AppError.js';
import { logger } from '../../../core/log/logger.js';
import type { AiProvider } from '../../../generated/graphql.js';
import { ALLOWED_HOSTS } from '../service/providers.js';

export const TIMEOUT_MS = 30_000;

/** What an adapter learns about a refused call: the status, and the parsed body for adapters
 * that must look inside it to tell a bad key (Gemini answers 400). Never forwarded or logged. */
export interface Refusal {
  status: number;
  body: unknown;
}

const providerError = (message: string) => new AppError('AI_PROVIDER_ERROR', message);
export const keyRejected = () =>
  new AppError('AI_KEY_REJECTED', 'The AI provider did not accept the key.');

/** Maps a refused call to an error code. The provider's own words never reach the client. */
export function refusalError(status: number): AppError {
  if (status === 401 || status === 403) return keyRejected();
  if (status === 429) return providerError('The AI provider is limiting requests. Try later.');
  if (status === 402)
    return providerError('The AI provider refused the request (billing or quota).');
  if (status >= 500) return providerError('The AI provider is not answering. Try later.');
  return providerError('The AI provider refused the request.');
}

/** True only for https on an allow-listed host, default port, no credentials in the URL. */
export function isAllowedUrl(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    ALLOWED_HOSTS.has(url.hostname) &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  );
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * POST JSON to a provider. Refuses any URL off the allow-list before fetch runs. redirect:'error'
 * (a redirect could carry the key elsewhere), a timeout, and no error ever carries the request,
 * the response body or a cause: only a code and a fixed message.
 */
export async function postJson(
  provider: AiProvider,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  classify: (refusal: Refusal) => AppError = (r) => refusalError(r.status),
): Promise<unknown> {
  const target = new URL(url);
  if (!isAllowedUrl(target)) {
    logger.error('ai call to an unlisted host refused', { provider, host: target.hostname });
    throw providerError('The AI provider is not allowed.');
  }
  let res: Response;
  try {
    res = await fetch(target, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : 'unknown';
    logger.warn('ai provider unreachable', { provider, failure: name });
    throw providerError('The AI provider could not be reached. Try later.');
  }
  if (!res.ok) {
    const refusal = { status: res.status, body: await readJson(res) };
    logger.warn('ai provider refused', { provider, status: res.status });
    throw classify(refusal);
  }
  const json = await readJson(res);
  if (json === null) throw unreadable();
  return json;
}

export const unreadable = () =>
  providerError('The AI provider sent an answer that could not be read.');
