FROM node:22-slim

WORKDIR /app

COPY package*.json .npmrc ./

RUN npm ci --omit=dev

COPY . .

# Inside a container the app must listen on all interfaces to be reachable at all.
# docker-compose.yml publishes the ports to this computer only.
ENV HOST=0.0.0.0

VOLUME /app/data

EXPOSE 3000 20129-20138

CMD ["node", "server.js"]
