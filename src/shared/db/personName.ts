import { Schema } from 'mongoose';

import { valueOptions } from '../../core/db/schema.js';

export const NAME_LIMITS = { given: 60, middle: 60, family: 60, suffix: 10 } as const;

/** Embedded person name (users; later contacts). Lengths are after trim + NFC. */
export const personNameSchema = new Schema(
  {
    given: { type: String, required: true, minlength: 1, maxlength: NAME_LIMITS.given },
    middle: { type: String, maxlength: NAME_LIMITS.middle },
    family: { type: String, required: true, minlength: 1, maxlength: NAME_LIMITS.family },
    suffix: { type: String, maxlength: NAME_LIMITS.suffix },
  },
  valueOptions,
);
