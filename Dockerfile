# Multi-stage build — final image has no source, no build tools, no devDeps.
# Build:  docker build -t workshop-mcp .
# Run:    docker run --rm -p 3300:3300 --env-file .env workshop-mcp

# ---- builder ---------------------------------------------------------------
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci

COPY src ./src
RUN npm run build

# ---- runtime ---------------------------------------------------------------
FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3300
EXPOSE 3300

# Only production deps in the final image.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# Run as non-root.
USER node

# /health is a cheap liveness check — no auth, no DB, just "is the process up".
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:${PORT}/health || exit 1

CMD ["node", "dist/server-http.js"]
