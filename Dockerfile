FROM node:20-alpine

RUN apk add --no-cache curl ca-certificates

WORKDIR /app

COPY package.json worker.js server.js ./

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=7000

EXPOSE 7000

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "server.js"]
