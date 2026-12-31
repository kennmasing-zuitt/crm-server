import { z } from 'zod';

import { RECORD_TYPES } from '../../../core/ports.js';
import { text } from '../../../shared/validation/fields.js';

export const SEARCH_MAX_PER_TYPE = 8;

export const SearchArgs = z.object({
  q: text(60, 2),
  types: z.preprocess(
    (v) => v ?? null,
    z.array(z.enum(RECORD_TYPES)).max(RECORD_TYPES.length).nullable(),
  ),
  first: z.preprocess(
    (v) => v ?? SEARCH_MAX_PER_TYPE,
    z.number().int().min(1).max(SEARCH_MAX_PER_TYPE),
  ),
});
