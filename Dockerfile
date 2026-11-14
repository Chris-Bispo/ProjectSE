# SE RPG - Production Docker Image
FROM node:22-alpine AS base

# Install SQLite and build tools
RUN apk add --no-cache sqlite-libs

# Build stage
FROM base AS builder
WORKDIR /app
RUN apk add --no-cache python3 make g++ sqlite-dev
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm test

# Production stage
FROM base AS production
WORKDIR /app

# Create non-root user
RUN addgroup -g 1000 -S nodejs && adduser -S nodejs -u 1000 -G nodejs

# Copy built dependencies and source
COPY --from=builder --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodejs:nodejs /app/package*.json ./
COPY --from=builder --chown=nodejs:nodejs /app/server ./server
COPY --from=builder --chown=nodejs:nodejs /app/shared ./shared
COPY --from=builder --chown=nodejs:nodejs /app/systems ./systems
COPY --from=builder --chown=nodejs:nodejs /app/web ./web

# Create data directory with correct permissions
RUN mkdir -p /app/data && chown nodejs:nodejs /app/data

USER nodejs

EXPOSE 3000

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_FILE=/app/data/se-rpg.db

CMD ["node", "server/index.js"]