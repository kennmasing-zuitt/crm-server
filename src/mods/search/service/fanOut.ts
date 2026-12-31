import type { PortCaller } from '../../../core/graphql/context.js';
import { RECORD_TYPES, type RecordType, type SearchHit } from '../../../core/ports.js';
import type { SearchProvider } from '../../../core/providers.js';

export type SearchProviders = Readonly<Partial<Record<RecordType, SearchProvider>>>;

/**
 * search(q): asks every provider for the requested types at once. Each provider applies its own
 * read key and scope (a caller without the key gets []). Hits are grouped in RecordType order,
 * at most `first` per type; a hit of another type than its provider's is dropped.
 */
export async function fanOut(
  ctx: PortCaller,
  providers: SearchProviders,
  q: string,
  types: readonly RecordType[] | null,
  first: number,
): Promise<SearchHit[]> {
  const wanted = RECORD_TYPES.filter((type) => (types ? types.includes(type) : true));
  const answers = await Promise.all(
    wanted.map(async (type) => {
      const provider = providers[type];
      if (!provider) return [];
      const hits = await provider(ctx, q, first);
      return hits.filter((hit) => hit.type === type).slice(0, first);
    }),
  );
  return answers.flat();
}
