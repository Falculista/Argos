# Imagem do Argos para hospedagens que usam Docker (Railway, Fly.io, Render...).
FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY public ./public
COPY scripts ./scripts

# O banco fica em /data: monte um volume (disco permanente) aqui.
ENV DATA_DIR=/data
EXPOSE 3000
CMD ["npm", "start"]
