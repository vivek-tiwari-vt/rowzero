FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* .npmrc ./
RUN npm install

COPY . .

# Where this server passes /api/v1 on to. Read when building, because the rewrites are written into the build.
ARG API_PROXY_TARGET=http://api:8000
ENV API_PROXY_TARGET=$API_PROXY_TARGET
RUN npm run build

EXPOSE 3000
CMD ["npm", "run", "start"]
