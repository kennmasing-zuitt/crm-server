import type { PortCaller } from '../../core/graphql/context.js';
import type { RecordType, SearchHit } from '../../core/ports.js';
import type { SearchProviders } from './service/fanOut.js';

export type { SearchProviders };

/**
 * Search port: used only by src/compose/context.ts to build ctx.search over the frozen provider
 * registry (src/compose/searchProviders.ts). Feature modules provide search; they never call it.
 */
export interface SearchPort {
  fanOut(
    ctx: PortCaller,
    providers: SearchProviders,
    q: string,
    types: readonly RecordType[] | null,
    first: number,
  ): Promise<SearchHit[]>;
}
