import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { expressMiddleware } from '@as-integrations/express5';
import express from 'express';

import { composeGraph, type GraphOptions } from './compose/graph.js';
import { env } from './core/config/env.js';
import { formatError } from './core/errors/formatError.js';
import type { RequestContext } from './core/graphql/context.js';
import { depthLimit } from './core/graphql/depthLimit.js';
import { bodyErrors, csrfGuard, globalRateLimit, JSON_BODY_LIMIT } from './core/http/security.js';
import { securityHeaders } from './core/http/headers.js';
import { mountClient } from './core/http/static.js';

export const MAX_QUERY_DEPTH = 8;

export interface AppOptions extends GraphOptions {
  /** Default: env.CLIENT_DIST. */
  clientDist?: string;
}

export async function createApp(options: AppOptions = {}) {
  // Throws when a root field has no @auth or no resolver: the server does not boot unguarded.
  const graph = composeGraph(options);

  const apollo = new ApolloServer<RequestContext>({
    typeDefs: graph.typeDefs,
    resolvers: graph.resolvers,
    formatError,
    validationRules: [depthLimit(MAX_QUERY_DEPTH)],
    introspection: env.NODE_ENV !== 'production',
    includeStacktraceInErrorResponses: false,
    allowBatchedHttpRequests: false,
    plugins: [ApolloServerPluginLandingPageDisabled()],
  });
  await apollo.start();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(securityHeaders(env.COOKIE_SECURE));
  app.use(
    '/graphql',
    globalRateLimit(graph.limiters),
    csrfGuard,
    express.json({ limit: JSON_BODY_LIMIT }),
    expressMiddleware(apollo, { context: graph.context }),
  );
  const clientDist = options.clientDist ?? env.CLIENT_DIST;
  if (clientDist) mountClient(app, clientDist);
  app.use(bodyErrors);
  return app;
}
