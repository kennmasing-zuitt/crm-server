import type { ContactRow } from '../dto/contact.map.js';
import type { ContactForm } from '../dto/contact.zod.js';
import { contactTokens } from './tokens.js';

/** Optional fields of the form; an absent one is unset ("replaces every field of the form"). */
const OPTIONAL = [
  'email',
  'phone',
  'jobTitle',
  'companyId',
  'source',
  'birthDate',
  'gender',
  'city',
  'province',
] as const;
const sameName = (a: ContactForm['name'], b: ContactRow['name']) =>
  a.given === b.given &&
  a.family === b.family &&
  (a.middle ?? null) === (b.middle ?? null) &&
  (a.suffix ?? null) === (b.suffix ?? null);
const asText = (value: unknown) =>
  value === undefined || value === null ? undefined : String(value);

/** $set / $unset for a full-form write, and the names of the fields that change (updates). */
export function contactChanges(form: ContactForm, ownerId: string, current?: ContactRow) {
  const name = {
    given: form.name.given,
    family: form.name.family,
    ...(form.name.middle ? { middle: form.name.middle } : {}),
    ...(form.name.suffix ? { suffix: form.name.suffix } : {}),
  };
  const set: Record<string, unknown> = {
    name,
    ownerId,
    lifecycle: form.lifecycle,
    country: form.country,
    tags: form.tags,
    searchTokens: contactTokens({ name, email: form.email, phone: form.phone }),
  };
  const unset: Record<string, ''> = {};
  const changed: string[] = [];
  if (current) {
    if (!sameName(form.name, current.name)) changed.push('name');
    if (String(current.ownerId) !== ownerId) changed.push('ownerId');
    if (current.lifecycle !== form.lifecycle) changed.push('lifecycle');
    if (current.country !== form.country) changed.push('country');
    if (current.tags.join('\n') !== form.tags.join('\n')) changed.push('tags');
  }
  for (const field of OPTIONAL) {
    const next = form[field];
    if (next === undefined) unset[field] = '';
    else set[field] = next;
    if (current && asText(current[field]) !== asText(next)) changed.push(field);
  }
  return { set, unset, changed };
}
