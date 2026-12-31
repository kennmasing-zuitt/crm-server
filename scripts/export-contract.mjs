// Writes the generated contract files (plan C section 3) from their single sources:
//   contract/permissions.json     <- src/mods/roles/table.ts
//   contract/errors.json          <- src/core/errors/codes.ts
//   contract/timeline-kinds.json  <- src/mods/timeline/kinds.ts
// Called by scripts/compose-schema.mjs (npm run gen). The three sources import nothing, so Node
// loads them with its built-in type stripping (Node >= 22.18). The files are committed: the
// client copies them byte for byte (contract:pull), and src/test/contract.test.ts fails when a
// committed file differs from its source.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function load(path) {
  try {
    return await import(pathToFileURL(path).href);
  } catch (error) {
    if (error?.code === 'ERR_UNKNOWN_FILE_EXTENSION') {
      throw new Error(
        `Loading ${path} needs Node >= 22.18 (type stripping). You run ${process.version}.`,
        { cause: error },
      );
    }
    throw error;
  }
}

/** Writes only when the content changed, so a no-op gen leaves file times alone. */
function write(path, content) {
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return;
  writeFileSync(path, content);
}

export async function exportContract() {
  mkdirSync('contract', { recursive: true });
  const table = await load('src/mods/roles/table.ts');
  write('contract/permissions.json', json(table.permissionsContract()));
  const codes = await load('src/core/errors/codes.ts');
  write('contract/errors.json', json({ codes: [...codes.ERROR_CODES] }));
  if (existsSync('src/mods/timeline/kinds.ts')) {
    const kinds = await load('src/mods/timeline/kinds.ts');
    const list = kinds.TIMELINE_KINDS.map((kind) => ({ kind, ...kinds.TIMELINE_KIND_INFO[kind] }));
    write('contract/timeline-kinds.json', json({ kinds: list }));
  }
}
