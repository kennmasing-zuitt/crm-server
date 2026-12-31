import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/graphql/context.js';
import type { OutboxPage } from '../../../generated/graphql.js';
import { maskContactFields } from '../../roles/index.js';
import { type OutboxMessage, OutboxMessageModel } from '../db/outboxMessage.model.js';

type Row = OutboxMessage & { _id: Types.ObjectId; createdAt: Date };

const badCursor = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
  });

const encode = (row: Row) =>
  Buffer.from(`${row.createdAt.toISOString()}|${String(row._id)}`, 'utf8').toString('base64url');

function decode(raw: string) {
  const [iso = '', id = ''] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const at = new Date(iso);
  if (Number.isNaN(at.getTime()) || id.length !== 24 || !Types.ObjectId.isValid(id)) {
    throw badCursor();
  }
  return { at, id: new Types.ObjectId(id) };
}

export interface OutboxArgsData {
  source?: { kind: 'CAMPAIGN' | 'CSAT'; id: string };
  cursor?: string;
  first: number;
}

/**
 * outbox: HELD messages newest first, optionally for one campaign or ticket. outbox:read is A for
 * every holder (the guard checks it). `to` goes through the roles masking helper like every
 * contact email (Support Admin sees it masked); toContact only when the caller may read it.
 */
export async function listOutbox(ctx: PortCaller, args: OutboxArgsData): Promise<OutboxPage> {
  const where: Record<string, unknown>[] = [];
  if (args.source) {
    where.push({
      'source.kind': args.source.kind,
      'source.id': new Types.ObjectId(args.source.id),
    });
  }
  if (args.cursor) {
    const after = decode(args.cursor);
    where.push({
      $or: [{ createdAt: { $lt: after.at } }, { createdAt: after.at, _id: { $lt: after.id } }],
    });
  }
  const rows = await OutboxMessageModel.find(where.length ? { $and: where } : {})
    .sort({ createdAt: -1, _id: -1 })
    .limit(args.first + 1)
    .lean<Row[]>();
  const items = rows.slice(0, args.first);
  const contacts = items.flatMap((r) =>
    r.toContactId ? [{ type: 'CONTACT' as const, id: String(r.toContactId) }] : [],
  );
  const readable = new Map(
    (await ctx.records.describe(contacts)).map((ref) => [ref.id, ref] as const),
  );
  const last = items.at(-1);
  return {
    items: items.map((r) => ({
      id: String(r._id),
      to: maskContactFields(ctx, { email: r.to }).email ?? '',
      toContact: r.toContactId ? (readable.get(String(r.toContactId)) ?? null) : null,
      subject: r.subject,
      bodyText: r.bodyText,
      source: { kind: r.source.kind, id: String(r.source.id) },
      status: r.status,
      createdAt: r.createdAt,
    })),
    nextCursor: rows.length > args.first && last ? encode(last) : null,
  };
}
