# ── Etapa de build: instala dependencias y genera el cliente Prisma ──
FROM node:20-alpine AS build
WORKDIR /app

# Instala openssl (requerido por el binario de Prisma en Alpine)
RUN apk add --no-cache openssl

COPY package*.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate

# ── Etapa de producción: imagen liviana ──
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --omit=dev

# Copia el cliente Prisma generado y el código
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY prisma ./prisma
COPY src ./src
COPY scripts ./scripts
COPY public ./public

EXPOSE 3000

# Al arrancar aplica migraciones, siembra datos base y levanta el servidor
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && node src/server.js"]
