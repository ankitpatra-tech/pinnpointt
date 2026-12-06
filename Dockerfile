# Stage 1: Build Vite frontend bundle
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json tsconfig*.json vite.config.ts index.html about.html ./
COPY public/ ./public/
COPY src/ ./src/

RUN npm ci && npm run build

# Stage 2: Minimal runtime (signaling relay + built static frontend)
FROM node:20-alpine AS runner
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY server/ ./server/
COPY tsconfig.json ./

ENV NODE_ENV=production
ENV PORT=8787

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD sh -c "wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT}/health || exit 1"

CMD ["./node_modules/.bin/tsx", "server/signaling.ts"]
