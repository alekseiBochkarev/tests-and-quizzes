#!/usr/bin/env bash
#
# Ежедневный бэкап PostgreSQL production-стенда (OPS-02).
#
# Запуск на сервере из корня репозитория:
#   bash scripts/ops/backup-db.sh
#
# Переменные окружения:
#   ENV_FILE=.env.production           файл окружения compose
#   COMPOSE_FILE=docker-compose.prod.yml
#   BACKUP_DIR=/var/backups/tests-quizzes
#   BACKUP_RETENTION_DAYS=14
#
# Скрипт делает логический дамп (pg_dump --format=custom), проверяет, что файл
# не пустой и читается pg_restore, и удаляет дампы старше срока хранения.
# Секреты не печатаются. Для внешнего хранения копируйте готовые дампы в
# отдельное место (см. docs/ops/production.md).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tests-quizzes}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Нет файла окружения: $ENV_FILE" >&2
  exit 1
fi

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || [[ "$RETENTION_DAYS" -lt 1 ]]; then
  echo "BACKUP_RETENTION_DAYS должен быть целым числом больше нуля." >&2
  exit 1
fi

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

umask 077
mkdir -p "$BACKUP_DIR"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$BACKUP_DIR/db-$timestamp.dump"
tmp="$final.tmp"

cleanup() {
  rm -f "$tmp"
}
trap cleanup EXIT

compose exec -T db sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
  > "$tmp"

if [[ ! -s "$tmp" ]]; then
  echo "Дамп получился пустым — бэкап не сохранён." >&2
  exit 1
fi

if ! compose exec -T db pg_restore --list < "$tmp" > /dev/null; then
  echo "Дамп не читается pg_restore — бэкап не сохранён." >&2
  exit 1
fi

mv "$tmp" "$final"
trap - EXIT

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'db-*.dump' -mtime +"$RETENTION_DAYS" -delete

size="$(du -h "$final" | cut -f1)"
echo "Бэкап БД сохранён: $final ($size)"
