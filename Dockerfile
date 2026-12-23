# Stage 1: Build Vite frontend bundle and compile server TypeScript
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json tsconfig*.json vite.config.ts index.html about.html ./
COPY public/ ./public/
COPY src/ ./src/
COPY server/ ./server/

RUN npm ci && npm run build && ./node_modules/.bin/tsc -p tsconfig.server.json && printf '{"type":"commonjs"}\n' > dist-server/package.json

# Stage 2: Minimal non-root runtime (signaling relay + built static frontend)
FROM node:20-alpine AS runner
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

ENV NODE_ENV=production
ENV PORT=8787

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD sh -c "wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT}/health || exit 1"

CMD ["node", "dist-server/signaling.js"]
