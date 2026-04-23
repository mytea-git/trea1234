FROM node:20-bookworm AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json

RUN npm ci

COPY server/ server/
COPY web/ web/

RUN npm run build


FROM node:20-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  git \
  bash \
  tini \
  && rm -rf /var/lib/apt/lists/*

ARG OPENVSCODE_VERSION=1.98.2
RUN mkdir -p /opt \
  && curl -fsSL -o /tmp/openvscode.tar.gz "https://github.com/gitpod-io/openvscode-server/releases/download/openvscode-server-v${OPENVSCODE_VERSION}/openvscode-server-v${OPENVSCODE_VERSION}-linux-x64.tar.gz" \
  && tar -xzf /tmp/openvscode.tar.gz -C /opt \
  && rm -f /tmp/openvscode.tar.gz \
  && ln -s "/opt/openvscode-server-v${OPENVSCODE_VERSION}-linux-x64" /opt/openvscode-server

ARG TTYD_VERSION=1.7.7
RUN curl -fsSL -o /usr/local/bin/ttyd "https://github.com/tsl0922/ttyd/releases/download/${TTYD_VERSION}/ttyd.x86_64" \
  && chmod +x /usr/local/bin/ttyd

COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/server /app/server
COPY --from=build /app/web/dist /app/web/dist

COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

ENV WEB_DIST=/app/web/dist
EXPOSE 7860

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/app/entrypoint.sh"]

