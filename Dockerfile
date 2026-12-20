FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY web/package*.json web/
RUN cd web && npm ci
COPY . .
RUN cd web && npm run build && rm -rf node_modules
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/server.js"]
