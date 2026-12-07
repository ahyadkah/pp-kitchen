# Ritmda: Node.js 22 без внешних зависимостей, база SQLite на томе /data
FROM node:22-slim
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json CHANGELOG.md ./
COPY server ./server
COPY public ./public
EXPOSE 3000
CMD ["node", "--experimental-sqlite", "--no-warnings=ExperimentalWarning", "server/index.js"]
