# Build from the repository root:  docker build -f apps/server/Dockerfile .
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN pnpm install --frozen-lockfile --filter @earshare/server...
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm --filter @earshare/server build

FROM node:22-slim
# Link imports need ffmpeg and yt-dlp. yt-dlp must stay current as YouTube changes:
# on Render, "Clear build cache & deploy" pulls the newest release (or pin one with YTDLP_VERSION).
ARG YTDLP_VERSION=latest
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
 && if [ "$YTDLP_VERSION" = "latest" ]; then YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux; \
    else YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/download/$YTDLP_VERSION/yt-dlp_linux; fi \
 && curl -fsSL "$YTDLP_URL" -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && yt-dlp --version \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /repo/apps/server/dist ./dist
EXPOSE 8080
CMD ["node", "dist/index.js"]
