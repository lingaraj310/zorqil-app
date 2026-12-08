# Stage 1: Build React + Vite Frontend
FROM node:20-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: FastAPI Backend + Static Frontend Unified Service (Railway Ready)
FROM python:3.12-slim
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend ./backend
COPY data ./data
COPY database ./database
COPY scripts/health_check.py ./scripts/health_check.py
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

ENV PYTHONPATH="/app/backend" \
    PYTHONUNBUFFERED="1" \
    ENV_MODE="prototype"

RUN mkdir -p /app/backend/logs /app/database/backup_restore

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port ${PORT:-8000}"]
