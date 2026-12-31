import type { SecretKey } from '../service/secretKey.js';

/** The one shape every provider adapter implements (plan C section 6). */
export interface CompletionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
}

export type Complete = (
  key: SecretKey,
  model: string,
  request: CompletionRequest,
) => Promise<string>;

/** Longest text handed back to the client. */
export const MAX_TEXT = 6000;

/** The text of a completion, trimmed and capped, or null when there is none. */
export function finish(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const out = text.trim();
  return out ? out.slice(0, MAX_TEXT) : null;
}

type Bag = Record<string, unknown>;
export const bag = (value: unknown): Bag =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Bag) : {};
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
