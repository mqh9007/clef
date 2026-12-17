
ARG BASE_IMAGE=node:24-alpine

FROM ${BASE_IMAGE}

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    UPSTREAM_TIMEOUT=30000

COPY --chown=node:node package.json ./
COPY --chown=node:node src/ ./src/
COPY --chown=node:node server.js ./

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
