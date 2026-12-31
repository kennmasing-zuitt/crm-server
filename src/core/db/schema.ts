import { Schema } from 'mongoose';

/** House options for every collection: timestamps, and unknown fields are an error. */
export const baseOptions = { timestamps: true, strict: 'throw' } as const;

/** Options for embedded value objects (no own _id, no timestamps). */
export const valueOptions = { _id: false, strict: 'throw' } as const;

export const ObjectId = Schema.Types.ObjectId;

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
