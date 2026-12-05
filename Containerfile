# nonzero – multiplayer Three.js game (production build)
#
#   podman build -t nonzero-prod .
#   podman run --rm -p 8080:8080 localhost/nonzero-prod
#   open http://localhost:8080

# ---- build stage ----
FROM docker.io/library/node:24-slim AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install
COPY . .
# Meshes are baked at build time, never in the browser (design.md D8). Vite
# then copies public/baked/ into the build output.
RUN node scripts/bake.mjs && npx vite build --outDir dist-client

# ---- runtime ----
FROM docker.io/library/node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm install --omit=dev

COPY --from=build /app/dist-client ./dist

COPY src/server ./src/server
COPY src/shared ./src/shared
COPY src/prod.js ./src/prod.js

EXPOSE 8080

CMD ["node", "src/prod.js"]
