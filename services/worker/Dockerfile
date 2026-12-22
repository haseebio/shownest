FROM node:22.19.0-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY index.js ./
COPY lib ./lib
USER node
EXPOSE 4100
CMD ["node", "index.js"]
