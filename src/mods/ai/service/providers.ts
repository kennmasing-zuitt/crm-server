import type { AiProvider } from '../../../generated/graphql.js';

/**
 * The four providers and their fixed hosts (DECISIONS row 4, plan C section 6). No visitor-supplied
 * URL exists anywhere: the host comes from here, the model from the allow-list below.
 */
export interface ProviderDef {
  host: string;
  /** Allow-listed models; the first is the default. */
  models: readonly [string, ...string[]];
}

// Model ids checked against each provider's public model and deprecation pages on 2026-12-31
// (crm-work/reports/staff-int-server.md lists the sources). Only active models with no shutdown
// date: claude-sonnet-4-5 was retired 2026-11-30, gemini-2.5-flash shut down 2026-12-01 and
// gpt-4o-mini / gpt-4.1-mini shut down 2027-01-14, so none of them is offered.
export const PROVIDERS: Readonly<Record<AiProvider, ProviderDef>> = {
  ANTHROPIC: { host: 'api.anthropic.com', models: ['claude-haiku-5-5', 'claude-haiku-4-5'] },
  OPENAI: { host: 'api.openai.com', models: ['gpt-6-luna', 'gpt-6.1-terra'] },
  GEMINI: {
    host: 'generativelanguage.googleapis.com',
    models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  },
  OPENROUTER: {
    host: 'openrouter.ai',
    models: ['openai/gpt-6-luna', 'anthropic/claude-haiku-5.5', 'google/gemini-3.8-flash'],
  },
};

export const AI_PROVIDERS = Object.keys(PROVIDERS) as AiProvider[];

/** Every host the adapters may call. A URL on any other host is refused before fetch. */
export const ALLOWED_HOSTS: ReadonlySet<string> = new Set(
  Object.values(PROVIDERS).map((def) => def.host),
);

export const isProvider = (value: unknown): value is AiProvider =>
  typeof value === 'string' && (AI_PROVIDERS as string[]).includes(value);

export const isAllowedModel = (provider: AiProvider, model: unknown): model is string =>
  typeof model === 'string' && PROVIDERS[provider].models.includes(model);
