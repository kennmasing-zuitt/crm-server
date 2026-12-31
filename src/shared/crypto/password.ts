import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';

// argon2id with the OWASP minimum (m = 19456 KiB, t = 2, p = 1). The PHC string carries its
// parameters, so they can be raised here and old hashes are rehashed on the next sign-in.
// Swapping the library is a change to this file only.
const PARAMS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/;

/** NFKC so the same password typed on different keyboards hashes the same. */
export const normalizePassword = (password: string) => password.normalize('NFKC');

export function hashPassword(password: string): Promise<string> {
  return argonHash(normalizePassword(password), PARAMS);
}

export async function verifyPassword(phc: string, password: string): Promise<boolean> {
  try {
    return await argonVerify(phc, normalizePassword(password));
  } catch {
    return false;
  }
}

export function needsRehash(phc: string): boolean {
  const match = PHC.exec(phc);
  if (!match) return true;
  return (
    Number(match[1]) < PARAMS.memoryCost ||
    Number(match[2]) < PARAMS.timeCost ||
    Number(match[3]) < PARAMS.parallelism
  );
}

let dummy: Promise<string> | undefined;
/** Spends the same work as a real check when the email is unknown (no timing oracle). */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummy ??= hashPassword('no account has this password');
  await verifyPassword(await dummy, password);
  return false;
}
