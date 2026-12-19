# OPS-01. Staging-деплой

> **ID:** `OPS-01`
>
> **Статус:** реализовано 02.12.2026; ждёт первого развёртывания на сервере.
>
> **Задача плана:** [`docs/tasks/03-development-plan.md`](../tasks/03-development-plan.md) §4.A.

Staging — это отдельный стенд с настоящим HTTPS, реальной PostgreSQL и
закрытым доступом. Его задача — дать ссылку, которую можно открыть с телефона:
для показа заказчику, юзабилити-сессий 55+ (QA-04) и проверки перед production
(OPS-02).

Стенд **не** является боевым: данные на нём не бэкапятся, письма не уходят
людям, поисковики его не видят, а вход закрыт логином и паролем.

---

## 1. Что входит

| Файл | Назначение |
|---|---|
| `Dockerfile` | Две цели: `runner` — standalone-сборка Next.js под непривилегированным пользователем, `tools` — полный образ для миграций и контента |
| `.dockerignore` | Не тащит в образ `.env*`, `.git`, тесты и артефакты |
| `docker-compose.staging.yml` | `db`, `mailpit`, `migrate`, `app`, `caddy`, `content` (профиль `content`, запускается с `--profile content`) |
| `docker/Caddyfile` | HTTPS, basic auth, `noindex`, отдельный открытый `/api/health` |
| `.env.staging.example` | Шаблон окружения стенда |
| `scripts/bootstrap-content.mjs` | Идемпотентное наполнение: сид → импорт восьми партий (+ «Гарри Поттер» по флагу) → сборка выпусков |
| `scripts/smoke-staging.mjs` | Сквозная проверка стенда по HTTP |

Схема:

```
Интернет ──443──> Caddy (HTTPS, basic auth, noindex)
                     │
                     └──> app:3000 (Next.js standalone) ──> db:5432 (PostgreSQL 16)
                                   │
                                   └──SMTP──> mailpit:1025 (веб-ящик на 127.0.0.1:8025)
```

Наружу открыты только 80/443. PostgreSQL и веб-ящик доступны лишь с сервера:
в письмах лежат токены подтверждения.

---

## 2. Критерии приёмки

Отмечаются после первого развёртывания на сервере и зелёного smoke:

- [ ] приложение открывается по staging-URL;
- [ ] миграции применяются автоматически (`migrate` до старта `app`);
- [ ] `/api/health` возвращает `200` и `db: up`;
- [ ] есть smoke-сценарий: регистрация → подтверждение → тренировка → результат;
- [ ] секреты не лежат в репозитории (`.env.staging` в `.gitignore`);
- [ ] документация запуска и отката — этот файл.

Сейчас в репозитории готовы конфигурация и сценарии; сам стенд ещё не поднят,
поэтому пункты выше не отмечены.

---

## 3. Что нужно до первого запуска

1. **Сервер**: 2 vCPU, 2 ГБ RAM, 20 ГБ SSD, Ubuntu 24.04 LTS.
2. **Docker Engine и плагин Compose**:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"   # перелогиниться после этого
   docker compose version
   ```
3. **DNS**: A-запись `stage.<домен>` → IP сервера. Проверка:
   `nslookup stage.example.ru`. Сертификат не выпустится, пока запись
   не указывает на сервер.
4. **Порты 80 и 443** открыты в файрволе:
   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable
   ```
5. **Репозиторий** на сервере: `git clone <url> /srv/tests-and-quizzes`,
   затем `cd /srv/tests-and-quizzes`.

---

## 4. Настройка окружения

```bash
cp .env.staging.example .env.staging
```

Заполнить значения (домен, почта, пароль стенда, секреты и юридические реквизиты):

| Переменная | Как получить |
|---|---|
| `STAGING_DOMAIN` | Домен стенда, например `stage.example.ru` |
| `ACME_EMAIL` | Почта администратора для Let's Encrypt |
| `STAGING_AUTH_USER` | Логин для входа на стенд, например `preview` |
| `STAGING_AUTH_HASH` | `docker run --rm caddy:2.11.9-alpine caddy hash-password --plaintext 'пароль'`; значение — в одинарных кавычках, `$` **не** удваивать (см. ниже) |
| `POSTGRES_PASSWORD` | `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |
| `AUTH_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `LEGAL_OPERATOR_NAME` | Владелец стенда для юридических страниц; заглушки и шаблоны (`Владелец сайта`, `ЗАМЕНИТЕ:`, «Иванов Иван Иванович», `staging`) запрещены |
| `LEGAL_OPERATOR_ADDRESS` | Полный почтовый адрес оператора; шаблоны (`Примерная`, `000000`, `ЗАМЕНИТЕ:`) запрещены |
| `LEGAL_CONTACT_EMAIL` | Рабочая почта для юридических страниц; `@example.*`, `your-domain`, `ЗАМЕНИТЕ:` запрещены |
| `LEGAL_TERMS_VERSION` / `LEGAL_PRIVACY_VERSION` / `LEGAL_COOKIES_VERSION` | Версии документов без слова `draft`; после правки текстов версии поднимаются |

Если `.env.staging` был создан до ACC-04, допишите в него все юридические
переменные из `.env.staging.example`: без любой из шести `LEGAL_*` compose не
соберётся, а версии со словом `draft` и заглушки приложение отклонит.

Стенд работает с `APP_ENV=production`, поэтому при старте действует та же
проверка окружения, что и в production (`lib/env.ts`): `STAGING_DOMAIN` не
должен быть `example.*`/`your-domain`, `APP_URL` собирается только с `https://`,
`AUTH_SECRET` и `POSTGRES_PASSWORD` не могут оставаться шаблонными значениями,
а все `LEGAL_*` — заглушками или адресами `@example.*`. Перед запуском
замените значения `.env.staging.example` на реальные для стенда.

Правила:

- `.env.staging` не коммитится и не попадает в образ;
- хеш basic auth — именно хеш, не пароль; значение целиком берите в
  **одинарные** кавычки: `STAGING_AUTH_HASH='$2a$14$R9h...'`;
- **`$` в хеше не удваивается.** Docker Compose подставляет переменные после
  `$` только в значениях без кавычек и в двойных кавычках, а значение в
  одинарных кавычках берёт буквально. Если написать `$$2a$$14$$...`,
  Caddy получит ровно `$$2a$$14$$...` и не пустит на стенд;
- проверка — `... exec caddy printenv STAGING_AUTH_HASH` (или
  `... run --rm --no-deps --entrypoint printenv caddy STAGING_AUTH_HASH`)
  должен показать одиночные `$`. Вывод `docker compose config` для этого
  не подходит: compose экранирует `$` как `$$` при печати;
- `POSTGRES_PASSWORD` — только hex: он подставляется в `DATABASE_URL`;
- `AUTH_SECRET` держите постоянным: его смена закрывает сессии и обнуляет
  выданные ссылки на результаты;
- если несколько тестировщиков QA-04 работают из одной сети, поднимите
  `AUTH_RL_REGISTER_PER_IP_H` (по умолчанию 5 регистраций в час на IP).

Проверить, что compose видит переменные и не ругается:

```bash
docker compose --env-file .env.staging -f docker-compose.staging.yml config > /dev/null
```

---

## 5. Первый запуск

```bash
# 1. Собрать образы (первый раз 3–6 минут)
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content build

# 2. Поднять базу и почту
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d db mailpit

# 3. Применить миграции (одноразовый контейнер)
docker compose --env-file .env.staging -f docker-compose.staging.yml run --rm migrate

# 4. Загрузить контент: сид → восемь партий → реальные выпуски
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content run --rm content

# 5. Поднять приложение и прокси
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d app caddy

# 6. Проверить
curl -fsS https://stage.example.ru/api/health
docker compose --env-file .env.staging -f docker-compose.staging.yml ps
```

Первый выпуск сертификата занимает 10–60 секунд. Если Caddy отвечает
ошибкой сертификата, смотрите `docker compose logs caddy`.

Контентная задача `content`:

- запускает `db:seed` — разделы каталога и демо-темы;
- импортирует восемь партий по 60 вопросов с `--prune-missing --strict`;
- собирает реальные выпуски `db:releases` — 24 выпуска по 12 вопросов;
- **не заливает «Гарри Поттер»**: тема под юридическим условием
  ([`14-harry-potter-content.md`](../tasks/14-harry-potter-content.md) §6).
  На стенде она остаётся с демо-вопросами из сида. После подтверждения прав:
  `... --profile content run --rm -e INCLUDE_HP=1 content`.

Повторный запуск безопасен: импорт идемпотентен, а выпуски, по которым уже
есть попытки, не перезаписываются.

---

## 6. Smoke-проверка

Node на сервере не нужен: смоук запускается из образа `tools` внутри
compose-сети, где Mailpit доступен по имени сервиса.

```bash
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content run --rm --no-deps \
  --entrypoint node content scripts/smoke-staging.mjs \
  --url https://stage.example.ru \
  --basic preview:пароль \
  --mailpit http://mailpit:8025
```

Пароль можно не писать в командной строке (она остаётся в истории и видна в
`ps`), а передать переменной `SMOKE_BASIC` внутрь контейнера:

```bash
SMOKE_BASIC='preview:пароль' docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content run --rm --no-deps \
  -e SMOKE_BASIC --entrypoint node content scripts/smoke-staging.mjs --url https://stage.example.ru
```

Альтернатива — запустить с рабочей машины, открыв Mailpit по SSH-туннелю:

```bash
ssh -L 8025:127.0.0.1:8025 <сервер>
node scripts/smoke-staging.mjs --url https://stage.example.ru \
  --basic preview:пароль --mailpit http://127.0.0.1:8025
```

Что проверяется:

1. `/api/health` — 200 и `db: up`;
2. `/` и `/tests` открываются;
3. `/opengraph-image` отдаёт `200` и `image/png` (шрифты попали в образ);
4. регистрация нового пользователя → 202;
5. письмо с токеном реально дошло до Mailpit;
6. подтверждение почты → 200;
7. вход выдал сессию;
8. тема отдаёт не меньше 10 вопросов;
9. старт тренировки на 10 вопросов;
10. **до ответа** нет `isCorrect`, `correctOptionId`, `correctText`, `explanation`, `guessWord` у обычного вопроса, а также полей `accepted` и `hints`;
11. каждый ответ проверяется сервером, счёт на сервере совпадает с ответами; у обычного вопроса в ответе `correctText` и `guessWord` пустые;
12. завершение тренировки сохраняет результат;
13. страница `/attempts/<id>/result` открывается.

Локально без Mailpit (при `MAIL_TRANSPORT=log`):

```bash
node scripts/smoke-staging.mjs --url http://localhost:3000 --mail-log logs/dev-mail.log
```

Регистрация ограничена rate-limit (по умолчанию 5 в час на IP). Если smoke
упёрся в 429 — это не дефект стенда: подождите, поднимите
`AUTH_RL_REGISTER_PER_IP_H` или запускайте с другого адреса.

---

## 7. Обновление стенда

```bash
cd /srv/tests-and-quizzes
git pull
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content build app migrate content
docker compose --env-file .env.staging -f docker-compose.staging.yml run --rm migrate
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d app caddy
docker image prune -f
```

`caddy` пересоздаётся вместе с `app`, потому что Caddyfile подключён томом:
без перезапуска (или `... exec caddy caddy reload --config /etc/caddy/Caddyfile`)
изменения в нём не применятся.

Если менялся контент в `content/batches`:

```bash
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile content run --rm content
```

Порядок важен: миграции — до старта нового кода. Миграции по правилу §7.2
плана аддитивные (единственное исключение — LRN-04 с заменой `UserInterest` на
`TopicAffinity` уже применено), поэтому старый контейнер продолжает работать,
пока идёт деплой.

---

## 8. Откат

```bash
# 1. Вернуть предыдущий коммит
git log --oneline -5
git checkout <предыдущий-коммит>

# 2. Пересобрать и поднять
docker compose --env-file .env.staging -f docker-compose.staging.yml build app
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d app
```

Что важно знать:

- миграции **не откатываются автоматически**: они аддитивные, старый код
  с новой схемой совместим;
- если откат всё же требует отката схемы — это ручная операция на стенде,
  данные staging не представляют ценности (восстановление — повторный
  `migrate` + `content`);
- `docker compose down` останавливает контейнеры и **сохраняет** тома;
  `down -v` удаляет базу и сертификаты — так делать нельзя без причины;
- после отката кода повторите smoke-проверку.

---

## 9. Эксплуатация

| Действие | Команда |
|---|---|
| Статус | `docker compose --env-file .env.staging -f docker-compose.staging.yml ps` |
| Логи приложения | `... logs -f app` |
| Логи прокси и сертификатов | `... logs -f caddy` |
| Перезапуск | `... restart app` |
| Состояние БД | `... exec db psql -U quiz -d quiz -c '\dt'` |
| Веб-ящик | `ssh -L 8025:127.0.0.1:8025 <сервер>`, затем `http://localhost:8025` |
| Место на диске | `docker system df` |
| Сменить пароль стенда | новый `STAGING_AUTH_HASH` в `.env.staging`, `... up -d caddy` |

Ограничения, которые осознанно приняты:

- **бэкапов нет** — это задача OPS-02;
- **мониторинга и алертов нет** — OPS-03;
- **письма не уходят людям**: всё складывается в Mailpit, чтобы тестовые
  аккаунты 55+ не получали настоящих писем;
- **basic auth не защищает от перебора** — на staging допустимо, для
  production нужен rate-limit на прокси (QA-05);
- **«Гарри Поттер» без реальной партии** — до юридического подтверждения.

---

## 10. Типичные проблемы

| Симптом | Причина | Что делать |
|---|---|---|
| Сертификат не выпускается | DNS ещё не указывает на сервер, закрыт 80/tcp | `nslookup`, `ufw status`, `... logs caddy` |
| `502` от Caddy | `app` не прошёл healthcheck | `... ps`, `... logs app`, проверить `AUTH_SECRET` и `DATABASE_URL` |
| `/api/health` → 503 | база не готова или неверный пароль | `... ps db`, `... logs db` |
| Приложение падает на старте | невалидное окружение | в логах `Некорректные переменные окружения` — сверить с `.env.staging.example` |
| Письмо не приходит | `MAIL_TRANSPORT` не `smtp` или `SMTP_HOST` не `mailpit` | `... exec app printenv MAIL_TRANSPORT SMTP_HOST`, `... logs mailpit` |
| Basic auth не пускает даже с верным паролем | хеш не в одинарных кавычках: Compose подставил переменную после `$` и испортил хеш | заключить хеш в одинарные кавычки, `$` не удваивать, `... up -d caddy`, проверить `... exec caddy printenv STAGING_AUTH_HASH` |
| Smoke: 429 на регистрации | rate-limit 5/час на IP | подождать или сменить IP |
| `content` падает на импорте | ошибка валидации партии | лог показывает файл и номер вопроса; исправить партию и повторить |
| Пустой каталог | не запускали `content` | `... --profile content run --rm content` |

---

## 11. Файлы и откат изменений

Новые файлы задачи: `Dockerfile`, `.dockerignore`,
`docker-compose.staging.yml`, `docker/Caddyfile`, `.env.staging.example`,
`scripts/bootstrap-content.mjs`, `scripts/smoke-staging.mjs`, этот документ.
Изменены: `next.config.ts` (`output: "standalone"`), `.gitignore`
(`.env.staging`, `!.env.staging.example`), `package.json`
(`content:bootstrap`, `smoke:staging`), `README.md`,
`docs/tasks/03-development-plan.md`, `.github/workflows/ci.yml`
(проверка `docker compose config`).

Откат кода: удалить перечисленные файлы и убрать `output: "standalone"`.
Схема БД задачей не менялась, миграций нет.

Следующий шаг — **OPS-02**: production-окружение, ежедневные бэкапы и
инструкция отката с проверкой восстановления.
