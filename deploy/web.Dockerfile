# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS build
WORKDIR /repo
RUN npm install -g pnpm@12.30.1
ARG VITE_OMNORY_API_URL
ARG VITE_OMNORY_MODELS_URL
ENV VITE_OMNORY_API_URL=$VITE_OMNORY_API_URL VITE_OMNORY_MODELS_URL=$VITE_OMNORY_MODELS_URL
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm --filter @omnory/web build

FROM caddy:2.10-alpine
ARG CADDYFILE=deploy/Caddyfile
COPY ${CADDYFILE} /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
