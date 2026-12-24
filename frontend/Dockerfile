FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable
COPY vendor ./vendor
RUN pnpm install --frozen-lockfile --prod=false

COPY . .
ARG NEXT_PUBLIC_BETTER_AUTH_URL=http://localhost:8000
ENV NEXT_PUBLIC_BETTER_AUTH_URL=${NEXT_PUBLIC_BETTER_AUTH_URL}

RUN pnpm run build

EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
