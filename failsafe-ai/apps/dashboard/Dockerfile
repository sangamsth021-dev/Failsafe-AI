FROM node:22-slim AS build
WORKDIR /repo

# Copy every workspace manifest (not just dashboard's) so npm's workspace
# resolution behaves identically to the api/worker Dockerfiles, even though
# the dashboard itself only depends on react/vite, not the @failsafe-ai/*
# packages — consistency here beats a marginally smaller build context.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/observability/package.json packages/observability/package.json
COPY packages/reliability-kit/package.json packages/reliability-kit/package.json
COPY packages/model-router/package.json packages/model-router/package.json
COPY packages/stripe-client/package.json packages/stripe-client/package.json
COPY packages/db/package.json packages/db/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/dashboard/package.json apps/dashboard/package.json

RUN npm ci

COPY apps/dashboard ./apps/dashboard
WORKDIR /repo/apps/dashboard
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /repo/apps/dashboard/dist /usr/share/nginx/html
COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
