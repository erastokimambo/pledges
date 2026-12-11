# Hosted Pledges MCP server (any container host, e.g. Cloud Run).
# Build dist first (it bundles shared code from ../web/src):  npm ci && npm run build
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY dist ./dist
USER node
CMD ["node", "dist/http.js"]
