FROM node:26.15.0-alpine

ENV NODE_ENV=production \
    PWP_HOSTNAME=0.0.0.0

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && mkdir -p logs \
    && chown node:node logs

COPY config.js index.js logger.js proxy.js LICENSE ./

USER node

EXPOSE 6700

CMD ["node", "index.js"]
