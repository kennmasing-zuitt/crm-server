import type { Schema } from 'mongoose';

/**
 * Makes fields unchangeable through update operations. The schema option `immutable: true`
 * covers document.save(); updateOne / updateMany / findOneAndUpdate need this hook as well.
 */
export function lockFields(schema: Schema, fields: readonly string[]): void {
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
    const update = this.getUpdate();
    const touched = fields.find((field) =>
      Array.isArray(update)
        ? JSON.stringify(update).includes(field)
        : Object.entries(update ?? {}).some(
            ([key, value]) =>
              key === field ||
              (key.startsWith('$') &&
                typeof value === 'object' &&
                value !== null &&
                field in value),
          ),
    );
    if (touched) throw new Error(`${touched} is immutable: it is fixed at creation.`);
  });
}
