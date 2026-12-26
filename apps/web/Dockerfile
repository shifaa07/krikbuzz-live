# ---- Stage 1: Build web SPA ----
FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_API_URL=""
ARG VITE_WS_URL=""
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/web --include-workspace-root

COPY packages/shared ./packages/shared
COPY apps/web ./apps/web

RUN npm run build -w @krikbuzz/shared
RUN npm run build -w @krikbuzz/web

# ---- Stage 2: Serve with Nginx ----
FROM nginx:1.27-alpine AS runner
ENV PORT=80
ENV API_UPSTREAM=""
COPY apps/web/nginx.conf.template /etc/nginx/nginx-static.conf.template
COPY apps/web/nginx.conf /etc/nginx/nginx-proxy.conf.template
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["/bin/sh", "-c", "if [ -n \"$API_UPSTREAM\" ]; then envsubst '$PORT $API_UPSTREAM' < /etc/nginx/nginx-proxy.conf.template > /etc/nginx/conf.d/default.conf; else envsubst '$PORT' < /etc/nginx/nginx-static.conf.template > /etc/nginx/conf.d/default.conf; fi && exec nginx -g 'daemon off;'"]

