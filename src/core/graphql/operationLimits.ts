import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';

export interface OperationLimits {
  /** Distinct root-field selections per operation (aliases count as separate fields). */
  maxRootFields: number;
  /** Aliased fields anywhere in the operation, fragments expanded. */
  maxAliases: number;
}

/** Graft 6: max 10 root fields and 30 aliases per operation. Depth 8 is depthLimit's job. */
export const OPERATION_LIMITS: OperationLimits = { maxRootFields: 10, maxAliases: 30 };

/** Validation rule: refuses an operation with too many root fields or aliases. */
export function operationLimits(limits: OperationLimits = OPERATION_LIMITS) {
  return (context: ValidationContext): ASTVisitor => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION)
        fragments.set(definition.name.value, definition);
    }

    // Root fields: fields at the top level, through inline and named fragments.
    const rootFields = (set: SelectionSetNode, seen: ReadonlySet<string>): number =>
      set.selections.reduce((count, selection) => {
        if (selection.kind === Kind.FIELD) return count + 1;
        if (selection.kind === Kind.INLINE_FRAGMENT)
          return count + rootFields(selection.selectionSet, seen);
        const fragment = fragments.get(selection.name.value);
        if (!fragment || seen.has(selection.name.value)) return count;
        return count + rootFields(fragment.selectionSet, new Set(seen).add(selection.name.value));
      }, 0);

    const aliases = (set: SelectionSetNode | undefined, seen: ReadonlySet<string>): number => {
      if (!set) return 0;
      let count = 0;
      for (const selection of set.selections) {
        if (selection.kind === Kind.FIELD) {
          count += (selection.alias ? 1 : 0) + aliases(selection.selectionSet, seen);
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          count += aliases(selection.selectionSet, seen);
        } else if (!seen.has(selection.name.value)) {
          const fragment = fragments.get(selection.name.value);
          count += aliases(fragment?.selectionSet, new Set(seen).add(selection.name.value));
        }
      }
      return count;
    };

    const refuse = (message: string, node: never) =>
      context.reportError(
        new GraphQLError(message, {
          nodes: node,
          extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
        }),
      );

    return {
      OperationDefinition(node) {
        const roots = rootFields(node.selectionSet, new Set());
        if (roots > limits.maxRootFields) {
          refuse(
            `The operation selects ${roots} root fields; the limit is ${limits.maxRootFields}.`,
            node as never,
          );
        }
        const used = aliases(node.selectionSet, new Set());
        if (used > limits.maxAliases) {
          refuse(
            `The operation uses ${used} aliases; the limit is ${limits.maxAliases}.`,
            node as never,
          );
        }
      },
    };
  };
}
