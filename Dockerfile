# ---- deps: install all dependencies once (needed to compile TS) ----
FROM node:22.23.1-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma/schema.prisma ./prisma/schema.prisma
# Uses pnpm-workspace.yaml's own build-script allowlist — safer than
# --dangerously-allow-all-builds.
RUN pnpm install --frozen-lockfile

# ---- build: compile Nest + generate Prisma client, then drop devDeps ----
FROM node:22.23.1-alpine AS builder
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Placeholder — prisma generate requires DATABASE_URL to be set, but
# never actually connects to it during build.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public"
RUN pnpm run build
# KNOWN ISSUE: prune keeps `prisma` + ~150MB of its CLI/Studio tooling
# alive (peer dependency of @prisma/client). Real fix needs a
# peerDependencyRules change in pnpm-workspace.yaml — not done here.
RUN pnpm prune --prod --ignore-scripts

# ---- runner: minimal production image ----
FROM node:22.23.1-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -g 1001 -S nodejs && adduser -S nestjs -u 1001

COPY --from=builder --chown=nestjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nestjs:nodejs /app/dist ./dist
COPY --from=builder --chown=nestjs:nodejs /app/prisma ./prisma
COPY --chown=nestjs:nodejs package.json ./

# Pre-create and chown the storage root. A named volume mounted onto a path that
# already exists in the image inherits that path's ownership, which is what makes
# it writable by uid 1001. Without a volume here, generated drawings vanish on
# every container replacement while their DB rows survive (each becomes a 404).
RUN mkdir -p /app/var/storage && chown -R nestjs:nodejs /app/var

USER nestjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/api/v1/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "dist/main"]
