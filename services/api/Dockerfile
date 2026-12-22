# syntax=docker/dockerfile:1

FROM node:22.19.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22.19.0-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# Local media uploads land in ./media-data; the node user must own it or
# every upload 500s with EACCES (found on a real Docker boot, Dec 16).
RUN mkdir -p media-data && chown node:node media-data
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
