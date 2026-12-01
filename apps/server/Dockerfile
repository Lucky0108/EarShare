# Build from the repository root:  docker build -f apps/server/Dockerfile .
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN pnpm install --frozen-lockfile --filter @musync/server...
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm --filter @musync/server build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /repo/apps/server/dist ./dist
EXPOSE 8080
CMD ["node", "dist/index.js"]
