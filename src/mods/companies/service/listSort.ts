import { AppError } from '../../../core/errors/AppError.js';
import { afterFilter, decodeCursor, encodeCursor, NAME_COLLATION } from './cursor.js';

// List order for contacts(…, sort) and companies(…, sort) (DECISIONS 20): name A-Z, most
// recently active first (no activity last), newest first. Every order ends on _id, so a page
// boundary is exact, and the opaque keyset cursor names its order: a cursor from another order
// is VALIDATION_ERROR on `cursor`.

export const LIST_SORTS = ['NAME_ASC', 'LAST_ACTIVITY_DESC', 'CREATED_DESC'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

interface SortableRow {
  /** An ObjectId (lean rows type it as unknown). */
  _id: unknown;
  createdAt: Date;
  lastActivityAt?: Date | null;
}

export interface ListOrder<R> {
  sort: Record<string, 1 | -1>;
  /** NAME_COLLATION for the name order; none for the date orders (dates do not collate). */
  collation: typeof NAME_COLLATION | null;
  /** The "after this cursor" filter. */
  after(cursor: string): Record<string, unknown>;
  cursorOf(row: R): string;
}

const invalidCursor = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
  });

function nameOrder<R extends SortableRow>(
  fields: readonly string[],
  namesOf: (row: R) => string[],
): ListOrder<R> {
  return {
    sort: { ...Object.fromEntries(fields.map((f) => [f, 1 as const])), _id: 1 },
    collation: NAME_COLLATION,
    after(cursor) {
      const { values, id } = decodeCursor(cursor, fields.length + 1);
      if (values[0] !== 'NAME_ASC') throw invalidCursor();
      return afterFilter(fields, values.slice(1), id);
    },
    cursorOf: (row) => encodeCursor(['NAME_ASC', ...namesOf(row)], String(row._id)),
  };
}

function dateOrder<R extends SortableRow>(
  sort: Exclude<ListSort, 'NAME_ASC'>,
  field: 'createdAt' | 'lastActivityAt',
): ListOrder<R> {
  return {
    sort: { [field]: -1, _id: -1 },
    collation: null,
    after(cursor) {
      const { values, id } = decodeCursor(cursor, 2);
      if (values[0] !== sort) throw invalidCursor();
      // '' = the row had no date: only rows without one, further down by id, are left.
      if (values[1] === '') {
        if (field === 'createdAt') throw invalidCursor();
        return { [field]: null, _id: { $lt: id } };
      }
      const at = new Date(values[1]!);
      if (Number.isNaN(at.getTime()) || at.toISOString() !== values[1]) throw invalidCursor();
      const or: Record<string, unknown>[] = [
        { [field]: { $lt: at } },
        { [field]: at, _id: { $lt: id } },
      ];
      // Descending, rows without a date come last.
      if (field === 'lastActivityAt') or.push({ [field]: null });
      return { $or: or };
    },
    cursorOf: (row) => encodeCursor([sort, row[field]?.toISOString() ?? ''], String(row._id)),
  };
}

/** The sort, collation and keyset cursor of one list order. */
export function listOrder<R extends SortableRow>(
  sort: ListSort,
  nameFields: readonly string[],
  namesOf: (row: R) => string[],
): ListOrder<R> {
  if (sort === 'LAST_ACTIVITY_DESC') return dateOrder(sort, 'lastActivityAt');
  if (sort === 'CREATED_DESC') return dateOrder(sort, 'createdAt');
  return nameOrder(nameFields, namesOf);
}
