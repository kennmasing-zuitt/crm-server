import type { Schema } from 'mongoose';

/** Query option naming the locked fields one reviewed service may change, e.g. the role. */
export interface UnlockOption {
  unlockFields?: readonly string[];
}

/**
 * Makes fields unchangeable through update operations. The schema option `immutable: true`
 * covers document.save(); updateOne / updateMany / findOneAndUpdate need this hook as well. The
 * one service allowed to change such a field passes `{ unlockFields: ['<field>'] }` as a query
 * option; every other update that touches it throws.
 */
export function lockFields(schema: Schema, fields: readonly string[]): void {
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
    const update = this.getUpdate();
    const unlocked = (this.getOptions() as UnlockOption).unlockFields ?? [];
    const touches = (field: string) =>
      Array.isArray(update)
        ? JSON.stringify(update).includes(field)
        : Object.entries(update ?? {}).some(
            ([key, value]) =>
              key === field ||
              (key.startsWith('$') &&
                typeof value === 'object' &&
                value !== null &&
                field in value),
          );
    const touched = fields.find((field) => !unlocked.includes(field) && touches(field));
    if (touched) throw new Error(`${touched} is immutable: it is fixed at creation.`);
  });
  // document.save() of an existing document never changes a locked field.
  schema.pre('save', function () {
    if (this.isNew) return;
    const touched = fields.find((field) => this.isModified(field));
    if (touched) throw new Error(`${touched} is immutable: it is fixed at creation.`);
  });
}
