# Multi-stage build for Soroban Abacus Flashcards
FROM node:20-alpine AS base

# Install Python + build tools for the only native addon compiled here:
# better-sqlite3 (node-gyp). No cairo/pango/etc: node-canvas is aliased to
# canvas-mock (package.json) and listed in neverBuiltDependencies (.npmrc), so
# it never compiles; @napi-rs/canvas and sharp ship prebuilt binaries.
RUN apk add --no-cache \
    python3 \
    py3-setuptools \
    make \
    g++

# Install pnpm and turbo
RUN npm install -g pnpm@9.15.4 turbo@1.10.0

WORKDIR /app

# Copy package files for dependency resolution
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json .npmrc ./
COPY apps/web/package.json ./apps/web/
COPY packages/core/client/node/package.json ./packages/core/client/node/
COPY packages/abacus-react/package.json ./packages/abacus-react/
COPY packages/templates/package.json ./packages/templates/
COPY packages/llm-client/package.json ./packages/llm-client/
# pnpm-workspace.yaml lists packages/karaoke-player and apps/web depends on it as
# workspace:*, so --frozen-lockfile cannot resolve the link unless its manifest is
# here too. turbo build --filter=@soroban/web then builds it via dependsOn ^build.
COPY packages/karaoke-player/package.json ./packages/karaoke-player/

# Install ALL dependencies for build stage.
# Mount the Gitea npm token as a buildkit secret (no layer leak) and use a
# temp .npmrc that combines the committed registry mapping with the auth line.
RUN --mount=type=secret,id=gitea_npm_token \
    cp .npmrc /tmp/.npmrc \
    && echo "//git.dev.abaci.one/api/packages/antialias/npm/:_authToken=$(cat /run/secrets/gitea_npm_token)" >> /tmp/.npmrc \
    && NPM_CONFIG_USERCONFIG=/tmp/.npmrc pnpm install --frozen-lockfile

# Builder stage
FROM base AS builder

# Accept git information as build arguments
ARG GIT_COMMIT
ARG GIT_COMMIT_SHORT
ARG GIT_BRANCH
ARG GIT_TAG
ARG GIT_DIRTY
ARG BUILD_TIMESTAMP

# Set as environment variables for build scripts
ENV GIT_COMMIT=${GIT_COMMIT}
ENV GIT_COMMIT_SHORT=${GIT_COMMIT_SHORT}
ENV GIT_BRANCH=${GIT_BRANCH}
ENV GIT_TAG=${GIT_TAG}
ENV GIT_DIRTY=${GIT_DIRTY}
ENV BUILD_TIMESTAMP=${BUILD_TIMESTAMP}

COPY . .

# Generate Panda CSS styled-system before building
RUN cd apps/web && npx @pandacss/dev

# Build using turbo for apps/web and its dependencies
# Increase Node.js heap size to avoid OOM during Next.js build
# NODE_ENV=production so generate-build-info.js reports correct environment
ENV NODE_OPTIONS="--max-old-space-size=8192"
ENV NODE_ENV=production
RUN turbo build --filter=@soroban/web

# The server never reads the build's own cache (webpack's, about 4.3 GB) or its
# trace. Copied with .next, they made every release unpack ~8 GB on the k3s node.
# At run time Next makes .next/cache/images itself when it first needs it.
RUN rm -rf apps/web/.next/cache apps/web/.next/trace

# Production dependencies stage - install only runtime dependencies
# Sharp requires native compilation, so we need build tools
FROM node:20-slim AS deps
WORKDIR /app

# Install build tools needed for sharp and other native modules
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Install pnpm
RUN npm install -g pnpm@9.15.4

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json ./apps/web/
COPY packages/core/client/node/package.json ./packages/core/client/node/
COPY packages/abacus-react/package.json ./packages/abacus-react/
COPY packages/templates/package.json ./packages/templates/
COPY packages/llm-client/package.json ./packages/llm-client/
# Same reason as the build stage: apps/web lists karaoke-player under
# dependencies, so even --prod needs the manifest to resolve the workspace link.
# Like llm-client, the package itself is never copied into the runtime stage —
# Next bundles it at build time.
COPY packages/karaoke-player/package.json ./packages/karaoke-player/

# Install ONLY production dependencies
# Mount the Gitea npm token as a buildkit secret (no layer leak) and use a
# temp .npmrc that combines the committed registry mapping with the auth line.
RUN --mount=type=secret,id=gitea_npm_token \
    cp .npmrc /tmp/.npmrc \
    && echo "//git.dev.abaci.one/api/packages/antialias/npm/:_authToken=$(cat /run/secrets/gitea_npm_token)" >> /tmp/.npmrc \
    && NPM_CONFIG_USERCONFIG=/tmp/.npmrc pnpm install --frozen-lockfile --prod

# Trim the embedding runtime to what this platform loads. onnxruntime-node ships
# binaries for every OS/arch (~290 MB); keep only linux/<this arch>.
# onnxruntime-web is a dependency of @huggingface/transformers, but its Node build
# already bundles the bits it uses and never requires the package (~140 MB).
RUN set -e; \
    ARCH=$(node -p "process.arch"); \
    for bin in node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*; do \
        rm -rf "$bin/darwin" "$bin/win32"; \
        find "$bin/linux" -mindepth 1 -maxdepth 1 ! -name "$ARCH" -exec rm -rf {} +; \
        test -f "$bin/linux/$ARCH/onnxruntime_binding.node"; \
    done; \
    rm -rf node_modules/.pnpm/onnxruntime-web@*/node_modules/onnxruntime-web/dist

# Keep only what this glibc runtime loads (~250 MB less). pnpm installs both libc
# builds of a native package whose manifest names no libc (canvas, libsql,
# sharp's libvips, lightningcss); the runner is Debian, so the musl ones go.
# Next's SWC compilers only build: .next is built in the builder stage, and the
# server loads SWC only for experimental.useLightningcss, which we don't set.
RUN set -e; \
    rm -rf node_modules/.pnpm/*linux-*-musl@* node_modules/.pnpm/*linuxmusl* \
           node_modules/.pnpm/@next+swc-*; \
    ls -d node_modules/.pnpm/@napi-rs+canvas-linux-*-gnu@* node_modules/.pnpm/@libsql+linux-*-gnu@* >/dev/null

# Embedding model stage - the text-embedding model (src/lib/embeddings) is baked
# into the image; the app never downloads it at runtime. Pinned revision + SHA-256.
FROM node:20-slim AS embedding-model
COPY apps/web/scripts/fetch-embedding-model.mjs /fetch/
RUN node /fetch/fetch-embedding-model.mjs --dest /models

# Typst builder stage - download and prepare typst binary
FROM node:20-slim AS typst-builder
RUN apt-get update && apt-get install -y --no-install-recommends \
    wget \
    xz-utils \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Download typst with retries (network can be flaky in CI)
RUN ARCH=$(uname -m) && \
    if [ "$ARCH" = "x86_64" ]; then \
        TYPST_ARCH="x86_64-unknown-linux-musl"; \
    elif [ "$ARCH" = "aarch64" ]; then \
        TYPST_ARCH="aarch64-unknown-linux-musl"; \
    else \
        echo "Unsupported architecture: $ARCH" && exit 1; \
    fi && \
    TYPST_VERSION="v0.13.0" && \
    for i in 1 2 3 4 5; do \
        wget --timeout=30 --tries=3 -q "https://github.com/typst/typst/releases/download/${TYPST_VERSION}/typst-${TYPST_ARCH}.tar.xz" && break || \
        echo "Attempt $i failed, retrying in 5s..." && sleep 5; \
    done && \
    tar -xf "typst-${TYPST_ARCH}.tar.xz" && \
    mv "typst-${TYPST_ARCH}/typst" /usr/local/bin/typst && \
    chmod +x /usr/local/bin/typst

# Claude Code CLI stage - the claude_code LLM provider runs `claude -p`.
# The npm package needs Node 22 to install, but what it installs is one
# self-contained native binary, so only that binary goes into the runner.
FROM node:22-slim AS claude-cli
ARG CLAUDE_CODE_VERSION=2.1.332
RUN npm install -g --no-audit --no-fund "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" && \
    cp "$(readlink -f "$(command -v claude)")" /usr/local/bin/claude-native && \
    /usr/local/bin/claude-native --version

# Production image
FROM node:20-slim AS runner
WORKDIR /app

# Install ONLY runtime dependencies (no build tools, no LiteFS)
# python3-venv is needed for creating virtual environments for ML training
# ffmpeg is needed for encoding vision recording frames to MP4
# sqlite3 is for debugging only
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    qpdf \
    ca-certificates \
    ffmpeg \
    sqlite3 \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# Copy typst binary from typst-builder stage
COPY --from=typst-builder /usr/local/bin/typst /usr/local/bin/typst

# Claude Code CLI for the claude_code LLM provider (checked to run here)
COPY --from=claude-cli /usr/local/bin/claude-native /usr/local/bin/claude
RUN claude --version

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# What changes only with the lockfile, the Python requirements or the model
# comes first, and what the build makes on every commit last. The node keeps a
# layer only while every layer below it is unchanged, so anything copied above
# .next is unpacked again on every release.

# Copy PRODUCTION node_modules only (no dev dependencies)
COPY --from=deps --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=deps --chown=nextjs:nodejs /app/apps/web/node_modules ./apps/web/node_modules

# Install Python dependencies for flashcard generation
COPY packages/core/requirements.txt /tmp/core-requirements.txt
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/core-requirements.txt \
    && rm /tmp/core-requirements.txt

# Text-embedding model (read-only, local files only; see src/lib/embeddings)
COPY --from=embedding-model --chown=nextjs:nodejs /models ./apps/web/models

# Copy built Next.js application
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next ./apps/web/.next
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

# Copy blog content (markdown files)
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/content ./apps/web/content

# Copy Panda CSS generated styles
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/styled-system ./apps/web/styled-system

# Copy server files (compiled from TypeScript)
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/server.js ./apps/web/
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/instrumentation.js ./apps/web/
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/dist ./apps/web/dist

# Copy database migrations
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/drizzle ./apps/web/drizzle

# Copy bundled fonts for server-side canvas rendering
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/src/lib/fonts ./apps/web/src/lib/fonts

# Static topic taxonomy (labels + vectors): the fallback while the DB taxonomy
# is empty or still holds vectors from an older embedding model
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/src/lib/flowcharts/topic-taxonomy.json /app/apps/web/src/lib/flowcharts/topic-taxonomy.bin ./apps/web/src/lib/flowcharts/

# Copy core package (needed for Python flashcard generation scripts)
COPY --from=builder --chown=nextjs:nodejs /app/packages/core ./packages/core

# Copy templates package (needed for Typst templates)
COPY --from=builder --chown=nextjs:nodejs /app/packages/templates ./packages/templates

# Copy abacus-react package (needed for calendar generation scripts)
COPY --from=builder --chown=nextjs:nodejs /app/packages/abacus-react ./packages/abacus-react

# Copy ML training scripts (for vision model training)
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/scripts/train-column-classifier ./apps/web/scripts/train-column-classifier

# Copy package.json files for module resolution
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/package.json ./apps/web/

# Set up environment
WORKDIR /app/apps/web

# Create data directories for uploads, vision training, generated images, and audio
RUN mkdir -p data/uploads data/vision-training/collected data/vision-training/.venv data/generated-images data/audio && chown -R nextjs:nodejs data

# Run as non-root user
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV NODE_ENV=production
ENV EMBEDDING_MODEL_DIR=/app/apps/web/models

# Start the server directly (no LiteFS wrapper)
# Use --require to load OpenTelemetry instrumentation before any other modules
CMD ["node", "--require", "./instrumentation.js", "server.js"]
