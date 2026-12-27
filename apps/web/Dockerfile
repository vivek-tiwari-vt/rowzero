FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* .npmrc ./
RUN npm install

COPY . .

# Where this server passes /api/v1 on to. Read when building, because the rewrites are written into the build.
ARG API_PROXY_TARGET=http://api:8000
ENV API_PROXY_TARGET=$API_PROXY_TARGET
# The public address, for the picture of shared links. Also read when building.
ARG SITE_URL=http://localhost:3000
ENV SITE_URL=$SITE_URL
ARG REQUIRE_HTTPS=false
RUN if [ "$REQUIRE_HTTPS" = true ]; then \
    node -e 'const url = new URL(process.env.SITE_URL); if (url.protocol !== "https:" || url.origin !== process.env.SITE_URL) throw Error("SITE_URL must be an HTTPS origin without a path or trailing slash")'; \
    fi
RUN npm run build

EXPOSE 3000
CMD ["npm", "run", "start"]
