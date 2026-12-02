# De planner zelf (Node.js). VROOM, OSRM en PostgreSQL draaien als aparte containers, zie docker-compose.yml.
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Bijlagen van aanvragen (foto's, video's, pdf's) staan buiten de image: in docker-compose een volume op /app/uploads.
RUN mkdir -p /app/uploads && chown node:node /app/uploads
ENV NODE_ENV=production PORT=3000 UPLOAD_MAP=/app/uploads
EXPOSE 3000
USER node
CMD ["node", "src/server.js"]
