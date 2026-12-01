#!/usr/bin/env bash
# Pull the latest code and restart the stack. Run from the repo root on the server.
set -euo pipefail

COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"

git pull --ff-only
$COMPOSE build user-service
$COMPOSE build task-service
$COMPOSE build notification-service
$COMPOSE up -d
$COMPOSE ps