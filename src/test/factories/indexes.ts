export interface IndexShape {
  key: string;
  unique: boolean;
  partial: boolean;
}

/** The part of a Mongoose model an index check needs (any model fits). */
interface Indexed {
  init(): Promise<unknown>;
  createIndexes(): Promise<unknown>;
  collection: {
    indexes(): Promise<
      Array<{ name?: string; key: object; unique?: boolean; partialFilterExpression?: object }>
    >;
  };
}

/** Builds the model's indexes, then lists them as {key 'a,b', unique, partial} (no _id). */
export async function indexesOf(model: Indexed): Promise<IndexShape[]> {
  await model.init();
  await model.createIndexes();
  const list = await model.collection.indexes();
  return list
    .filter((index) => index.name !== '_id_')
    .map((index) => ({
      key: Object.keys(index.key).join(','),
      unique: index.unique === true,
      partial: index.partialFilterExpression !== undefined,
    }));
}
