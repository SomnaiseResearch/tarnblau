ARG NODE_IMAGE=node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS web-build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.base.json ./
COPY src ./src
RUN npm run build:web

FROM base AS relay
COPY package.json ./
COPY deploy/forward.ts ./deploy/
USER node
ENTRYPOINT ["node", "deploy/forward.ts"]

FROM base AS broker-worker
COPY package.json ./
COPY services/broker-worker.ts services/container-start.ts services/dispatch-config.ts services/production-check.ts services/production-health.ts services/resend-delivery.ts services/restore-guard.ts services/validation.ts ./services/
USER node
CMD ["node", "services/broker-worker.ts"]

FROM base AS application
RUN install -d -o node -g node -m 0700 /var/lib/vergissmich/workspace \
    && install -o node -g node -m 0600 /dev/null /var/lib/vergissmich/workspace/.volume
ENV PRIVACY_DATA=/var/lib/vergissmich/workspace
COPY package.json ./
COPY --from=dependencies /app/node_modules ./node_modules
COPY services ./services
COPY public ./public
COPY --from=web-build /app/public/build ./public/build
COPY src/account/copy.ts src/account/render.ts ./src/account/
COPY src/shared/icons.ts src/shared/broker-catalog.ts src/shared/event-sync.ts ./src/shared/
COPY data ./data
RUN chmod 0644 ./data/candidates.json
USER node
CMD ["node", "services/api.ts"]
