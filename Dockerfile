FROM node:22-slim@sha256:d649c27dae7ba0137b3cef5dd75baa422c08dc3d9e3fc0c23dfb172dc3cc6436 AS history
# Source-only builds omit .git. Fetch public metadata in isolation, without
# credentials, checkout or execution. Builds still work if GitHub is offline.
RUN (timeout 60 apt-get update && timeout 60 apt-get install -y --no-install-recommends git ca-certificates) || true
COPY content/docs /snapshot
# A pinned build should retry even after a source-only build cached a failed fetch.
ARG DOCS_REVISION=""
RUN touch /history.log && (GIT_TERMINAL_PROMPT=0 timeout 45 git clone --quiet --bare --filter=blob:none --single-branch --no-tags --branch main https://github.com/skysay-ai/skysay-docs.git /metadata.git \
    && git --git-dir=/metadata.git log --first-parent --no-renames --format='%ct %P' --raw --no-abbrev -- content/docs > /history.log) || truncate -s 0 /history.log

FROM node:22-slim@sha256:d649c27dae7ba0137b3cef5dd75baa422c08dc3d9e3fc0c23dfb172dc3cc6436
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Fumadocs' postinstall needs source.config.ts and the content tree.
COPY . .
RUN npm ci
# The revision is optional: DigitalOcean's source builds (deploy on push from
# skysay-ai/skysay-docs) pass no build argument, and the header is simply
# omitted then. When a value is given it must be a full commit sha.
ARG DOCS_REVISION=""
ENV SKYSAY_DOCS_REVISION=$DOCS_REVISION
RUN node -e 'const r = process.env.SKYSAY_DOCS_REVISION || ""; if (r && !/^[0-9a-f]{40}$/.test(r)) process.exit(1)'
COPY --from=history /history.log /tmp/docs-history.log
RUN DOCS_HISTORY_LOG=/tmp/docs-history.log npm run build && rm /tmp/docs-history.log
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["npm", "start"]
