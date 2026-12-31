import type { CodegenConfig } from '@graphql-codegen/cli';

// Server types from the composed SDL. Output is gitignored; `npm run gen` rebuilds it.
// Rule: no field resolvers. A root resolver returns the complete DTO, so no mappers are listed here.
const config: CodegenConfig = {
  schema: 'schema.graphql',
  emitLegacyCommonJSImports: false,
  generates: {
    'src/generated/graphql.ts': {
      plugins: ['typescript', 'typescript-resolvers'],
      config: {
        contextType: '../core/graphql/context.js#RequestContext',
        useTypeImports: true,
        enumsAsTypes: true,
        maybeValue: 'T | null | undefined',
        scalars: { ID: 'string', DateTime: 'Date', Date: 'string', Centavos: 'number' },
      },
    },
  },
};

export default config;
