#!/usr/bin/env bash
#
# Восстановление PostgreSQL production-стенда из дампа (OPS-02).
#
# Запуск на сервере из корня репозитория:
#   CONFIRM_RESTORE=yes bash scripts/ops/restore-db.sh /var/backups/tests-quizzes/db-....dump
#
# Что делает:
#   1. проверяет, что дамп не пустой и читается pg_restore;
#   2. останавливает app, чтобы никто не писал в базу;
#   3. пересоздаёт объекты схемы из дампа (pg_restore --clean --if-exists);
#   4. применяет миграции (migrate deploy) — дамп мог быть снят до новой миграции;
#   5. запускает app и ждёт статус healthy.
#
# ВНИМАНИЕ: данные, появившиеся после снятия дампа, будут потеряны.
# Перед восстановлением полезно снять свежий бэкап текущего состояния.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

if [[ $# -ne 1 ]]; then
  echo "Использование: CONFIRM_RESTORE=yes bash scripts/ops/restore-db.sh <файл.dump>" >&2
  exit 1
fi

DUMP_FILE="$1"

if [[ ! -f "$DUMP_FILE" ]] || [[ ! -s "$DUMP_FILE" ]]; then
  echo "Файл дампа не найден или пуст: $DUMP_FILE" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Нет файла окружения: $ENV_FILE" >&2
  exit 1
fi

if [[ "${CONFIRM_RESTORE:-}" != "yes" ]]; then
  echo "Восстановление перезапишет текущую базу данными из дампа." >&2
  echo "Если это действительно нужно, запустите: CONFIRM_RESTORE=yes bash scripts/ops/restore-db.sh $DUMP_FILE" >&2
  exit 1
fi

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

if ! compose exec -T db pg_restore --list < "$DUMP_FILE" > /dev/null; then
  echo "Дамп не читается pg_restore: $DUMP_FILE" >&2
  exit 1
fi

echo "Останавливаю app на время восстановления…"
compose stop app

echo "Восстанавливаю базу из $DUMP_FILE…"
compose exec -T db sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges --exit-on-error' \
  < "$DUMP_FILE"

echo "Применяю миграции…"
compose run --rm --no-deps migrate

echo "Запускаю app…"
compose up -d app

for _ in $(seq 1 30); do
  container="$(compose ps -q app 2>/dev/null || true)"
  if [[ -n "$container" ]]; then
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || true)"
    if [[ "$status" == "healthy" ]]; then
      echo "База восстановлена, app здоров."
      exit 0
    fi
  fi
  sleep 2
done

echo "app не стал healthy за 60 секунд. Проверьте: docker compose --env-file $ENV_FILE -f $COMPOSE_FILE logs app" >&2
exit 1
