import { buildSchema, getNamedType, type GraphQLField, isNonNullType, isObjectType } from 'graphql';
import { describe, expect, it } from 'vitest';

import { readSchema } from '../graph.js';

// DECISIONS 16 (2B): record people fields return UserRef {id, name}; AccountOption (with roleKey
// and team) stays only in the permission-gated pickers.
const schema = buildSchema(readSchema());

/** Type.field -> non-null? Every person output field on a record. */
const RECORD_PEOPLE: Record<string, boolean> = {
  'Activity.assignee': false,
  'Activity.owner': true,
  'Company.owner': true,
  'Contact.owner': true,
  'Deal.owner': true,
  'Segment.owner': true,
  'Ticket.assignee': false,
  'TicketMessage.author': true,
};

const PICKERS = ['Query.assignableOwners', 'Query.supportAgents', 'TicketRouting.agents'];

/** Every output field (root fields included) whose named type is `typeName`. */
function fieldsOfType(typeName: string): string[] {
  return Object.values(schema.getTypeMap())
    .filter((type) => isObjectType(type) && !type.name.startsWith('__'))
    .flatMap((type) =>
      isObjectType(type)
        ? Object.values(type.getFields() as Record<string, GraphQLField<unknown, unknown>>)
            .filter((field) => getNamedType(field.type).name === typeName)
            .map((field) => `${type.name}.${field.name}`)
        : [],
    )
    .sort();
}

function fieldOf(path: string) {
  const [typeName = '', fieldName = ''] = path.split('.');
  const type = schema.getType(typeName);
  return isObjectType(type) ? type.getFields()[fieldName] : undefined;
}

describe('UserRef on record owner, assignee and author fields', () => {
  it('UserRef has exactly id and name, both non-null', () => {
    const type = schema.getType('UserRef');
    expect(isObjectType(type)).toBe(true);
    const fields = isObjectType(type) ? Object.values(type.getFields()) : [];
    expect(fields.map((f) => `${f.name}: ${String(f.type)}`)).toEqual(['id: ID!', 'name: String!']);
  });

  it.each(Object.entries(RECORD_PEOPLE))('%s returns UserRef (non-null: %s)', (path, required) => {
    const field = fieldOf(path);
    expect(field, path).toBeDefined();
    expect(getNamedType(field!.type).name).toBe('UserRef');
    expect(isNonNullType(field!.type)).toBe(required);
  });

  it('UserRef is used by exactly the record people fields', () => {
    expect(fieldsOfType('UserRef')).toEqual(Object.keys(RECORD_PEOPLE).sort());
  });

  it('AccountOption is left only on the permission-gated pickers', () => {
    expect(fieldsOfType('AccountOption')).toEqual([...PICKERS].sort());
  });

  it('a ticket message carries no separate authorId or authorName', () => {
    const type = schema.getType('TicketMessage');
    const names = isObjectType(type) ? Object.keys(type.getFields()) : [];
    expect(names).not.toContain('authorId');
    expect(names).not.toContain('authorName');
  });
});
