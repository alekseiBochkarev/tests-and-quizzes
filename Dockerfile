# syntax=docker/dockerfile:1
#
# Образ приложения для staging (OPS-01).
#
# Здесь две цели:
#   runner — то, что работает в проде: standalone-сборка Next.js без исходников
#            и dev-зависимостей, процесс под непривилегированным пользователем;
#   tools  — образ с полным node_modules, Prisma CLI и скриптами репозитория.
#            Им пользуются одноразовые задачи: миграции и загрузка контента.
#
# Секреты в образ не попадают: значения окружения приходят из compose,
# а на этапе сборки стоят только заглушки для валидации env в lib/env.ts.

FROM node:24-alpine AS base
WORKDIR /app
# libc6-compat нужен Next.js на Alpine, openssl — Prisma CLI.
RUN apk add --no-cache libc6-compat openssl
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Заглушки передаются только на время команд: в слое ENV их не остаётся,
# а рантайм получает настоящие значения из окружения.
RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build?schema=public" \
    npx prisma generate
RUN APP_ENV=local \
    APP_URL=http://localhost:3000 \
    DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build?schema=public" \
    AUTH_SECRET=build-only-secret-0123456789-abcdefghijklmnop \
    npm run build

# Полный образ для миграций и контентных команд (не для постоянной работы).
# Собран из `deps`, а не из `build`: Prisma CLI нужен только schema/migrations,
# а скрипты контента работают с `pg` и TS-модулями напрямую (Node 24).
FROM deps AS tools
COPY . .
CMD ["node", "--version"]

FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
# Шрифты для OG-карточек читаются из process.cwd()/assets. Обычно они уже
# попадают в standalone через трассировку, но явная копия — дешёвая страховка.
COPY --from=build --chown=nextjs:nodejs /app/assets ./assets

# Страховка для Prisma 7: рантайм-файлы клиента должны быть рядом с server.js,
# даже если трассировщик Next.js не включил их в standalone.
COPY --from=build --chown=nextjs:nodejs /app/node_modules/@prisma/client/runtime ./node_modules/@prisma/client/runtime

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
