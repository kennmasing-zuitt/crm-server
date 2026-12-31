import mongoose from 'mongoose';

import { env } from '../config/env.js';

export interface ConnectOptions {
  uri?: string;
  /** Overrides the database named in the URI (tests use one database per file). */
  dbName?: string;
}

/** Connects the default mongoose connection and builds every registered model's indexes. */
export async function connectDb(options: ConnectOptions = {}): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(options.uri ?? env.MONGO_URI, {
    dbName: options.dbName,
    serverSelectionTimeoutMS: 5000,
  });
  await ensureIndexes();
  return mongoose;
}

/** Unique and partial indexes carry rules (one account per email); wait for them. */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
