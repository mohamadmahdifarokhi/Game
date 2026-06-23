# syntax=docker/dockerfile:1

# Frontend (React + Vite) container image for the Telegram Mini Game Platform.
# Build context MUST be the monorepo root so the shared-types workspace
# package (@tmg/shared-types) is available during install/build.
#
#   docker build -f frontend/Dockerfile -t tmg-frontend .
#
# The Vite build reads VITE_*-prefixed values at build time, so the API base
# URL is provided as a build argument and defaults to a relative path that the
# bundled nginx reverse-proxies to the backend service.

# ---------- Stage 1: install + build ----------
FROM node:20-alpine AS builder
WORKDIR /app

# Vite inlines VITE_-prefixed env vars at build time.
ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

# Copy workspace manifests first to maximize layer caching.
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN npm ci

# Copy sources needed to build the frontend and its shared dependency.
COPY packages/shared-types packages/shared-types
COPY frontend frontend

# Build shared-types first, then the frontend static bundle.
RUN npm run build --workspace packages/shared-types \
  && npm run build --workspace frontend

# ---------- Stage 2: static file server ----------
FROM nginx:1.27-alpine AS runner

# SPA-friendly nginx config that also proxies /api to the backend service.
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

# Serve the compiled Vite output.
COPY --from=builder /app/frontend/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
