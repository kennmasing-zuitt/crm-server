import {
  type GraphQLArgument,
  type GraphQLField,
  type GraphQLInputType,
  type GraphQLSchema,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isScalarType,
  isRequiredInputField,
  getNamedType,
  isLeafType,
} from 'graphql';

const SCALARS: Record<string, unknown> = {
  String: 'Pagsusuri ng sistema',
  ID: '64d000000000000000000001',
  Int: 1,
  Float: 1.5,
  Boolean: true,
  DateTime: '2027-01-11T01:00:00.000Z',
  Date: '2027-01-11',
};

/** A value that passes GraphQL type validation for any input type (required fields only). */
export function dummyValue(type: GraphQLInputType): unknown {
  if (isNonNullType(type)) return dummyValue(type.ofType);
  if (isListType(type)) return [dummyValue(type.ofType)];
  if (isScalarType(type)) return SCALARS[type.name];
  if (isEnumType(type)) return type.getValues()[0]!.name;
  if (isInputObjectType(type)) {
    return Object.fromEntries(
      Object.values(type.getFields())
        .filter(isRequiredInputField)
        .map((field) => [field.name, dummyValue(field.type)]),
    );
  }
  throw new Error(`No dummy value for ${String(type)}`);
}

const required = (arg: GraphQLArgument) =>
  isNonNullType(arg.type) && arg.defaultValue === undefined;

/**
 * A valid operation calling one root field with dummy arguments, so a schema-driven test can
 * call every field without knowing it: `mutation ($a0: ID!) { cancelAppointment(id: $a0) { __typename } }`.
 */
export function operationFor(kind: 'query' | 'mutation', field: GraphQLField<unknown, unknown>) {
  const args = field.args.filter(required);
  const declarations = args.map((arg, i) => `$a${i}: ${String(arg.type)}`).join(', ');
  const passed = args.map((arg, i) => `${arg.name}: $a${i}`).join(', ');
  const selection = isLeafType(getNamedType(field.type)) ? '' : ' { __typename }';
  const query = `${kind}${declarations ? ` (${declarations})` : ''} { ${field.name}${
    passed ? `(${passed})` : ''
  }${selection} }`;
  const variables = Object.fromEntries(args.map((arg, i) => [`a${i}`, dummyValue(arg.type)]));
  return { query, variables };
}

export const rootFields = (schema: GraphQLSchema, type: 'Query' | 'Mutation') =>
  Object.values(
    (type === 'Query' ? schema.getQueryType() : schema.getMutationType())?.getFields() ?? {},
  );
