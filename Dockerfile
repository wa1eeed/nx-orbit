# NX Orbit app resource (Coolify base directory: repository root).
# Serves the storefront frontend, the admin hub at /admin, the public API
# under /api/orbit and the hub API under /api/hub on one origin.
FROM node:20-alpine
WORKDIR /app

# pg_dump for the daily database backup. Client major matches PostgreSQL 16.
RUN apk add --no-cache postgresql16-client

COPY backend/package.json backend/package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY backend/src ./src
COPY frontend /frontend

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

# Migrations run on boot (idempotent). Seeding is env-driven only:
# ADMIN_EMAIL + ADMIN_PASSWORD create the first super admin.
CMD ["sh", "-c", "node src/db/migrate.js && node src/server.js"]
