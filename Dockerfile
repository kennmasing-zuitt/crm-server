# CRM API image (GraphQL). The client is its own image (crm-client).
# Settings come from the environment at run time (names in src/core/config/env.ts);
# nothing is set here except NODE_ENV, HOST and PORT.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# prebuild runs `npm run gen` (schema + generated types), then tsc
RUN npm run build

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# The composed GraphQL schema, read at boot from the package root (src/compose/graph.ts)
COPY --from=build --chown=node:node /app/schema.graphql ./schema.graphql
USER node
EXPOSE 4000
# Up = /graphql answers (any status below 500; a GET without the client header is refused by design)
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/graphql').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node", "dist/server.js"]
