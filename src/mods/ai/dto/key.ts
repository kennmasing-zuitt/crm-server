import type { FieldIssue } from '../../../core/errors/AppError.js';
import type { AiProvider } from '../../../generated/graphql.js';
import { isAllowedModel, isProvider, PROVIDERS } from '../service/providers.js';

export const KEY_MIN = 20;
export const KEY_MAX = 400;
/** Printable ASCII without spaces: every provider key fits, and no header can be split. */
const KEY_SHAPE = /^[\x21-\x7e]+$/;

export interface KeyInput {
  provider: AiProvider;
  model: string;
  key: string;
}

/**
 * POST /ai/key body: {provider, key, model?}. Hand-written instead of zod so that no message can
 * ever quote the submitted key: every message below is fixed text.
 */
export function parseKeyBody(body: unknown): { value: KeyInput } | { fields: FieldIssue[] } {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const fields: FieldIssue[] = [];
  const provider = input.provider;
  if (!isProvider(provider)) {
    fields.push({ path: 'provider', rule: 'invalid', message: 'Choose a provider from the list.' });
  }
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (!key) fields.push({ path: 'key', rule: 'required', message: 'Required.' });
  else if (key.length < KEY_MIN || key.length > KEY_MAX || !KEY_SHAPE.test(key)) {
    fields.push({ path: 'key', rule: 'invalid', message: 'Not a valid key.' });
  }
  const unknownField = Object.keys(input).find((k) => !['provider', 'key', 'model'].includes(k));
  if (unknownField !== undefined) {
    fields.push({ path: 'body', rule: 'invalid', message: 'Send provider, key and model only.' });
  }
  if (!isProvider(provider) || fields.length) return { fields };
  const model = input.model ?? null;
  if (model !== null && !isAllowedModel(provider, model)) {
    return {
      fields: [{ path: 'model', rule: 'invalid', message: 'Choose a model from the list.' }],
    };
  }
  return { value: { provider, key, model: model ?? PROVIDERS[provider].models[0] } };
}
