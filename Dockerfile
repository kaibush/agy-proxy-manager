# syntax=docker/dockerfile:1
ARG MIHOMO_IMAGE=metacubex/mihomo:v1.19.33
FROM ${MIHOMO_IMAGE} AS proxy-core

FROM node:24-alpine AS frontend
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /build
ENV CGO_ENABLED=0 GOMAXPROCS=2
COPY --from=frontend /build/web/dist ./web/dist
COPY go.mod go.sum ./
RUN go mod download
COPY common ./common
COPY model ./model
COPY service ./service
COPY controller ./controller
COPY middleware ./middleware
COPY router ./router
COPY cmd ./cmd
COPY web/assets.go ./web/assets.go
RUN go build -p 1 -trimpath -ldflags="-s -w" -o /out/agy-proxy ./cmd/agy-proxy

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --create-home --home-dir /home/agy agy \
 && mkdir /data && chown agy:agy /data
COPY --from=backend /out/agy-proxy /usr/local/bin/agy-proxy
COPY --from=proxy-core /mihomo /usr/local/bin/mihomo
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
COPY LICENSE THIRD_PARTY_NOTICES.md /usr/share/doc/agy-proxy-manager/
COPY docker/licenses/ /usr/share/doc/mihomo/
RUN chmod 755 /usr/local/bin/entrypoint.sh
USER 10001:10001
ENV AGY_PROXY_DATA_DIR=/data AGY_PROXY_BIND=0.0.0.0 HOME=/home/agy
VOLUME ["/data"]
EXPOSE 7910 7900
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["agy-proxy", "health"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["--listen", "0.0.0.0:7910", "--web"]
