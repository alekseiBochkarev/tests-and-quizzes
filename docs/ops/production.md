# OPS-02. Production-деплой, бэкапы и откат

> **ID:** `OPS-02`
>
> **Статус:** подготовлено 19.12.2026; ждёт первого развёртывания на сервере.
>
> **Задача плана:** [`docs/tasks/03-development-plan.md`](../tasks/03-development-plan.md) §4.A.

Production — боевое окружение сайта «Тесты»: настоящий HTTPS, реальная
PostgreSQL, реальная отправка писем через SMTP, открытый доступ людям и
поисковикам. В отличие от staging здесь нет basic auth и Mailpit, а реквизиты
оператора и утверждённые версии юридических документов обязательны: приложение
не стартует с черновиками и заглушками (ACC-04).

---

## 1. Что входит

| Файл | Назначение |
|---|---|
| `docker-compose.prod.yml` | `db`, `migrate`, `app`, `caddy`, `content` (профиль); ротация Docker-логов |
| `docker/Caddyfile.prod` | HTTPS Let's Encrypt без basic auth и `noindex`, без access-логов |
| `.env.production.example` | Шаблон окружения production |
| `scripts/ops/backup-db.sh` | Логический бэкап БД (`pg_dump --format=custom`) с проверкой и ротацией |
| `scripts/ops/restore-db.sh` | Восстановление БД из дампа с проверкой и ожиданием `healthy` |
| `scripts/smoke-production.mjs` | Гостевой smoke по HTTP: health, robots/sitemap, OG, тренировка, результат |
| `scripts/cleanup-guests.mjs` | Очистка устаревших гостей (GST-03), запускается с хоста по cron |
| `app/robots.txt/route.ts`, `app/sitemap.xml/route.ts` | `robots.txt` и карта сайта для поисковиков |

Схема:

```
Интернет ──80/443──> Caddy (HTTPS Let's Encrypt, без basic auth)
                        │
                        └──> app:3000 (Next.js standalone) ──> db:5432 (PostgreSQL 16)
                                      │
                                      └──SMTP──> почтовый провайдер (реальные письма)

Хост (cron):
  scripts/ops/backup-db.sh        — дамп БД в /var/backups/tests-quizzes (и копия вовне)
  scripts/cleanup-guests.mjs      — удаление гостей без активности > 30 дней
```

Наружу открыты только 80 и 443. PostgreSQL доступен только внутри
compose-сети; письма уходят реальным людям, поэтому до запуска должны быть
настроены SPF/DKIM/DMARC (§5).

---

## 2. Критерии приёмки

Отмечаются после первого развёртывания на сервере и зелёного smoke:

- [ ] приложение открывается по боевому домену с валидным сертификатом;
- [ ] миграции применяются автоматически (`migrate` до старта `app`);
- [ ] `/api/health` возвращает `200` и `db: up`;
- [ ] `robots.txt` и `sitemap.xml` отдаются, сайт не закрыт от поисковиков;
- [ ] письмо подтверждения почты реально доходит через SMTP;
- [ ] `npm run smoke:prod` (или запуск из контейнера) проходит целиком;
- [ ] ежедневный бэкап снят, проверен и восстановление проверено на тестовой БД;
- [ ] очистка гостей стоит в cron;
- [ ] секреты не лежат в репозитории (`.env.production` в `.gitignore`);
- [ ] юридические реквизиты и версии документов утверждены (ACC-04, §10).

Сейчас в репозитории готовы конфигурация, скрипты и документация; сам
production ещё не поднят, поэтому пункты выше не отмечены.

---

## 3. Что нужно до первого запуска

1. **Сервер**: 2 vCPU, 2–4 ГБ RAM, 20+ ГБ SSD, Ubuntu 24.04 LTS (или аналог).
   Сервер должен находиться в РФ: Политика конфиденциальности заявляет хранение
   данных на территории Российской Федерации (152-ФЗ).
2. **Docker Engine и плагин Compose**:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"   # перелогиниться после этого
   docker compose version
   ```
3. **DNS**: A-запись боевого домена (и `www`, если нужен) → IP сервера.
   Проверка: `nslookup your-domain.ru`. Сертификат не выпустится, пока запись
   не указывает на сервер. Для почты домен должен быть подтверждён у
   почтового провайдера (§5).
4. **Порты 80 и 443** открыты в файрволе:
   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable
   ```
5. **Репозиторий** на сервере: `git clone <url> /srv/tests-and-quizzes`,
   затем `cd /srv/tests-and-quizzes`.
6. **Юридическая готовность** (ACC-04): реквизиты оператора, утверждённые
   тексты и версии документов без `draft` — см. §10.

---

## 4. Настройка окружения

```bash
cp .env.production.example .env.production
chmod 600 .env.production
```

Заполнить все значения в `.env.production`:

| Переменная | Обязательна | Как получить / что указать |
|---|---|---|
| `PROD_DOMAIN` | да | Боевой домен без схемы; не `example.*`, не `your-domain` и не `localhost` |
| `ACME_EMAIL` | да | Почта администратора для Let's Encrypt |
| `POSTGRES_PASSWORD` | да | Только hex, не шаблонные нули: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |
| `AUTH_SECRET` | да | ≥ 32 символов, не шаблон (`replace-me`, `change-me`, `your-secret`, `example`, одинаковые символы): `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `MAIL_FROM` | да | Имя и адрес отправителя на домене сайта, например `"Тесты <no-reply@ваш-домен.ru>"`; не `localhost`, `@example.com`/`@example.ru` и не шаблон |
| `SMTP_HOST` | да | Реальный SMTP-сервер почтового провайдера; не `your-provider`, `your-domain`, `example.ru`/`example.com` |
| `SMTP_PORT` | нет | По умолчанию 587 (STARTTLS) или 465 (TLS) |
| `SMTP_SECURE` | нет | `false` для 587 + STARTTLS, `true` для 465 |
| `SMTP_USER`, `SMTP_PASSWORD` | да для провайдера | Учётные данные SMTP |
| `LEGAL_OPERATOR_NAME` | да | Владелец сайта / оператор персональных данных; запрещены заглушка «Владелец сайта «Тесты»», «staging», «ЗАМЕНИТЕ», `replace-me`, «Иванов Иван Иванович» |
| `LEGAL_OPERATOR_ADDRESS` | да | Полный почтовый адрес оператора для юридических страниц; запрещены «Примерная», `000000`, «ЗАМЕНИТЕ», `replace-me` и значение по умолчанию |
| `LEGAL_CONTACT_EMAIL` | да | Рабочая почта для обращений; запрещены `@example.*`, `your-domain`, «ЗАМЕНИТЕ», `replace-me` |
| `LEGAL_TERMS_VERSION`, `LEGAL_PRIVACY_VERSION`, `LEGAL_COOKIES_VERSION` | да | Утверждённые версии без слова `draft`; поднимаются при каждой правке текста |
| `AUTH_RL_REGISTER_PER_IP_H`, `GUEST_ATTEMPTS_PER_24H` | нет | Лимиты; по умолчанию 5 регистраций/час на IP и 3 гостевых теста за 24 часа |

Правила:

- `.env.production` не коммитится и не попадает в образ (`.gitignore`,
  `.dockerignore`);
- `APP_URL` и `DATABASE_URL` собираются в compose из `PROD_DOMAIN` и
  `POSTGRES_PASSWORD` — отдельно их прописывать не нужно;
- `TRUST_PROXY=true` уже задан в compose: без него rate-limit видел бы IP
  контейнера Caddy, а не пользователя;
- `MAIL_TRANSPORT=smtp` задан жёстко: `log` в production запрещён;
- если в значении есть `$`, `#` или пробелы (пароль SMTP, адрес, название),
  заключайте его в одинарные кавычки: `SMTP_PASSWORD='pa$$word'`. В одинарных
  кавычках Compose не подставляет переменные;
- `AUTH_SECRET` держите постоянным: его смена закрывает все сессии и обнуляет
  выданные ссылки на результаты;
- проверка, что compose видит переменные:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml config > /dev/null
  ```

Приложение проверяет окружение при старте (`lib/env.ts`). В production оно
**не запустится**, если:

- любая из `LEGAL_TERMS_VERSION`, `LEGAL_PRIVACY_VERSION`, `LEGAL_COOKIES_VERSION` содержит `draft`;
- `AUTH_SECRET` похож на шаблон: `replace-me`, `change-me`, `your-secret`, содержит `example` или состоит из одинаковых символов;
- `APP_URL` не `https://` или ведёт на `example.ru`/`example.com` (включая поддомены), `your-domain` или `localhost`;
- `DATABASE_URL` содержит шаблонный пароль (`replace-me`, `your-password` или `000…` из `.env.production.example`);
- `SMTP_HOST` содержит `replace-me`, `your-provider`, `your-domain` или `example.ru`/`example.com`;
- `MAIL_FROM` без адреса почты, содержит `localhost`, `your-domain`, `replace-me` или `@example.com`/`@example.ru`;
- `LEGAL_OPERATOR_NAME` равен значению по умолчанию или содержит «Владелец сайта», `staging`, «ЗАМЕНИТЕ», `replace-me`, «Иванов Иван Иванович»;
- `LEGAL_OPERATOR_ADDRESS` равен значению по умолчанию или содержит «Примерная», `000000`, «ЗАМЕНИТЕ», `replace-me`;
- `LEGAL_CONTACT_EMAIL` заканчивается на `@example.*` или содержит `your-domain`, «ЗАМЕНИТЕ», `replace-me`;
- `MAIL_TRANSPORT=log` (в compose жёстко задан `smtp`).

Кроме того, в любом окружении при `MAIL_TRANSPORT=smtp` обязателен `SMTP_HOST`.

---

## 5. Почта: SMTP и DNS-записи

Письма с подтверждением почты, сбросом пароля и сменой адреса должны доходить
до обычных почтовых ящиков (Mail.ru, Яндекс, Gmail), а не попадать в спам.

1. Подключите домен у почтового провайдера (Selectel, Timeweb, Яндекс 360,
   Mail.ru для бизнеса и т. п.) и получите SMTP-хост, порт, логин и пароль
   (или пароль приложения).
2. Пропишите DNS-записи, которые требует провайдер:
   - **SPF** — TXT на домене: `v=spf1 include:<spf-провайдера> -all`
     (значение include выдаёт провайдер);
   - **DKIM** — TXT/CNAME с публичным ключом и селектором провайдера;
   - **DMARC** — TXT на `_dmarc.your-domain.ru`:
     `v=DMARC1; p=none; rua=mailto:dmarc@your-domain.ru` на время проверки,
     затем `p=quarantine`;
   - при необходимости — MX-записи для приёма ответов на `LEGAL_CONTACT_EMAIL`.
3. В `.env.production` укажите `MAIL_FROM` с адресом на своём домене
   (`no-reply@your-domain.ru`) и SMTP-параметры провайдера.
4. После запуска проверьте доставку:
   - зарегистрируйте тестовый ящик на Mail.ru и Яндексе, запросите
     подтверждение почты и убедитесь, что письмо пришло не в спам;
   - посмотрите исходное письмо: `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`;
   - проверьте, что ссылка в письме ведёт на `https://your-domain.ru/...`
     (это значит, что `PROD_DOMAIN` задан верно).

Пока DNS-записи не прогрелись (обычно до 24–48 часов), письма могут попадать
в спам — это не дефект приложения.

---

## 6. Первый запуск

```bash
cd /srv/tests-and-quizzes

# 1. Собрать образы (первый раз 3–6 минут)
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content build

# 2. Поднять базу
docker compose --env-file .env.production -f docker-compose.prod.yml up -d db

# 3. Применить миграции (одноразовый контейнер)
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate

# 4. Загрузить контент: сид → восемь партий → реальные выпуски
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm content

# 5. Поднять приложение и прокси
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app caddy

# 6. Проверить
curl -fsS https://your-domain.ru/api/health
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

Первый выпуск сертификата занимает 10–60 секунд. Если Caddy отвечает ошибкой
сертификата, смотрите `docker compose --env-file .env.production -f docker-compose.prod.yml logs caddy`.

Контентная задача `content` (`scripts/bootstrap-content.mjs`):

- запускает `db:seed` — разделы каталога и демо-темы;
- импортирует восемь партий по 60 вопросов с `--prune-missing --strict`;
- собирает реальные выпуски `db:releases` — 24 выпуска по 12 вопросов;
- **не заливает «Гарри Поттер»**: тема под юридическим условием
  ([`14-harry-potter-content.md`](../tasks/14-harry-potter-content.md) §6).
  После подтверждения прав: `... --profile content run --rm -e INCLUDE_HP=1 content`.

Повторный запуск безопасен: импорт идемпотентен, а выпуски, по которым уже
есть попытки, не перезаписываются.

### Smoke-проверка

На бою smoke не регистрирует пользователя и не читает почту: сценарий проходит
гостевой путь и проверяет всё главное без создания аккаунта и без писем людям.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm --no-deps \
  --entrypoint node content scripts/smoke-production.mjs \
  --url https://your-domain.ru
```

Или с машины, у которой есть доступ к сайту:

```bash
npm run smoke:prod -- --url https://your-domain.ru
```

Что проверяется:

1. `/api/health` — 200 и `db: up`;
2. `/` и `/tests` — 200, нет неожиданного `X-Robots-Tag: noindex`;
3. `/robots.txt` и `/sitemap.xml` — 200, карта сайта не закрыта;
4. `/opengraph-image` — 200 и `image/png` (шрифты попали в образ);
5. тема (по умолчанию `geography`, можно `--topic <slug>`) отдаёт ≥ 10 вопросов;
6. гостевой старт тренировки на 10 вопросов;
7. **до ответа** нет `isCorrect`, `correctOptionId`, `correctText`, `explanation`, `guessWord` у обычного вопроса, а также полей `accepted` и `hints`;
8. каждый ответ проверяется сервером, счёт на сервере совпадает с ответами; у обычного вопроса в ответе `correctText` и `guessWord` пустые;
9. завершение тренировки сохраняет результат;
10. страница `/attempts/<id>/result` открывается.

Smoke создаёт одну гостевую запись и одну попытку — это нормально, их уберёт
очистка гостей (§8). Если старт упёрся в `429`, подождите или запустите с
другого IP: создание новых гостей ограничено `AUTH_RL_GUEST_CREATE_PER_IP_H`
(по умолчанию 10 в час на IP) и действует rate-limit старта тренировки. Лимит
гостя — 3 теста за 24 часа на cookie `quiz_guest_id` — при исчерпании даёт не
`429`, а `403 guest_limit` с мягким предложением «Сохранить результаты».

---

## 7. Бэкапы и восстановление

### 7.1. Бэкап

Скрипт `scripts/ops/backup-db.sh` снимает `pg_dump --format=custom`, проверяет,
что дамп не пустой и читается `pg_restore`, и удаляет дампы старше срока
хранения. Запуск вручную:

```bash
cd /srv/tests-and-quizzes
bash scripts/ops/backup-db.sh
ls -lh /var/backups/tests-quizzes/
```

Настройки через переменные окружения: `ENV_FILE` (`.env.production`),
`COMPOSE_FILE` (`docker-compose.prod.yml`), `BACKUP_DIR`
(`/var/backups/tests-quizzes`), `BACKUP_RETENTION_DAYS` (14).

Ежедневный запуск по cron — файл `/etc/cron.d/tests-quizzes` (владелец root,
права `644`):

```cron
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

15 3 * * * root cd /srv/tests-and-quizzes && BACKUP_DIR=/var/backups/tests-quizzes bash scripts/ops/backup-db.sh >> /var/log/tests-quizzes-backup.log 2>&1
30 3 * * 0 root cd /srv/tests-and-quizzes && docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm --no-deps --entrypoint node content scripts/cleanup-guests.mjs >> /var/log/tests-quizzes-cleanup.log 2>&1
```

**Копия вне сервера обязательна:** дамп на том же диске не спасёт при потере
VPS. Простейший вариант — `scp`/`rsync` на другой сервер или `rclone` в
S3-совместимое хранилище. Пример в отдельной строке cron (раз в сутки после
бэкапа):

```cron
45 3 * * * root rsync -a --delete /var/backups/tests-quizzes/ backup@backup-host:/backups/tests-quizzes/ >> /var/log/tests-quizzes-offsite.log 2>&1
```

Раз в месяц проверяйте бэкап не только на чтение (`pg_restore --list`), но и
восстановлением на отдельной тестовой базе (§7.2).

### 7.2. Восстановление

```bash
cd /srv/tests-and-quizzes

# 1. При необходимости снять свежий бэкап текущего состояния
bash scripts/ops/backup-db.sh

# 2. Восстановить из дампа (скрипт остановит app на время восстановления)
CONFIRM_RESTORE=yes bash scripts/ops/restore-db.sh /var/backups/tests-quizzes/db-20261219T031500Z.dump

# 3. Проверить
curl -fsS https://your-domain.ru/api/health
```

Скрипт проверяет дамп через `pg_restore --list`, останавливает `app`,
восстанавливает схему и данные (`pg_restore --clean --if-exists
--exit-on-error`), применяет миграции командой `prisma migrate deploy` в
одноразовом контейнере `migrate` (дамп мог быть снят до новой миграции),
запускает `app` и ждёт статус `healthy` до 60 секунд.

> **Внимание:** данные, появившиеся после снятия дампа, будут потеряны.
> Восстановление перезаписывает текущую базу.

---

## 8. Очистка гостей (GST-03)

Гость — строка `User` с `isGuest=true` и синтетической почтой
`guest-<uuid>@guest.invalid`. Скрипт `scripts/cleanup-guests.mjs` удаляет
только гостей, у которых `updatedAt` старше порога и нет попыток за этот
период; обычных пользователей и обезличенные удалённые аккаунты он не трогает.
Попытки, прогресс и статистика гостя удаляются каскадом.

```bash
# Посмотреть, сколько гостей будет удалено (ничего не удаляет)
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm --no-deps \
  --entrypoint node content scripts/cleanup-guests.mjs --dry-run

# Удалить гостей без активности больше 30 дней (порог по умолчанию)
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm --no-deps \
  --entrypoint node content scripts/cleanup-guests.mjs

# Другой порог
... --profile content run --rm --no-deps --entrypoint node content scripts/cleanup-guests.mjs --days 14
```

Персональные данные скрипт не печатает: только количество записей и порог
даты. В cron очистка стоит раз в неделю (§7.1); при желании запускайте чаще.
Для локальной БД без Docker: `npm run guests:cleanup -- --dry-run`.

---

## 9. Обновление и откат

### 9.1. Обновление

```bash
cd /srv/tests-and-quizzes

# 0. Свежий бэкап перед обновлением
bash scripts/ops/backup-db.sh

# 1. Забрать код
git pull

# 2. Пересобрать образы
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content build app migrate content

# 3. Применить миграции до старта нового кода
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate

# 4. Поднять новое приложение
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app

# 5. Если менялся контент в content/batches
docker compose --env-file .env.production -f docker-compose.prod.yml --profile content run --rm content

# 6. Если менялся Caddyfile.prod
docker compose --env-file .env.production -f docker-compose.prod.yml exec caddy \
  caddy reload --config /etc/caddy/Caddyfile

# 7. Почистить старые образы и проверить
docker image prune -f
curl -fsS https://your-domain.ru/api/health
```

Порядок важен: миграции — до старта нового кода. Миграции по правилу §7.2
плана аддитивные (единственное исключение — LRN-04 с заменой `UserInterest` на
`TopicAffinity` уже применено), поэтому старый контейнер продолжает работать,
пока идёт деплой. После обновления повторите smoke (§6).

### 9.2. Откат кода

```bash
cd /srv/tests-and-quizzes
git log --oneline -5
git checkout <предыдущий-коммит>
docker compose --env-file .env.production -f docker-compose.prod.yml build app
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app
curl -fsS https://your-domain.ru/api/health
```

Что важно знать:

- миграции **не откатываются автоматически**: они аддитивные, старый код с
  новой схемой совместим;
- `docker compose down` останавливает контейнеры и **сохраняет** тома;
  `down -v` удаляет базу и сертификаты — так делать нельзя без причины;
- если после обновления повреждены данные или новая миграция несовместима со
  старым кодом — откатите код и восстановите БД из бэкапа, снятого до
  обновления (§7.2);
- после отката кода повторите smoke-проверку.

---

## 10. Юридический чек-лист перед публикацией (ACC-04)

Приложение само не пустит в production черновики и заглушки, но юридическую
готовность это не заменяет:

- [ ] `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL` —
      настоящие реквизиты оператора; почта из `LEGAL_CONTACT_EMAIL` реально
      принимает письма;
- [ ] тексты `/legal/terms`, `/legal/privacy`, `/legal/cookies` проверены
      юристом; версии без слова `draft`; после любой правки версия поднята;
- [ ] оператор уведомил Роскомнадзор об обработке персональных данных
      (152-ФЗ, ст. 22), если это требуется;
- [ ] сервер и резервные копии находятся в РФ (152-ФЗ, локализация данных);
- [ ] подтверждены права на контент «Гарри Поттер» — без подтверждения тема
      не заливается (`content` не включает её без `INCLUDE_HP=1`), а на боевом
      сайте она остаётся демо-темой;
- [ ] независимое подтверждение факт-чека контента (CNT-06);
- [ ] Cookie-политика соответствует реальности: аналитических и рекламных
      сервисов нет, переключатели ничего не загружают;
- [ ] почта для обращений субъектов ПДн проверяется ответственным лицом.

После запуска проверьте в браузере: футер ведёт на все три юридические
страницы, реквизиты отображаются, пометки «Черновик» нет, `/robots.txt` и
`/sitemap.xml` открываются по боевому домену.

---

## 11. Мониторинг и эксплуатация

| Действие | Команда / способ |
|---|---|
| Статус | `docker compose --env-file .env.production -f docker-compose.prod.yml ps` |
| Логи приложения | `docker compose --env-file .env.production -f docker-compose.prod.yml logs -f app` |
| Логи прокси | `docker compose --env-file .env.production -f docker-compose.prod.yml logs -f caddy` |
| Health | `curl -fsS https://your-domain.ru/api/health` (внешний uptime — OPS-03) |
| Перезапуск приложения | `docker compose --env-file .env.production -f docker-compose.prod.yml restart app` |
| Состояние БД | `docker compose --env-file .env.production -f docker-compose.prod.yml exec db psql -U quiz -d quiz -c '\dt'` |
| Место на диске | `df -h`, `docker system df` |
| Сертификат | Caddy продлевает автоматически; логи `... logs caddy` |

Что уже настроено и что осознанно отложено:

- **ротация логов** — Docker `json-file`, 10 МБ × 5 файлов на сервис;
- **access-логи Caddy выключены**: в ссылках подтверждения и сброса пароля
  есть токены в query string, им незачем попадать в файлы;
- **структурные события** `guest_created` и `guest_merged` пишутся в логи
  приложения JSON-строками без персональных данных; пароли, токены, хеши и
  полные адреса почты не логируются;
- **мониторинга и алертов нет** — это OPS-03 (внешний uptime, ошибки 5xx,
  алерты в Telegram/почту);
- **нагрузочного теста и пентеста не было** — QA-05.

---

## 12. Типичные проблемы

| Симптом | Причина | Что делать |
|---|---|---|
| Сертификат не выпускается | DNS ещё не указывает на сервер, закрыт 80/tcp | `nslookup`, `ufw status`, `... logs caddy` |
| `502` от Caddy | `app` не прошёл healthcheck или не стартовал | `... ps`, `... logs app`; часто причина — невалидные env ниже |
| Приложение падает на старте | невалидное окружение: draft-версия, заглушка/шаблон реквизитов или секрета, `example.*`/`your-domain`, `http://` в `APP_URL`, `MAIL_TRANSPORT=log`, `smtp` без `SMTP_HOST` | в логах `Некорректные переменные окружения` — исправить `.env.production`, `... up -d app` |
| `/api/health` → 503 | база не готова или неверный `POSTGRES_PASSWORD` | `... ps db`, `... logs db` |
| Письма не уходят | неверные `SMTP_*` или провайдер блокирует вход | `... logs app` (ошибки транспорта), сверить хост/порт/`SMTP_SECURE`, пароль приложения |
| Письма в спаме | нет SPF/DKIM/DMARC или DNS ещё не обновился | проверить DNS-записи (§5), `dig TXT your-domain.ru`, `dig TXT _dmarc.your-domain.ru` |
| Ссылка в письме ведёт не туда | неверный `PROD_DOMAIN` или `APP_URL` | исправить `PROD_DOMAIN`, `... up -d app` |
| Smoke: 429 | превышен IP-лимит создания гостей (`AUTH_RL_GUEST_CREATE_PER_IP_H`) или rate-limit старта | подождать или запустить с другого IP |
| Smoke: `403 guest_limit` | гость исчерпал лимит 3 теста за 24 часа | запустить с чистой cookie/нового браузера или подождать сутки |
| Бэкап не создаётся | нет прав на `BACKUP_DIR`, диск полон, контейнер `db` не запущен | `df -h`, права каталога, `... ps db` |
| После восстановления `app` не healthy | дамп от другой версии схемы или не хватило времени | `... logs app`, дождаться, при необходимости `... run --rm migrate` |
| Пустой каталог / sitemap только со статикой | не запускали `content` | `... --profile content run --rm content` |
| Диск переполнен | старые образы и логи | `docker image prune -f`, `docker system df`, проверить `/var/backups` |

---

## 13. Файлы и откат изменений

Новые файлы задачи: `docker-compose.prod.yml`, `docker/Caddyfile.prod`,
`.env.production.example`, `scripts/ops/backup-db.sh`,
`scripts/ops/restore-db.sh`, `scripts/smoke-production.mjs`, этот документ.
Отдельно (GST-03): `scripts/cleanup-guests.mjs`. Отдельно (ACC-04):
`lib/legal.ts`, `components/legal/LegalDraftNotice.tsx`, переписанные
`app/legal/*`. Отдельно (публичный запуск): `app/robots.txt/route.ts`,
`app/sitemap.xml/route.ts`.

Изменены: `.gitignore` (`.env.production`, `!.env.production.example`),
`package.json` (`smoke:prod`, `guests:cleanup`), `.github/workflows/ci.yml`
(проверка `docker compose config` для production), `.env.example`,
`.env.staging.example`, `docker-compose.staging.yml`, `lib/env.ts`,
`lib/guest/*`, `tests/unit/env.test.ts`, `README.md`,
`docs/tasks/03-development-plan.md`.

Схема БД задачами OPS-02 и ACC-04 не менялась, миграций нет. Откат кода:
вернуть предыдущий коммит и пересобрать `app` (§9.2); данные и тома не
затрагиваются.
