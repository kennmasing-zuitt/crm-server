import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { expressMiddleware } from '@as-integrations/express5';
import express from 'express';

import { composeGraph, type GraphOptions } from './compose/graph.js';
import { env } from './core/config/env.js';
import { formatError } from './core/errors/formatError.js';
import type { RequestContext } from './core/graphql/context.js';
import { depthLimit } from './core/graphql/depthLimit.js';
import { operationLimits } from './core/graphql/operationLimits.js';
import { bodyErrors, csrfGuard, globalRateLimit, JSON_BODY_LIMIT } from './core/http/security.js';
import { securityHeaders } from './core/http/headers.js';
import { mountClient } from './core/http/static.js';
import { logger } from './core/log/logger.js';
import { aiKeyRoutes } from './mods/ai/index.js';
import { csatRoutes } from './mods/tickets/index.js';

export const MAX_QUERY_DEPTH = 8;
export const AI_KEY_BODY_LIMIT = '4kb';

/** Apollo's own log lines go through the redacting logger too (never raw requests). */
const apolloLogger = {
  debug: () => {},
  info: (...parts: unknown[]) => logger.info('apollo', { parts }),
  warn: (...parts: unknown[]) => logger.warn('apollo', { parts }),
  error: (...parts: unknown[]) => logger.error('apollo', { parts }),
};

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
    logger: apolloLogger,
    validationRules: [depthLimit(MAX_QUERY_DEPTH), operationLimits()],
    // Graft 6: the schema is not served outside development.
    introspection: env.NODE_ENV === 'development',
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
  // Graft 1: the AI key arrives only here, never as a GraphQL variable. Same CSRF guard; a small
  // body limit (a key and a model name). The router checks the session (ai:use, FULL).
  app.post(
    ['/ai/key', '/ai/key/clear'],
    globalRateLimit(graph.limiters),
    csrfGuard,
    express.json({ limit: AI_KEY_BODY_LIMIT }),
    aiKeyRoutes(graph.context),
  );
  // The public CSAT survey (DECISIONS 19): no session. POST takes the same CSRF guard as every JSON
  // route (graft 5); GET answers JSON only when asked, so the survey page itself still loads.
  // The router has its own per-IP limit and error handler and logs nothing (the path holds the token).
  const csat = csatRoutes(graph.customerTimeline);
  app.get('/csat/:token', globalRateLimit(graph.limiters), csat);
  app.post('/csat/:token', globalRateLimit(graph.limiters), csrfGuard, csat);
  const clientDist = options.clientDist ?? env.CLIENT_DIST;
  if (clientDist) mountClient(app, clientDist);
  app.use(bodyErrors);
  return app;
}
