# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# Hot reload; docker-compose.dev.yml mounts the sources.
FROM deps AS dev
RUN mkdir -p .next && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["npx", "next", "dev", "--hostname", "0.0.0.0"]

FROM deps AS build
COPY . .
RUN mkdir -p public
RUN --mount=type=cache,target=/app/.next/cache npm run build

FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
