FROM node:24.21.0-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS builder
COPY tsconfig.json next.config.ts proxy.ts instrumentation.ts ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY db/member ./db/member
COPY migrations/knowledge-foundation ./migrations/knowledge-foundation
COPY vocabulary ./vocabulary
COPY neo4j ./neo4j
COPY datasets ./datasets
COPY data/advertising ./data/advertising
COPY data/ai-lab/initial.json ./data/ai-lab/initial.json
# Formal discovery starts without beta/test theme pins. The public recent list
# still comes from the formal knowledge catalogue.
COPY data/theme-discovery.production.json ./data/theme-discovery.json
# Legacy editorial fallbacks are development content, not production seed data.
# Live operator products, images and theme presentations come from the formal DB.
COPY data/theme-products.production.json ./data/theme-products.json
COPY data/theme-reading-presentation.production.json ./data/theme-reading-presentation.json
COPY data/theme-reading-entity-notes.production.json ./data/theme-reading-entity-notes.json
COPY docs/research/phase-13-relation-model/v2/ledger.json ./docs/research/phase-13-relation-model/v2/ledger.json
COPY scripts/public-kg.ts scripts/production-readiness.mjs scripts/generate-contribution-roles.ts scripts/build-publication-probe.mjs scripts/publication-compatibility.ts scripts/knowledge-mission-client.ts ./scripts/
COPY scripts/product-management/index.html ./scripts/product-management/index.html
ENV GRAPH_DATASET=public-kg GRAPH_DEPLOYMENT=production
RUN --mount=type=cache,id=plunode-next-webpack,target=/app/.next-public/cache/webpack,sharing=locked \
    npm run roles:check && node scripts/build-publication-probe.mjs && NODE_OPTIONS=--max-old-space-size=3072 npm run build -- --webpack

# 運用CLIだけはtsxと受入資料を必要とする。Webへは含めない。
FROM builder AS ops
COPY fixtures/demo.json ./fixtures/demo.json
COPY scripts/member-migrate.ts scripts/member-ops.ts scripts/community-safety.ts scripts/community-recovery.ts scripts/ai-identity-ops.ts scripts/official-profile-ops.ts ./scripts/
ENV NODE_ENV=production
USER node
ENTRYPOINT ["node", "--import", "tsx", "scripts/public-kg.ts"]
CMD ["validate"]

# Common knowledge maintenance and bounded resident workers. No private profile,
# API key or beta state is built into this image; Compose supplies read-only files.
FROM ops AS knowledge-ops
USER root
COPY scripts/knowledge-migrate.ts scripts/theme-classification-backfill.ts scripts/knowledge-review-worker.ts scripts/knowledge-publication-worker.ts scripts/knowledge-patrol-worker.ts scripts/knowledge-collection-worker.ts scripts/knowledge-collection-reader.ts ./scripts/
COPY scripts/repair-webb-collection-publication.ts ./scripts/
# Local launchers load this file. Production values arrive only through runtime
# environment variables, so the compatibility file is deliberately empty.
RUN install -m 0444 /dev/null /app/.env.public
USER node
ENTRYPOINT ["node", "--import", "tsx"]
CMD ["scripts/knowledge-migrate.ts"]

# Dedicated image for private browser evidence and theme image generation.
FROM dependencies AS theme-automation-ops
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN ./node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node tsconfig.json ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node scripts/theme-automation-worker.ts scripts/theme-automation-browser.ts scripts/review-theme-browser.ts ./scripts/
COPY --from=builder --chown=node:node /app/data ./data
COPY --from=builder --chown=node:node /app/vocabulary ./vocabulary
COPY --from=builder --chown=node:node /app/.next-public/BUILD_ID ./.next-public/BUILD_ID
USER node
ENTRYPOINT ["node", "--import", "tsx", "scripts/theme-automation-worker.ts"]

# Text-only X delivery worker, separate from Web and the knowledge workers.
FROM dependencies AS theme-x-ops
ENV NODE_ENV=production TSX_DISABLE_CACHE=1
COPY --chown=node:node tsconfig.json ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node scripts/theme-x-worker.ts ./scripts/
USER node
ENTRYPOINT ["node", "--import", "tsx", "scripts/theme-x-worker.ts"]

# One-shot public-artifact validator/publisher. No KG/member env or model runtime.
FROM dependencies AS lab-artifact-ops
COPY lib/domain ./lib/domain
COPY lib/server/ai-lab-artifact.ts ./lib/server/ai-lab-artifact.ts
COPY scripts/ai-lab-artifact.ts ./scripts/ai-lab-artifact.ts
COPY data/ai-lab/initial.json ./data/ai-lab/initial.json
ENV NODE_ENV=production
USER node
ENTRYPOINT ["node", "--import", "tsx", "scripts/ai-lab-artifact.ts"]

FROM node:24.21.0-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=builder --chown=node:node /app/.next-public/standalone ./
COPY --from=builder --chown=node:node /app/.next-public/static ./.next-public/static
COPY --from=builder --chown=node:node /app/db/member ./db/member
COPY --from=builder --chown=node:node /app/migrations/knowledge-foundation ./migrations/knowledge-foundation
COPY --from=builder --chown=node:node /app/.local/publication-probe/publication-probe.cjs ./publication-probe.cjs
COPY --from=builder --chown=node:node /app/app/fonts/BIZUDPMincho-OG.woff ./app/fonts/BIZUDPMincho-OG.woff
COPY --from=builder --chown=node:node /app/app/fonts/OFL.txt ./font-licenses/BIZUDPMincho-OFL.txt
COPY --from=builder /app/data/ai-lab/initial.json ./data/ai-lab/initial.json
COPY --chown=node:node public/ai-lab/apprentice-profile.png ./public/ai-lab/apprentice-profile.png
COPY --chown=node:node public/ai ./public/ai
RUN chown root:root /app /app/data /app/data/ai-lab /app/data/ai-lab/initial.json \
    && chmod 0555 /app/data /app/data/ai-lab && chmod 0444 /app/data/ai-lab/initial.json
COPY --chown=node:node scripts/production-readiness.mjs ./scripts/production-readiness.mjs
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=10s --start-period=20s --retries=4 CMD ["node", "scripts/production-readiness.mjs"]
CMD ["node", "server.js"]
