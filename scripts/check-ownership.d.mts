// Types for the parts of check-ownership.mjs that tests import.
export const PLATFORM_MODULES: readonly string[];
export function isOwned(path: string, globs: readonly string[]): boolean;
export function isFrozen(path: string, globs: readonly string[]): boolean;
export function coverage(
  files: readonly string[],
  owners: Readonly<Record<string, readonly string[]>>,
): { unowned: string[]; doubled: string[] };
