# Таємний Миколай — no npm dependencies, so the image is just Node + the source.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/mykolai.db DEV_MODE=0
# SQLite database lives on a volume so it survives restarts and redeploys
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
