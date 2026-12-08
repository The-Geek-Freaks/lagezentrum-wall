# =============================================================================
# Lagezentrum app image: wall display + the fork's API sidecar behind nginx.
# =============================================================================
# Same three stages as the upstream Dockerfile, with two differences:
#   - only the wall display is built (vite.wall.config.ts); the dashboard and its
#     Pro, sign-in and marketing pages are not part of this image at all
#   - nginx uses lagezentrum/nginx.conf
# Build context is the repository root.
# =============================================================================

# ── Stage 1: Builder ─────────────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS builder

WORKDIR /app
ENV npm_config_install_links=true

# Root dependencies (layer-cached until package.json changes)
COPY package.json package-lock.json ./
COPY vendor/braces/ ./vendor/braces/
COPY scripts/vendor/deepmerge/ ./scripts/vendor/deepmerge/
COPY vendor/stream-json/ ./vendor/stream-json/
COPY vendor/vercel-og/ ./vendor/vercel-og/
RUN npm ci --ignore-scripts

COPY . .

# Generated inventory modules are untracked upstream; handlers import them.
RUN node scripts/generate-inventory-facts.mjs

# TypeScript API handlers -> self-contained ESM bundles next to their sources
RUN node docker/build-handlers.mjs

# The wall display only. No tsc here: run `npx tsc --noEmit` before deploying.
RUN npx vite build --config vite.wall.config.ts && test -s dist/wall.html

# Licence notice and the changes against upstream, served under /quelle/.
RUN mkdir -p dist/quelle && cp LICENSE dist/quelle/LICENSE.txt && cp lagezentrum/QUELLE.txt dist/quelle/index.txt \
    && if [ -f lagezentrum/lagezentrum.patch ]; then cp lagezentrum/lagezentrum.patch dist/quelle/lagezentrum.patch; fi

# ── Stage 2: Runtime dependencies ───────────────────────────────────────────
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS runtime-deps

WORKDIR /app
COPY docker/runtime-package.json ./package.json
COPY docker/runtime-package-lock.json ./package-lock.json
RUN npm ci --omit=dev --omit=optional --ignore-scripts

# ── Stage 3: Runtime ─────────────────────────────────────────────────────────
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS final

RUN apk add --no-cache nginx supervisor gettext && \
    addgroup -S appgroup && adduser -S appuser -G appgroup && \
    mkdir -p /app /tmp/nginx-client-body /tmp/nginx-proxy /tmp/nginx-fastcgi \
             /tmp/nginx-uwsgi /tmp/nginx-scgi /var/log/supervisor && \
    chown -R appuser:appgroup /app /tmp/nginx-client-body /tmp/nginx-proxy \
             /tmp/nginx-fastcgi /tmp/nginx-uwsgi /tmp/nginx-scgi /var/log/supervisor \
             /var/lib/nginx /var/log/nginx

WORKDIR /app
ENV LOCAL_API_RESOURCE_DIR=/app

COPY --from=runtime-deps --chown=appuser:appgroup /app/node_modules ./node_modules

COPY lagezentrum/nginx.conf /etc/nginx/nginx.conf.template
COPY docker/supervisord.conf /etc/supervisor/conf.d/worldmonitor.conf
COPY --chown=appuser:appgroup --chmod=755 docker/entrypoint.sh /app/entrypoint.sh
COPY --chown=appuser:appgroup docker/render-nginx-realip.mjs /app/render-nginx-realip.mjs
COPY --chown=appuser:appgroup docker/validate-session-secret.mjs /app/validate-session-secret.mjs

COPY --from=builder --chown=appuser:appgroup /app/src-tauri/sidecar/local-api-server.mjs ./local-api-server.mjs
COPY --from=builder --chown=appuser:appgroup /app/src-tauri/sidecar/package.json ./package.json
COPY --from=builder --chown=appuser:appgroup /app/shared/llm-health-providers.js ./shared/llm-health-providers.js
COPY --from=builder --chown=appuser:appgroup /app/shared/desktop-key-access.js ./shared/desktop-key-access.js
COPY --from=builder --chown=appuser:appgroup /app/shared/selfhost-relay-paths.js ./shared/selfhost-relay-paths.js
COPY --from=builder --chown=appuser:appgroup /app/shared/ema-issuer.js ./shared/ema-issuer.js

COPY --from=builder --chown=appuser:appgroup /app/data ./data
COPY --from=builder --chown=appuser:appgroup /app/api ./api
COPY --from=builder /app/dist /usr/share/nginx/html

USER appuser
EXPOSE 8080

# Through nginx to the sidecar's liveness route: proves both are up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/sidecar-health >/dev/null 2>&1 || exit 1

CMD ["/app/entrypoint.sh"]
