FROM node:24-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The page and the API share one origin, so the login cookie always works.
ARG VITE_GITHUB_CLIENT_ID
RUN test -n "$VITE_GITHUB_CLIENT_ID" || { echo "Set the VITE_GITHUB_CLIENT_ID build argument" >&2; exit 1; }
RUN VITE_API_BASE_URL=/ npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app.py backend/contributions.py backend/gunicorn.conf.py ./
COPY --from=frontend /build/dist ./static
RUN python -m whitenoise.compress --quiet static
USER nobody
EXPOSE 8000
CMD ["gunicorn", "app:app"]
