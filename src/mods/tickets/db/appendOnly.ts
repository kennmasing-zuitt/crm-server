import type { Schema } from 'mongoose';

/** Every update and delete through the model throws; only inserts are allowed (as audit_events). */
export function appendOnly(schema: Schema, collection: string): void {
  const refuse = () => {
    throw new Error(`${collection} is append-only.`);
  };
  schema.pre(
    [
      'updateOne',
      'updateMany',
      'findOneAndUpdate',
      'replaceOne',
      'findOneAndReplace',
      'deleteOne',
      'deleteMany',
      'findOneAndDelete',
    ],
    refuse,
  );
  schema.pre('deleteOne', { document: true, query: false }, refuse);
  schema.pre('updateOne', { document: true, query: false }, refuse);
  schema.pre('save', function () {
    if (!this.isNew) refuse();
  });
}
