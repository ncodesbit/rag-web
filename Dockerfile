# syntax=docker/dockerfile:1

# rag-web production image: Next.js standalone server on Node 24, running as a non-root user.
# Runtime configuration (RAG_API_URL, RAG_API_KEY, ...) is read when the server starts,
# so one image works for every environment. Nothing secret is baked in at build time.

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# pnpm version comes from "packageManager" in package.json.
RUN corepack enable
WORKDIR /app

# Dependencies only, so this layer is cached until the lockfile changes.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM node:${NODE_VERSION}-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# The standalone output contains only the files the server needs, including a pruned
# node_modules. Static assets and public/ are copied next to it, as Next expects.
# Application files stay root-owned (read-only for the runtime user); only the
# .next directory is writable, for Next's runtime cache.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN chown node:node .next

# "node" (uid 1000) is the unprivileged user that ships with the official image.
USER node
EXPOSE 3000

# /api/health answers 200 whenever this server is up, reporting rag-service separately.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1

CMD ["node", "server.js"]
