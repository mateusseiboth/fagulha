# Contexto do build: a RAIZ do repositório (os aliases vêm do tsconfig.json de lá).
#   docker build -f update-server/Dockerfile -t fagulha-updates .
FROM oven/bun:1.4.4-alpine AS build
WORKDIR /app
COPY tsconfig.json bunfig.toml ./
COPY update-server/src ./update-server/src
RUN bun build update-server/src/main.ts --target bun --outfile /out/server.js

FROM oven/bun:1.4.4-alpine
WORKDIR /app
COPY --from=build /out/server.js ./server.js
ENV DATA_DIR=/data PORT=8080
VOLUME /data
EXPOSE 8080
USER bun
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["bun", "server.js"]
