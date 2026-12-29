FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates \
       chromium \
       fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY Web/package.json Web/package-lock.json ./Web/
RUN cd Web && npm ci --omit=dev

COPY WebV2/package.json WebV2/package-lock.json ./WebV2/
RUN cd WebV2 && npm ci --include=dev

COPY Web ./Web
COPY WebV2 ./WebV2

RUN cd WebV2 && npm run build

WORKDIR /app/Web
USER node

EXPOSE 3000
CMD ["npm", "start"]
