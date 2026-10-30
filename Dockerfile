# Nodo PDI simulado. Build: docker build -t sistema-pdi .
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY wsdl ./wsdl
RUN npm run build && npm prune --omit=dev

FROM node:24-trixie-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/pdi.db
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/wsdl ./wsdl
COPY package.json ./
# Personas precargadas en /data/pdi.db al construir (formato PDI_PERSONAS).
# Tiene que ir antes de VOLUME: lo que se escribe en /data después se descarta.
ARG PDI_SEED="53593494;Victoria;Firpo;2003-01-01|52491493;Joaquin;Corbo;2003-01-01|55629463;Nicolas;Estefan;2003-01-01"
RUN mkdir -p /data && node dist/precarga.js "$PDI_SEED" && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "dist/server.js"]
