# One file, four final images: api, worker, widget and web. They share the install and build steps.
# Build one with:  docker build --target api .

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app

# ---- Only the files that decide which packages are installed, so this step is cached.
FROM base AS manifests
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY apps/widget/package.json apps/widget/

FROM manifests AS build
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- Packages needed at run time only, per app.
FROM manifests AS api-packages
RUN npm ci --omit=dev --no-audit --no-fund -w packages/shared -w apps/api

FROM manifests AS worker-packages
RUN npm ci --omit=dev --no-audit --no-fund -w packages/shared -w apps/worker

FROM manifests AS widget-packages
RUN npm ci --omit=dev --no-audit --no-fund -w apps/widget

# ---- Final images. They run as the "node" user, who owns none of the app files.
FROM base AS runtime
ENV NODE_ENV=production
# A new Docker volume copies this owner, so the api can write uploaded files.
RUN mkdir -p /data/files && chown node:node /data/files

FROM runtime AS api
COPY --from=api-packages /app ./
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY packages/shared/migrations packages/shared/migrations
COPY --from=build /app/apps/api/dist apps/api/dist
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]

FROM runtime AS worker
COPY --from=worker-packages /app ./
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist
USER node
CMD ["node", "apps/worker/dist/main.js"]

FROM runtime AS widget
ENV PORT=3002
COPY --from=widget-packages /app ./
COPY --from=build /app/apps/widget/dist apps/widget/dist
COPY apps/widget/releases apps/widget/releases
USER node
EXPOSE 3002
CMD ["node", "apps/widget/dist/server/main.js"]

FROM runtime AS web
ENV HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
