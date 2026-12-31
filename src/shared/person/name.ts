import type { PersonNameData } from '../../core/graphql/context.js';

/** "Juan Miguel Santos Garcia Jr." : given, middle, family, suffix in reading order. */
export function displayName(name: PersonNameData): string {
  return [name.given, name.middle, name.family, name.suffix]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
}

/** The GraphQL PersonName DTO of a stored name. */
export function toPersonName(name: PersonNameData) {
  return {
    given: name.given,
    middle: name.middle ?? null,
    family: name.family,
    suffix: name.suffix ?? null,
    display: displayName(name),
  };
}
