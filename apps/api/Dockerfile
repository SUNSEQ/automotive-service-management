# Build context is the repository root (see docker-compose.yml).
# Both stages use node:22-alpine (musl) so native modules (argon2, prisma engines)
# built here run unchanged in the runtime image.
FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache openssl && npm install -g pnpm@12.11.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api...
COPY packages/shared packages/shared
COPY apps/api apps/api
# prebuild builds @asm/shared and generates the Prisma client
RUN pnpm --filter api build

# Runtime keeps the prisma CLI and tsx (dev dependencies) so the container can run
# `prisma migrate deploy` and the TypeScript seed on start.
FROM node:22-alpine AS runtime
WORKDIR /app
# Chromium renders the estimate PDF (playwright-core launches it via CHROMIUM_PATH).
RUN apk add --no-cache openssl chromium nss freetype harfbuzz ttf-freefont
ENV NODE_ENV=production
ENV CHROMIUM_PATH=/usr/bin/chromium
COPY --from=build /app /app
WORKDIR /app/apps/api
COPY apps/api/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
USER node
EXPOSE 3000
ENTRYPOINT ["docker-entrypoint.sh"]
