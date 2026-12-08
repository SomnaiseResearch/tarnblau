# syntax=docker/dockerfile:1.7
# Two runtime images from one build:
#   server: API, engine, dispatcher and inbound service (the command picks the service)
#   web:    the Next.js website and app as a standalone server
ARG NODE_IMAGE=node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1

# Workspace manifests only, so dependency layers are cached until a lockfile changes.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/dispatcher/package.json apps/dispatcher/
COPY apps/engine/package.json apps/engine/
COPY apps/form-robot/package.json apps/form-robot/
COPY apps/inbound/package.json apps/inbound/
COPY apps/web/package.json apps/web/
COPY packages/catalog/package.json packages/catalog/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/documents/package.json packages/documents/
COPY packages/mail/package.json packages/mail/
COPY packages/platform/package.json packages/platform/
COPY packages/security/package.json packages/security/

FROM manifests AS server-deps
RUN npm ci --omit=dev --no-audit --no-fund \
      --workspace @tarnblau/api --workspace @tarnblau/engine \
      --workspace @tarnblau/dispatcher --workspace @tarnblau/inbound --workspace @tarnblau/form-robot

FROM manifests AS build-deps
RUN npm ci --include=dev --no-audit --no-fund

FROM build-deps AS web-build
# The commit the image is built from, shown on the open source page (for example: git rev-parse HEAD).
ARG TB_SOURCE_REVISION=
ENV TB_SOURCE_REVISION=${TB_SOURCE_REVISION}
# Pages Next renders at build time carry the website's origin (canonical links, hreflang, the sitemap), the app's
# origin (links into the app) and the brand; pass the values the instance runs with. Empty means the defaults.
ARG TB_PUBLIC_ORIGIN=
ARG TB_APP_ORIGIN=
ARG TB_BRAND_NAME=
ENV TB_PUBLIC_ORIGIN=${TB_PUBLIC_ORIGIN} TB_APP_ORIGIN=${TB_APP_ORIGIN} TB_BRAND_NAME=${TB_BRAND_NAME}
COPY . .
RUN npm run build --workspace @tarnblau/web

FROM base AS server
COPY --from=server-deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages ./packages
COPY apps/api/package.json apps/api/
COPY apps/api/src apps/api/src
COPY apps/engine/package.json apps/engine/
COPY apps/engine/src apps/engine/src
COPY apps/dispatcher/package.json apps/dispatcher/
COPY apps/dispatcher/src apps/dispatcher/src
COPY apps/inbound/package.json apps/inbound/
COPY apps/inbound/src apps/inbound/src
USER node
ENV TB_BIND=0.0.0.0
# Node 24 runs the TypeScript sources directly (erasable syntax only).
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning"]
CMD ["apps/api/src/main.ts"]

# Form robot (Compose profile "robot"): the server's dependencies plus a headless Chromium and its system libraries.
FROM base AS form-robot
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=server-deps /app/node_modules ./node_modules
RUN node node_modules/playwright-core/cli.js install --with-deps --only-shell chromium \
  && rm -rf /var/lib/apt/lists/*
COPY package.json ./
COPY packages ./packages
COPY apps/form-robot/package.json apps/form-robot/
COPY apps/form-robot/src apps/form-robot/src
USER node
ENV TB_BIND=0.0.0.0 HOME=/tmp
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning"]
CMD ["apps/form-robot/src/main.ts"]

FROM base AS web
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build /app/apps/web/public ./apps/web/public
COPY --from=web-build /app/apps/web/content ./apps/web/content
WORKDIR /app/apps/web
USER node
ENV PORT=3000 HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
