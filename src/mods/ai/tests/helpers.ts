import { randomBytes } from 'node:crypto';

import type { Express } from 'express';
import express from 'express';
import request from 'supertest';
import { vi } from 'vitest';

import { AI_KEY_BODY_LIMIT } from '../../../app.js';
import { composeGraph, type GraphOptions } from '../../../compose/graph.js';
import {
  bodyErrors,
  CLIENT_HEADER,
  CLIENT_HEADER_VALUE,
  csrfGuard,
} from '../../../core/http/security.js';
import { SESSION_COOKIE } from '../../../core/http/sessionCookie.js';
import { RELAXED_LIMITS } from '../../../test/harness.js';
import { aiKeyRoutes } from '../http/route.js';

/** A key of a provider's shape whose random part is what leak checks look for. */
export function canaryKey(prefix = 'sk-proj-') {
  const secret = randomBytes(16).toString('hex');
  return { secret, key: `${prefix}${secret}` };
}

/**
 * The /ai/key mount exactly as app.ts builds it once aiKeyRoutes(graph.context) is wired (see
 * Requests for Staff): CSRF guard, 4 KB JSON, body errors, with the real context builder, so
 * sessions, stages and permissions come from the real auth module and test database.
 */
export function keyApp(options: GraphOptions = {}): Express {
  const graph = composeGraph({ limits: RELAXED_LIMITS, logError: () => {}, ...options });
  const app = express();
  app.post(
    ['/ai/key', '/ai/key/clear'],
    csrfGuard,
    express.json({ limit: AI_KEY_BODY_LIMIT }),
    aiKeyRoutes(graph.context),
  );
  app.use(bodyErrors);
  return app;
}

/** POST a JSON body the way the client does (CSRF header, session cookie). */
export function postKey(
  app: Express,
  cookie: string | null,
  body: unknown,
  path: '/ai/key' | '/ai/key/clear' = '/ai/key',
) {
  const req = request(app)
    .post(path)
    .set(CLIENT_HEADER, CLIENT_HEADER_VALUE)
    .set('Content-Type', 'application/json');
  if (cookie) req.set('Cookie', `${SESSION_COOKIE}=${cookie}`);
  return req.send(typeof body === 'string' ? body : JSON.stringify(body));
}

export interface SeenCall {
  url: string;
  init: RequestInit;
  headers: Record<string, string>;
  body: string;
}

/** Replaces global fetch: records every call and answers with `reply` (status + JSON body). */
export function stubFetch(reply: (call: SeenCall) => { status: number; body: unknown }) {
  const calls: SeenCall[] = [];
  const fake = vi.fn(async (input: URL | string, init: RequestInit = {}) => {
    const call: SeenCall = {
      url: String(input),
      init,
      headers: Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
          k.toLowerCase(),
          v,
        ]),
      ),
      body: typeof init.body === 'string' ? init.body : '',
    };
    calls.push(call);
    const { status, body } = reply(call);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fake);
  return { calls, fake };
}

/** Each provider's success body for `text`. */
export const okBody = {
  ANTHROPIC: (text: string) => ({ content: [{ type: 'text', text }] }),
  OPENAI: (text: string) => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
  OPENROUTER: (text: string) => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
  GEMINI: (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] }),
} as const;
