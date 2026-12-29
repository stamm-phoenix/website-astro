FROM oven/bun:1.4.5 AS bun
FROM node:24-bookworm-slim AS base
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo/app
COPY app/package.json app/bun.lock ./
FROM base AS prod
RUN bun install --production --frozen-lockfile
FROM base AS build
COPY web/package.json web/bun.lock ../web/
COPY api/package.json api/bun.lock ../api/
RUN bun install --frozen-lockfile && bun install --cwd ../api --frozen-lockfile && bun install --cwd ../web --frozen-lockfile
COPY api ../api
COPY web ../web
COPY app .
ARG BUILD_COMMIT_SHA
ARG CONTENT_SOURCE=mock
ARG CONTENT_STRICT
ENV BUILD_COMMIT_SHA=$BUILD_COMMIT_SHA
ARG PREBUILT=false
RUN if [ "$PREBUILT" = true ]; then test -f ../web/dist/index.html; else bun run --cwd ../web build; fi && bun run build
# The pages rendered per request (app/src/lib/server/livePages.ts); the static build is their fallback
RUN bun run --cwd ../web build:live

ARG INCLUDE_DEV=false
RUN if [ "$INCLUDE_DEV" = true ]; then mv ../web/dist ../web/dist-public && CONTENT_SOURCE=mock CONTENT_STRICT=1 bun run --cwd ../web build && mv ../web/dist ../web/dist-dev && mv ../web/dist-public ../web/dist; else mkdir ../web/dist-dev; fi

FROM node:24-bookworm-slim AS runtime
WORKDIR /repo/app
ENV NODE_ENV=production PORT=3000 PROTOCOL_HEADER=x-forwarded-proto BODY_SIZE_LIMIT=40M
COPY --from=prod --chown=node:node /repo/app/node_modules ./node_modules
RUN ln -s /repo/app/node_modules /repo/node_modules
COPY --from=build --chown=node:node /repo/app/build ./build
COPY --from=build --chown=node:node /repo/web/dist ../web/dist
COPY --from=build --chown=node:node /repo/web/dist-dev ../web/dist-dev
COPY --from=build --chown=node:node /repo/web/dist-live ../web/dist-live
COPY --from=build --chown=node:node /repo/api/dist/bundle/protokoll-pdf-worker.js ../api/dist/bundle/
COPY --chown=node:node api/assets ../api/assets
COPY --chown=node:node app/package.json ./
COPY --chown=node:node app/scripts/check-server.mjs app/scripts/check-build.mjs app/scripts/check-dev.mjs ./scripts/
USER node
ARG INCLUDE_DEV=false
RUN node scripts/check-build.mjs && node scripts/check-server.mjs && if [ "$INCLUDE_DEV" = true ]; then node scripts/check-dev.mjs; fi
EXPOSE 3000
CMD ["node", "build/index.js"]

FROM build AS mock-build
RUN bun run bundle:mock
FROM runtime AS mock
COPY --chown=node:node --from=mock-build /repo/web/dev/mock-data/mock.mjs ../web/dev/mock-data/
COPY --chown=node:node web/dev/mock-data/beispielvideo.webm ../web/dev/mock-data/
COPY --chown=node:node api/migrations/seed/essensplanung ../api/migrations/seed/essensplanung/
COPY --chown=node:node app/scripts/mock.mjs app/scripts/mock-origin.mjs ./scripts/
ENV HOST=0.0.0.0
CMD ["node", "scripts/mock.mjs"]

FROM runtime AS production
