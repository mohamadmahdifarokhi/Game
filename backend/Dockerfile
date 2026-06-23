# syntax=docker/dockerfile:1

# Backend (NestJS) container image for the Telegram Mini Game Platform.
# Build context MUST be the monorepo root so the shared-types workspace
# package (@tmg/shared-types) is available during install/build.
#
#   docker build -f backend/Dockerfile -t tmg-backend .

# ---------- Stage 1: install + build ----------
FROM node:20-alpine AS builder
WORKDIR /app

# Copy workspace manifests first to maximize layer caching.
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

# Install all workspace dependencies (shared-types is needed to build backend).
RUN npm ci

# Copy sources needed to build the backend and its shared dependency.
COPY packages/shared-types packages/shared-types
COPY backend backend

# Build shared-types first, then the backend.
RUN npm run build --workspace packages/shared-types \
  && npm run build --workspace backend

# ---------- Stage 2: production runtime ----------
FROM node:20-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app

# Copy manifests and install production dependencies only.
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev

# Bring in the compiled shared-types and backend artifacts.
COPY --from=builder /app/packages/shared-types/dist packages/shared-types/dist
COPY --from=builder /app/backend/dist backend/dist

# Run as the non-root user shipped with the node image.
USER node

EXPOSE 3000
CMD ["node", "backend/dist/main.js"]
