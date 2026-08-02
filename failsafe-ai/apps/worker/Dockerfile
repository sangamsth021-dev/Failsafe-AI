FROM node:22-slim AS base
WORKDIR /repo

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

COPY packages ./packages
COPY apps/worker ./apps/worker

WORKDIR /repo/apps/worker
CMD ["npx", "tsx", "src/index.ts"]
