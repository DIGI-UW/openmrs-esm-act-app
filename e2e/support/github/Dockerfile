# syntax=docker/dockerfile:1.3
FROM itechuw/openmrs-reference-application-3-frontend:nightly AS frontend

FROM --platform=$BUILDPLATFORM node:22-alpine AS dev

ARG APP_SHELL_VERSION=next

WORKDIR /app
COPY act-app.tgz spa-assemble-config.json ./

ARG CACHE_BUST
RUN npx --yes --legacy-peer-deps openmrs@${APP_SHELL_VERSION:-next} assemble --mode config --config spa-assemble-config.json --target ./spa

# Keep every other module the distro ships, and point the ACT app's entries at this build
COPY --from=frontend /usr/share/nginx/html/importmap.json /usr/share/nginx/html/routes.registry.json ./nightly/
RUN node -e ' \
  const fs = require("fs"); \
  for (const [file, key] of [["importmap.json", "imports"], ["routes.registry.json", "routes"]]) { \
    const merged = JSON.parse(fs.readFileSync(`nightly/${file}`)); \
    Object.assign(merged[key], JSON.parse(fs.readFileSync(`spa/${file}`))[key]); \
    fs.writeFileSync(`spa/${file}`, JSON.stringify(merged)); \
  }'

FROM frontend

# nginx serves .br and .gz variants first, which would shadow the merged plain files
RUN cd /usr/share/nginx/html && rm -rf act-registry-esm-act-app-* \
  importmap.json.br importmap.json.gz routes.registry.json.br routes.registry.json.gz

COPY --from=dev /app/spa/ /usr/share/nginx/html/
