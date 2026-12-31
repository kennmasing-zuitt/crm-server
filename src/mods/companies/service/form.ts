import type { CompanyRow } from '../dto/company.map.js';
import type { CompanyForm } from '../dto/company.zod.js';
import { uniqueTokens, wordTokens } from './text.js';

/** The optional form fields; an absent one is unset ("replaces every field of the form"). */
const OPTIONAL = ['domain', 'industry', 'size', 'city', 'province', 'phone'] as const;

/** Lowercased name words and the domain (plus its labels): the prefix-search tokens. */
export function companyTokens(name: string, domain?: string | null): string[] {
  const host = domain ? [domain, domain.replace(/^www\./, '')] : [];
  return uniqueTokens([...wordTokens(name), ...host]);
}

/** $set / $unset for a full-form write, and the names of the fields that change. */
export function companyChanges(form: CompanyForm, ownerId: string, current?: CompanyRow) {
  const set: Record<string, unknown> = { name: form.name, ownerId };
  const unset: Record<string, ''> = {};
  const changed: string[] = [];
  if (!current || current.name !== form.name) changed.push('name');
  if (!current || String(current.ownerId) !== ownerId) changed.push('ownerId');
  for (const field of OPTIONAL) {
    const next = form[field];
    const before = current?.[field] ?? undefined;
    if (next === undefined) unset[field] = '';
    else set[field] = next;
    if (current && before !== next) changed.push(field);
  }
  set.searchTokens = companyTokens(form.name, form.domain);
  return { set, unset, changed: current ? changed : [] };
}
