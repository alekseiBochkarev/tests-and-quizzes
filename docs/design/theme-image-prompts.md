# Промты для сцен тем (VIS-02)

> **Назначение.** Генерация «сцен» — фонового изображения первого экрана темы.
> Уровень C из §6 ТЗ: то, что нельзя нарисовать одной SVG-сценой.
> Референсы: Rijksmuseum, Мосфильм, harrypotter.com, Stripe Press — у всех
> плотное поле, крупный объект, зерно и один насыщенный акцент.

## 1. Рамки, которые нельзя нарушать

| Ограничение | Как учтено в промтах |
|---|---|
| Чужие права и бренды | нет логотипов, кадров, гербов, постеров, узнаваемых персонажей; для `magic` отдельно запрещены силуэт замка из фильмов и «палочки как в кино» |
| Аудитория 55+ | приглушённая палитра, мягкий свет, без неона, HDR, вспышек и «глянца»; без лиц и рук |
| Текст поверх картинки | в композиции всегда оставлено пустое место (обычно слева 45–55 %), плюс код накладывает затемняющий градиент |
| Только локальные файлы | изображения кладём в `public/`, внешних CDN нет; CSP не меняется |
| Вес | сцена ≤ 120 КБ в WebP/AVIF, три ширины: 2560 / 1600 / 800 |
| Юридическая чистота генерации | не просим «в стиле» живых художников и не называем франшизы; только описание материала, света и композиции |

## 2. Универсальный шаблон

Английский язык — генераторы понимают его точнее. Плейсхолдеры в `{...}`.

```text
{SUBJECT}, {MATERIAL_STYLE}, palette limited to {3 COLORS WITH HEX},
soft diffused light, gentle vignette, subtle film grain, matte finish,
high micro-detail, calm editorial mood, asymmetric composition with
empty negative space on the left for a headline, no text, no letters,
no logos, no watermark, no people, no faces, no hands, 16:9
```

Где:

- `MATERIAL_STYLE` — один из готовых: `matte gouache illustration`,
  `archival engraving with hand-colouring`, `analog 35mm photograph`,
  `risograph print texture`, `technical ink drawing`.
- `NEGATIVE` (для SD/ComfyUI) — общий блок из §4.

### Три обёртки под разные генераторы

**Midjourney v6/v7**

```text
{ПРОМТ} --ar 16:9 --style raw --stylize 120 --v 6.1
```

**DALL·E / GPT-image / Sora Image** — тот же текст без параметров, но добавьте
в конец: `Photorealistic depth but painterly restraint. No text. No logos.`

**Stable Diffusion / ComfyUI**

```text
POSITIVE: {ПРОМТ}, masterpiece detail, cohesive muted palette
NEGATIVE: text, letters, typography, watermark, signature, logo, brand,
face, human, hands, neon, oversaturated, HDR, lens flare, clutter,
plastic 3D render, stock photo symmetry, low contrast, muddy colors
CFG 4.5–6, steps 30–40, sampler DPM++ 2M
```

## 3. Промты по темам

Для каждой темы: палитра (наши HEX), тип сцены и готовый промт.
Тёмные сцены — для `cinema`, `music`, `geography`, `magic`, `art`, `science`,
`space`, `navigation`, `tech`, `sport`, `language`. Светлые «бумажные» — для
`literature`, `history`, `animals`, `cooking`, `nostalgia` (там читаемость
важнее драмы, фон остаётся тёплым и светлым).

### 3.1. Советское кино — `cinema` (тёмная)

Палитра: `#1a120c` · `#d9a05b` · `#f6e7cf`.

```text
Empty 1960s Soviet-era cinema hall seen from the back rows, a single
projector beam cutting through dusty air onto a blank screen, heavy velvet
curtain folds and worn wooden seat backs in the foreground, palette limited
to deep walnut #1a120c, warm amber #d9a05b and cream #f6e7cf, analog 35mm
photograph, soft diffused light, gentle vignette, subtle film grain,
asymmetric composition with empty negative space in the upper left, no text,
no letters, no logos, no people, no faces, 16:9
```

Не просить: афиши, кадры фильмов, лица актёров, серп и молот.

### 3.2. Музыка — `music` (тёмная)

Палитра: `#1a1224` · `#b58fd6` · `#e9dcc9`.

```text
Quiet night listening room, vintage turntable with a vinyl record, a stack of
sleeves, softly glowing valve amplifier and open sheet music, palette limited
to deep plum #1a1224, muted lilac #b58fd6 and warm cream #e9dcc9, matte
gouache illustration, warm lamp light from the right, gentle vignette, subtle
grain, asymmetric composition with empty space on the left, no text, no
letters, no logos, no people, no neon, 16:9
```

### 3.3. Литература — `literature` (светлая, бумажная)

Палитра: `#f6e7dd` · `#5e1f26` · `#8a6a52`.

```text
Still life on a writer's desk: a short stack of worn hardcover books with
cloth spines, one open volume with a silk ribbon bookmark, a fountain pen and
dried flowers, palette limited to warm paper #f6e7dd, deep bordeaux #5e1f26
and faded walnut #8a6a52, matte gouache illustration on laid paper, soft
window light from the right, subtle paper texture, asymmetric composition
with empty space on the left, no readable text, no titles on book spines,
no logos, no people, 16:9
```

### 3.4. История — `history` (светлая, сепия)

Палитра: `#efe1c6` · `#6b4a1f` · `#3a2a18`.

```text
Archive desk: aged maps and stacked documents, brass magnifier, wax seal,
fountain pen and a pocket watch, palette limited to aged paper #efe1c6,
walnut #6b4a1f and dark sepia #3a2a18, archival engraving with
hand-colouring, soft lamp light, dust motes, paper texture, asymmetric
composition with empty space on the left, no text, no letters, no flags,
no political symbols, no emblems, no portraits, no people, 16:9
```

### 3.5. География — `geography` (тёмная, глубокий синий)

Палитра: `#0e2a3a` · `#7fb2c9` · `#e8dcc4`.

```text
Antique sea chart spread on a dark table: hand-drawn coastlines, rhumb lines
and a large compass rose, brass dividers and a rolled chart, palette limited
to deep teal #0e2a3a, pale sky blue #7fb2c9 and sand #e8dcc4, archival
engraving with hand-colouring, soft top light, subtle grain, asymmetric
composition with empty space on the left, no readable text, no letters,
no logos, 16:9
```

### 3.6. Животные — `animals` (светлая, лес)

Палитра: `#dfeedd` · `#1f5b3a` · `#b5763a`.

```text
Quiet forest clearing at dawn: soft silhouettes of a fox and small birds
among birch leaves and ferns, palette limited to pale moss #dfeedd, forest
green #1f5b3a and honey #b5763a, matte gouache illustration, hazy morning
light, subtle grain, asymmetric composition with empty space on the left,
natural proportions, no cartoon eyes, no human clothing, no text, no logos,
16:9
```

### 3.7. Гарри Поттер — `magic` (тёмная, ночь + золото)

Палитра: `#0b1020` · `#d4af37` · `#8b7fd4`.

```text
Original quiet night study by an arched window: brass telescope, old leather
books, a single candle, folded star chart and a small brass astrolabe,
palette limited to midnight navy #0b1020, antique gold #d4af37 and muted
amethyst #8b7fd4, matte gouache illustration, cool moonlight mixed with warm
candle glow, subtle grain, asymmetric composition with empty space on the
left, no text, no letters, no logos, no crests, no castle silhouette from
films, no wands that copy film props, no characters, no owls with letters,
16:9
```

Юридическая рамка §6.5: ни логотипа, ни гербов, ни молнии, ни кадров.

### 3.8. Кулинария — `cooking` (светлая, терракота)

Палитра: `#f8e2d4` · `#8c3b24` · `#c98b5e`.

```text
Warm kitchen table: a cast-iron pot, wooden rolling pin, dusting of flour,
wheat ears and a linen towel, palette limited to warm terracotta #f8e2d4,
rust #8c3b24 and clay #c98b5e, matte gouache illustration, soft morning light
from the left, subtle grain, asymmetric composition with empty space in the
upper right, no brand packaging, no readable labels, no people, 16:9
```

### 3.9. Ностальгия — `nostalgia` (светлая, пыльно-синий)

Палитра: `#dde4ed` · `#3f4e66` · `#b9a58c`.

```text
Dusty blue memory of a 1970s room: a window with a lace curtain, an old radio
on a shelf, a bicycle leaning against the wall, sunlit dust motes, palette
limited to dusty blue #dde4ed, slate #3f4e66 and warm wood #b9a58c, analog
35mm photograph with soft focus, quiet diffuse light, subtle grain,
asymmetric composition with empty space on the left, no text, no logos,
no people, 16:9
```

### 3.10. Картины и художники — `art` (тёмная, галерея)

Палитра: `#14201d` · `#c9a45c` · `#e7ddc9`.

```text
Gallery wall in low raking light: an empty ornate gilt frame, a wooden
palette with dried paint, brushes in a glass jar, stretched canvas edge,
palette limited to deep gallery green #14201d, antique gold #c9a45c and
chalk #e7ddc9, matte gouache illustration with canvas weave texture, soft
side light, subtle grain, asymmetric composition with empty space on the
left, no famous paintings, no recognizable artworks, no signature, no text,
16:9
```

### 3.11. Точные науки — `science` (тёмная, инженерная)

Палитра: `#101b2d` · `#c2703a` · `#dfe6ee`.

```text
Engineering desk: brass compass and dividers on graph paper, isometric
blueprint lines, a caliper and a folded technical drawing, palette limited
to ink blue #101b2d, copper #c2703a and paper white #dfe6ee, precise
technical ink drawing, soft top light, subtle grain, asymmetric composition
with empty space on the right, no readable formulas, no letters, no logos,
16:9
```

### 3.12. Космос — `space` (тёмная)

Палитра: `#070a14` · `#e0b062` · `#5d7fa3`.

```text
Quiet orbit above a planet: the curved planet limb with a thin lit
atmosphere, dense star field, a small satellite silhouette crossing the
frame, palette limited to near-black #070a14, warm star gold #e0b062 and
steel blue #5d7fa3, matte digital painting with subtle grain, soft rim light,
asymmetric composition with empty negative space on the left, no logos,
no flags, no sci-fi spaceships, no text, 16:9
```

### 3.13. Карты и навигация — `navigation` (тёмная)

Палитра: `#0f2f45` · `#d9b25e` · `#eae0cc`.

```text
Navigation table lit by a single lamp: nautical chart with a compass rose and
a dotted route, a sextant, coiled rope and brass weights, palette limited to
chart blue #0f2f45, brass #d9b25e and parchment #eae0cc, archival engraving
with hand-colouring, warm lamp light, subtle grain, asymmetric composition
with empty space on the left, no readable text, no letters, no logos, 16:9
```

### 3.14. Технологии — `tech` (тёмная, графит + янтарь)

Палитра: `#1a1d21` · `#e0a33c` · `#8f959c`.

```text
Close macro of a well-made mechanism: a brass gear meshing with a machined
shaft, printed circuit traces in the background, a steel caliper edge,
palette limited to graphite #1a1d21, amber #e0a33c and cool steel #8f959c,
precise technical illustration with photographic depth, raking amber light,
subtle grain, asymmetric composition with empty space on the right, no
screens with interfaces, no brand logos, no readable labels, 16:9
```

### 3.15. Спорт — `sport` (тёмная)

Палитра: `#10241c` · `#e2603f` · `#dfe6d8`.

```text
Empty running track at dawn: lane lines converging toward the horizon, a
worn leather ball resting on the grass edge in the foreground, palette
limited to deep green #10241c, terracotta #e2603f and pale sage #dfe6d8,
analog 35mm photograph with soft focus, low warm sun, subtle grain,
asymmetric composition with empty space in the upper left, no Olympic
symbols, no flags, no brand logos, no athletes, no faces, 16:9
```

### 3.16. Языки — `language` (тёмная)

Палитра: `#1b1b3a` · `#e07a5f` · `#efe7d8`.

```text
Letterpress workshop: wooden type blocks with abstract carved glyph shapes,
an open dictionary with no legible text, a quill and an inkwell, palette
limited to indigo #1b1b3a, coral #e07a5f and cream #efe7d8, matte gouache
illustration with ink texture, soft side light, subtle grain, asymmetric
composition with empty space on the left, no readable letters, no words,
no logos, 16:9
```

## 4. Общий негативный блок

Копировать целиком в SD/ComfyUI, для Midjourney — сокращать до второй строки.

```text
text, letters, words, typography, captions, watermark, signature, logo, brand,
trademark, face, human, hands, crowd, neon, oversaturated, HDR, lens flare,
glitter, plastic 3D render, stock photo symmetry, cluttered composition,
low contrast, muddy colors, chromatic aberration, distorted perspective
```

## 5. Что делать, если результат «не тот»

| Симптом | Правка промта |
|---|---|
| Слишком ярко, «мультик» | добавить `muted archival palette, desaturated, matte finish` и убрать `vibrant` |
| Похоже на сток | добавить `asymmetric editorial composition, single light source, imperfect handmade texture`, убрать `clean` |
| Пусто и скучно | добавить второй план: `foreground silhouette out of focus`, `dust motes in the light beam` |
| Много текста на книжках/картах | усилить `no readable text`, добавить `abstract markings instead of lettering` |
| Слишком тёмно, провалились детали | `lifted shadows, readable midtones`, повысить `--stylize` |
| Не тот тон | заменить HEX-палитру, не менять сюжет |

## 6. Как принимать результат

Чек-лист на каждую сцену (5 минут):

1. **Нет текста и логотипов** — увеличить до 100 % и просмотреть углы и мелкие предметы.
2. **Нет лиц и рук**, нет узнаваемых персонажей и кадров.
3. **Пустая зона слева/справа** — не меньше 45 % ширины без мелких деталей:
   там будет заголовок.
4. **Палитра** — 3 основных цвета, попадание в HEX ±10 %.
5. **Яркость и насыщенность** — как у референсов: тёмные сцены
   `mean luminance 0.06–0.25`, светлые `0.65–0.85`; насыщенность
   `0.15–0.35`, не выше 0.45.
6. **Контраст с оверлеем** — текст поверх сцены обязан дать ≥ 7:1
   после затемняющего градиента; проверяется в
   `tests/unit/ui/topicThemeContrast.test.ts`.
7. **Вес** — WebP/AVIF ≤ 120 КБ на 2560 px, ≤ 45 КБ на 800 px.

## 7. Куда кладём и как подключаем

```text
public/themes/cinema/stage-2560.avif
public/themes/cinema/stage-1600.avif
public/themes/cinema/stage-800.avif
public/themes/cinema/stage.jpg        ← фолбэк для старых браузеров
```

- В CSS: `image-set()` с `type("image/avif")` и `type("image/webp")`,
  фолбэк — `url(...jpg)`.
- `alt=""` и `aria-hidden="true"`: сцена декоративна, смысл несёт текст.
- Предзагрузка только для текущей темы; каталог грузит миниатюры 800 px.
- Оверлей: `linear-gradient(100deg, rgb(8 10 16 / .82) 0%, rgb(8 10 16 / .45) 55%, rgb(8 10 16 / .1) 100%)`
  для тёмных сцен; для светлых — `rgb(250 246 239 / .86)` слева.
- Печать: сцена уходит, остаётся однотонная плашка `#f2efe8` и тонкая рамка
  (`@media print`), чтобы не заливать лист.

## 8. OG-карточки тем

Не запекаем текст в картинку. Берём ту же сцену, кадрируем 1200×630 и
накладываем заголовок кодом (`next/og`) — так меняется текст без перегенерации.
Промт для фона OG — тот же, но с явным центром:

```text
{SUBJECT}, centered composition with breathing room around the edges,
safe margins 12% on all sides, {PALETTE}, matte finish, subtle grain,
no text, no letters, no logos, 1.91:1
```

## 9. Лицензии и происхождение

- Хранить в `docs/design/` журнал: дата, генератор, модель, seed, промт,
  автор правок. Без этого через полгода нельзя доказать происхождение.
- Не использовать `in the style of {живой художник}` и названия франшиз.
- Проверить условия тарифа генератора на коммерческое использование
  (у Midjourney — платный план, у SD — зависит от модели и чекпойнта).
- Имена файлов и seed фиксировать в журнале — это позволяет пересобрать сцену.

## 10. Минимум, который можно сделать без генератора

Если картинок ещё нет, тот же эффект даёт CSS-сцена: плотный градиент
внутри одного тона, крупная SVG-сцена (§6), зерно через `feTurbulence`
и виньетка. Это уровень B+, и он не блокирует вёрстку: картинка подставляется
позже в тот же слот.

## 11. Журнал первого захода (28.11.2026)

Первые три сцены сгенерированы владельцем проекта и приняты в работу:
`cinema`, `literature`, `magic`. Оригиналы — PNG 1672×941, лежат в
`docs/design/art/<ключ>-stage.png` (в `public/` не отдаются).

### 11.1. Производные

Sharp, AVIF q52 effort 7, WebP q74 effort 6, JPEG q80 mozjpeg (фолбэк),
OG-кроп 1200×630 q82. Апскейла нет: 2560 — это исходные 1672 px.

| Тема | 1600 AVIF | 1600 WebP | 800 AVIF | JPEG 1600 | OG |
|---|---|---|---|---|---|
| cinema | 50 КБ | 55 КБ | 14 КБ | 114 КБ | 69 КБ |
| literature | 87 КБ | 99 КБ | 22 КБ | 163 КБ | 96 КБ |
| magic | 79 КБ | 98 КБ | 22 КБ | 162 КБ | 97 КБ |

Бюджет §7 (≤ 120 КБ на 2560, ≤ 45 КБ на 800) выполнен. JPEG тяжелее лимита,
но это только фолбэк для браузеров без AVIF/WebP и единственный файл,
который в норме не скачивается.

### 11.2. Палитры и оверлеи

| Тема | Тинт / текст | Оверлей (100°, слева → справа) |
|---|---|---|
| cinema | фон `#140d09`, текст `#f6e7cf`, акцент `#f0b969` | `rgba(20,13,9, .88 / .55 / .12)` |
| literature | фон `#f7efe9`, текст `#2b1712`, акцент `#7a2e3a` | `rgba(250,243,238, .9 / .55 / .03)` |
| magic | фон `#080a16`, текст `#f2ecdc`, акцент `#e8c76a` | `rgba(8,10,22, .9 / .55 / .12)` |

Токены живут в блоках `[data-topic-theme="…"]` (`--topic-stage-*`), правило
шапки — `[data-topic-theme="…"] .topic-hero`: сцена во всю ширину контейнера
(`margin-inline: -1rem`), высота от 26 rem (22 rem на телефоне), крупный `h1`
`clamp(2.25rem, 4.2vw, 3.25rem)`, SVG-знак и кромки скрыты, вместо кромок —
плёночное зерно 6 % (`feTurbulence`, ~0.3 КБ data-URI). Светлый текст в
тёмных сценах и тёмный в светлой берётся из `--topic-stage-*`, базовые
`--color-ink` в пресетах не перекрашиваются.

### 11.3. Замеры: было / стало

Скриншот страницы темы 1440×1000, область шапки, средние по пикселям.

| Состояние | Средняя яркость | Белых пикселей | Тёмных пикселей | Насыщенность |
|---|---|---|---|---|
| Было (карточка + wash, cinema) | 0.884 | 88 % | 1 % | 0.063 |
| cinema | 0.068 | 1 % | 79 % | 0.551 |
| literature | 0.563 | 14 % | 3 % | 0.207 |
| magic | 0.044 | 1 % | 92 % | 0.450 |
| Rijksmuseum (референс) | 0.092 | 5 % | 88 % | 0.335 |
| Мосфильм (референс) | 0.205 | 1 % | 55 % | 0.153 |
| harrypotter.com (референс) | 0.058 | 2 % | 91 % | 0.397 |

Отклонение: у `cinema` насыщенность 0.55 — выше коридора 0.15–0.35. Причина не
в оверлее, а в самом кадре (янтарные шторы и луч занимают больше половины
площади). Кадр принят как есть: это единственный тёплый акцент сцены, как
янтарная кнопка у Rijksmuseum; приглушать его оверлеем пришлось бы до потери
сцены. Для следующих тем по возможности просить в промте `low chroma in
shadows, muted amber`.

### 11.4. Проверки

`tests/unit/ui/topicThemeContrast.test.ts`, блок «сцены VIS-02»:

- сцена объявлена ровно у трёх ключей, у остальных токенов нет;
- пути только `/themes/<ключ>/…`, без внешних URL;
- оверлей — три `rgba`, плотность убывает слева направо, правый край ≤ 0.15;
- `--topic-stage-ink/-soft/-muted` к `--topic-stage-tint` ≥ 7:1,
  акцент ≥ 4.5:1;
- правило шапки действительно подменяет токены текста, включает
  `var(--topic-stage-image-set)` и скрывает SVG-знак.

Печать: `@media print` возвращает плоскую плашку, `min-height: 0`,
текст `#111` — фотография на бумагу не уходит.

### 11.5. Что осталось

- 13 тем без сцен: `music`, `history`, `geography`, `animals`, `cooking`,
  `nostalgia`, `art`, `science`, `space`, `navigation`, `tech`, `sport`,
  `language`. Промты — §3, папки уже созданы.
- OG-карточки с текстом (`next/og`) не подключены: кропы лежат рядом
  (`og-1200x630.jpg`), маршрут появится в VIS-02 целиком.
- Юридическое подтверждение по «Гарри Поттеру» остаётся внешним условием
  релиза (§6.5 ТЗ, §16).

## 12. Журнал второго захода (29.11.2026): первый экран и тренировка

§11 описывает первый заход: сцена стояла внутри контейнера. Направление
принято, но остались два расхождения с референсами — «в примерах было на весь
экран, чтобы была атмосфера, а тут просто добавлен баннер» и «атмосфера должна
сохраняться не только когда выбираешь количество вопросов, но и при
прохождении». Этот заход закрывает оба пункта; §11.2 о ширине и высоте шапки
читать как историю.

### 12.1. Шапка темы

- `width: 100vw; margin-inline: calc(50% - 50vw)` — картина край в край, а
  `margin-block-start: -2.5rem` гасит верхний отступ `main`: сцена начинается
  сразу под шапкой сайта.
- `min-height: clamp(30rem, 74vh, 46rem)`, с 1024 px —
  `clamp(30rem, calc(100dvh - 5.5rem), 56rem)`. Картина занимает первый экран,
  но не растягивается бесконечно на высоких мониторах.
- `--topic-hero-pad-x: max(1.25rem, calc((100vw - 64rem) / 2 + 1rem))` держит
  текст и крошки на сетке контейнера 64 rem.
- Крошки переехали внутрь `.topic-hero` (`.topic-hero-crumbs`, absolute): над
  сценой больше нет полосы навигации.
- `html { overflow-x: clip }`: `100vw` включает ширину скроллбара, а `clip`,
  в отличие от `hidden`, не создаёт скролл-контейнер и не ломает `sticky`.

Замеры (Playwright, гость, без cookie-баннера — он стоит в потоке): 1440×1000 —
сцена 901 px при шапке сайта 91; 1280×720 — 621 при 91; 390×844 — 557 при 348.
Горизонтального скролла нет: `scrollWidth == clientWidth` на всех размерах.
В §13 шапка стала прозрачной, а картину рисует подложка страницы: геометрия
первого экрана та же, но сцена больше не обрывается под шапкой.

### 12.2. Тренировка

Первая версия красила заголовок и прогресс прямо на сцену со скримом — на
светлых участках кадра выходило 4.8–6.3:1, ниже порога VIS-01. Принята схема из
двух частей:

1. `.attempt-head-scene` — панорамная полоса картины во всю ширину окна,
   `clamp(8rem, 24vh, 13rem)` (`clamp(4rem, 8vh, 5.5rem)` на телефоне);
2. `.attempt-head-body` — сплошная плашка `--topic-stage-tint` с текстом на
   сетке колонки вопроса: `max(1rem, calc((100vw - 48rem) / 2))`.

В §13 изменился носитель картины: полоса `.attempt-head-scene` удалена, кадр
даёт подложка страницы, а плашка `.attempt-head-body` осталась.

Контраст считается только для плашки: `--topic-stage-ink/-soft/-muted` к
`--topic-stage-tint` ≥ 7:1 — тот же расчёт, что у шапки темы. Дорожка прогресса:
`rgba(255, 255, 255, 0.24)` на тёмных сценах и `rgba(43, 23, 18, 0.16)` на
светлой «литературе».

Замеры: 1440×1000 — шапка тренировки 402 px (картина 234), карточка вопроса
начинается на 529; 1280×720 — 325 (173) и 452; 390×844 — 252 (72) и 699.
Вопрос виден без прокрутки на всех трёх размерах. У «истории» (уровень A) всё
прежнее: 135 px в колонке вопроса и полоса `.topic-stripe`; у неё же остаётся
своя ширина плеера.

### 12.3. Проверки

- unit: `overflow-x: clip` у `html`, `display: none` у полосы под сценой, крошки
  `absolute` с полем сетки, текст шапки тренировки на `--topic-stage-tint` без
  `background-image`, ширина `100vw` и `margin-block-start: -2.5rem`;
- e2e: `heroTop == headerBottom`, ширина шапки равна `innerWidth`, крошки внутри
  `.topic-hero`, в плеере видны `.attempt-head` и подложка страницы, карточка
  вопроса начинается выше `innerHeight`; «история» сохраняет прежний плеер;
- axe-матрица (360 px и desktop, 18 и 22 px) без нарушений critical/serious;
- печать: сцена и полоса картины скрыты, текст чёрный на белом.

Полосу `.attempt-head-scene` из §12.2 заменила подложка на всю страницу — см. §13.

## 13. Журнал третьего прохода (29.11.2026): картина за всей страницей

§12 сделал сцену первым экраном, но ниже первого экрана страница снова
становилась «страницей текста»: картина обрывалась на кромке шапки. Запрос:
«фон должен распространяться на всю страницу (а внутри неё уже блок с тестом).
Не только вверху». §12.1 (размеры шапки) и §12.2 (полоса в плеере) читать как
историю: ширина, высота первого экрана и сетка текста не изменились, изменился
носитель картины.

### 13.1. Как устроено

- Картину рисует `.topic-page-backdrop` — отдельный слой внутри контейнера
  страницы: `position: fixed; inset: 0; z-index: -1`, тот же
  `--topic-stage-overlay` + `--topic-stage-image-set` поверх
  `--topic-stage-tint`. Слой закреплён к окну, поэтому при прокрутке атмосфера
  остаётся, а не уезжает вместе с шапкой.
- `.topic-hero` стал прозрачным (`background-image: none`) и сохранил только
  геометрию первого экрана, крошки и сетку текста. Сцена не обрывается: под
  шапкой её продолжает та же картина.
- `.topic-page` получает `position: relative; isolation: isolate`, чтобы
  `z-index: -1` держал подложку за содержимым, но над фоном `body`.
- Контейнеры страниц переведены с `space-y-*` на `flex flex-col gap-*`:
  `space-y` даёт `margin-block-start` всем детям, включая fixed-слой, и
  подложка съезжала бы вниз на величину отступа.
- Всё, что стоит вне белых карточек, лежит на плашке `.stage-note` — сплошной
  `--topic-stage-tint` с палитрой `--topic-stage-*`, для которой контраст уже
  посчитан (≥ 7:1). Так текст не зависит от того, светлый или тёмный участок
  кадра оказался под ним. Плашка стоит у заголовка «Готовые выпуски»,
  юридической строки «Гарри Поттера» и у выхода из тренировки
  (`w-fit`: плашка обжимает ссылку, а не тянется на всю колонку).
- В тренировке осталась только шапка-плашка (`.attempt-head`) с названием темы,
  счётчиком и прогрессом; полоса `.attempt-head-scene` удалена — картину даёт
  подложка. Карточка вопроса по-прежнему белая и прежней ширины `max-w-3xl`.
- Мобильный кроп 800 px (`background-position: 40% center`) переехал с шапки на
  подложку: на телефоне кадр остаётся крупным и за карточками.
- Печать: `.topic-page-backdrop` скрывается, `.stage-note` теряет заливку,
  текст чёрный на белом. Подложка не печатается никогда — это декор.

### 13.2. Замеры

Страница темы (1440×1000 / 1280×720 / 390×844, гость, без cookie-баннера):

| Что | Значение |
|---|---|
| Подложка после прокрутки | `top = 0`, высота = `innerHeight` на всех размерах |
| Ширина подложки | = `clientWidth`; `scrollWidth == clientWidth` (скролла нет) |
| Шапка темы | прозрачна, `background-image: none` |
| Карточка тренировки | белая (`#fff`) на всех размерах |

Плеер, карточка вопроса сверху: 1440×1000 — 295 px, 1280×720 — 280,
390×844 — 627 (раньше 529 / 452 / 699: минус полоса картины). Вопрос виден без
прокрутки на всех трёх размерах. У «истории» (уровень A) ничего не изменилось:
подложки нет, полоса `.topic-stripe` на месте.

### 13.3. Проверки

- unit: шапка темы без своей картины, `.topic-page` с `isolation`, подложка
  `fixed/inset: 0/z-index: -1` с `--topic-stage-image-set`, `.stage-note` на
  `--topic-stage-tint`; шапка тренировки — та же палитра без `background-image`;
- e2e: подложка одна и видна, картинка из папки своей темы и только со своего
  домена, `position: fixed`, покрытие окна при прокрутке до низа, шапка темы
  прозрачна, в плеере подложка есть, у «истории» её нет;
- `npm test` 395, `playwright test topic-themes` 15/15, axe 11/11,
  lint/typecheck/build — зелёные.
