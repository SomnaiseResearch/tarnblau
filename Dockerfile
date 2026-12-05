ARG NODE_IMAGE=node:24.23.0-bookworm-slim
FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS relay
COPY deploy/forward.mjs ./deploy/
USER node
ENTRYPOINT ["node", "deploy/forward.mjs"]

FROM base AS broker-worker
COPY package.json ./
COPY services/broker-worker.js services/dispatch-config.js services/production-check.js services/resend-delivery.js ./services/
USER node
CMD ["node", "services/broker-worker.js"]

FROM base AS application
RUN install -d -o node -g node -m 0700 /var/lib/vergissmich/workspace \
    && install -o node -g node -m 0600 /dev/null /var/lib/vergissmich/workspace/.volume
ENV PRIVACY_DATA=/var/lib/vergissmich/workspace
COPY package.json ./
COPY --from=dependencies /app/node_modules ./node_modules
COPY services ./services
COPY public ./public
COPY data ./data
USER node
CMD ["node", "services/api.js"]
