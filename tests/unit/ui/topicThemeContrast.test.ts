import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isTopicHeroThemeKey, TOPIC_THEME_HERO_KEYS, TOPIC_THEME_KEYS } from "@/lib/ui/topicThemes";

import {
  contrastRatioHex,
  formatRatio,
  parseHexColor,
  relativeLuminance,
} from "../helpers/colorContrast";
import {
  declarations,
  hexStops,
  isSvgTile,
  rgbaAlphas,
  ruleBodies,
  ruleBody,
  stripCssComments,
  svgTileOpacities,
} from "../helpers/cssTokens";

/**
 * Контраст палитр VIS-01 (ТЗ `docs/tasks/13-visual-themes.md` §10, §13).
 *
 * Проверяются все девять пресетов из `app/globals.css`:
 *   белый на акценте ≥ 4.5:1 (и на цвете наведения — там тоже белый текст);
 *   акцент на бумаге, поверхности и `accent-soft` ≥ 4.5:1;
 *   «чернила» и вторичный текст на КАЖДОМ стопе wash ≥ 7:1 (не по среднему).
 *
 * Это и есть «сборка падает при нарушении»: тест читает реальный CSS, а не
 * таблицу из документа, и падает, если палитру поправят мимо порога.
 */

const CSS = stripCssComments(readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8"));

/** Семь токенов пресета (§3.1 ТЗ). */
const THEME_TOKENS = [
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-soft",
  "--topic-hero-wash",
  "--topic-hero-pattern",
  "--topic-stripe",
  "--topic-band-pattern",
] as const;

/**
 * Токены, которые тема перекрашивать не может: текст, статусы, фокус, линии.
 * Иначе «освоено» и предупреждения потеряют смысл (§3.1, §3.5 ТЗ).
 */
const BASE_TOKENS = [
  "--color-paper",
  "--color-surface",
  "--color-ink",
  "--color-ink-soft",
  "--color-muted",
  "--color-line",
  "--color-line-strong",
  "--color-focus",
  "--color-success",
  "--color-success-soft",
  "--color-danger",
  "--color-danger-soft",
] as const;

/** Порог AAA для основного текста и правило задачи для вторичного на wash. */
const TEXT_ON_TEXTURE_MIN = 7;
/** Порог AA для обычного текста. */
const CONTRAST_MIN = 4.5;
/** Предел непрозрачности декоративного слоя в зоне без текста (§3.3 ТЗ). */
const TEXTURE_ALPHA_MAX = 0.2;
/** Допуск для сравнения дробных прозрачностей из CSS. */
const EPSILON = 1e-9;

const FORBIDDEN_TEXTURE_WORDS = ["logo", "crest", "emblem"];

type Palette = {
  readonly accent: string;
  readonly accentHover: string;
  readonly accentSoft: string;
  readonly wash: string;
  readonly washStops: readonly string[];
  readonly heroPattern: string;
  readonly stripe: string;
  readonly bandPattern: string;
};

function requireBlock(css: string, selector: string): ReadonlyMap<string, string> {
  const body = ruleBody(css, selector);
  if (body === null) throw new Error(`В app/globals.css нет блока ${selector}`);
  return declarations(body);
}

function rootTokens(): ReadonlyMap<string, string> {
  return requireBlock(CSS, "@theme");
}

function themeTokens(key: string): ReadonlyMap<string, string> {
  return requireBlock(CSS, `[data-topic-theme="${key}"]`);
}

function requireToken(tokens: ReadonlyMap<string, string>, name: string, where: string): string {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`В блоке ${where} нет токена ${name}`);
  return value;
}

function palette(key: string): Palette {
  const tokens = themeTokens(key);
  const where = `темы «${key}»`;

  return {
    accent: requireToken(tokens, "--color-accent", where),
    accentHover: requireToken(tokens, "--color-accent-hover", where),
    accentSoft: requireToken(tokens, "--color-accent-soft", where),
    wash: requireToken(tokens, "--topic-hero-wash", where),
    washStops: hexStops(requireToken(tokens, "--topic-hero-wash", where)),
    heroPattern: requireToken(tokens, "--topic-hero-pattern", where),
    stripe: requireToken(tokens, "--topic-stripe", where),
    bandPattern: requireToken(tokens, "--topic-band-pattern", where),
  };
}

/**
 * Итоговая прозрачность слоя паттерна: у градиентов она задана на
 * псевдоэлементе `.topic-hero::before` (0.55), у SVG-тайлов «Животных» и
 * «Гарри Поттера» кромка не притушается (1) — прозрачность зашита в тайл.
 *
 * Считаем только верхнюю кромку (`::before`): именно она рисует
 * `--topic-hero-pattern`. Нижняя у «Музыки» заменена клавиатурой и этот токен
 * не использует.
 */
function heroPatternLayerOpacity(key: string): number {
  const bodies = [
    ...ruleBodies(CSS, ".topic-hero::before"),
    ...ruleBodies(CSS, `[data-topic-theme="${key}"] .topic-hero::before`),
  ];

  const merged = new Map<string, string>();
  for (const body of bodies) {
    for (const [name, value] of declarations(body)) merged.set(name, value);
  }

  const raw = merged.get("opacity");
  if (raw === undefined) return 1;

  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Не разобрать opacity «${raw}» у слоя паттерна темы «${key}»`);
  }

  return parsed;
}

/** Все блоки пресетов одним регулярным выражением: нужен для проверки лишних ключей. */
function declaredThemeBlocks(): string[] {
  const pattern = /(?:^|\n)\s*\[data-topic-theme="([a-z-]+)"\]\s*\{/g;
  return [...CSS.matchAll(pattern)].map((match) => match[1] ?? "");
}

describe("реестр и CSS не расходятся", () => {
  it("в globals.css ровно девять блоков — по одному на ключ реестра", () => {
    expect([...declaredThemeBlocks()].sort()).toEqual([...TOPIC_THEME_KEYS].sort());
  });

  it("каждый блок объявляет семь токенов и не перекрашивает базовые", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const tokens = themeTokens(key);

      for (const name of THEME_TOKENS) {
        expect(tokens.has(name), `тема ${key}: нет токена ${name}`).toBe(true);
      }

      for (const name of BASE_TOKENS) {
        expect(tokens.has(name), `тема ${key}: перекрашивает базовый токен ${name}`).toBe(false);
      }
    }
  });
});

describe("базовые токены", () => {
  it("бумага остаётся #f6f4ef, текст на бумаге и поверхности читается", () => {
    const tokens = rootTokens();
    const paper = requireToken(tokens, "--color-paper", "@theme");
    const surface = requireToken(tokens, "--color-surface", "@theme");
    const ink = requireToken(tokens, "--color-ink", "@theme");
    const inkSoft = requireToken(tokens, "--color-ink-soft", "@theme");
    const muted = requireToken(tokens, "--color-muted", "@theme");

    // Порог «акцент на бумаге» из ТЗ считается именно к этому цвету.
    expect(paper.toLowerCase()).toBe("#f6f4ef");

    const pairs: ReadonlyArray<readonly [string, string, string, number]> = [
      ["основной текст", ink, paper, TEXT_ON_TEXTURE_MIN],
      ["основной текст на поверхности", ink, surface, TEXT_ON_TEXTURE_MIN],
      ["текст ink-soft", inkSoft, paper, TEXT_ON_TEXTURE_MIN],
      ["вторичный текст", muted, paper, CONTRAST_MIN],
      ["вторичный текст на поверхности", muted, surface, CONTRAST_MIN],
    ];

    for (const [label, foreground, background, minimum] of pairs) {
      const ratio = contrastRatioHex(foreground, background);
      expect(
        ratio,
        `${label}: ${foreground} на ${background} = ${formatRatio(ratio)}:1, нужно ≥ ${minimum}`,
      ).toBeGreaterThanOrEqual(minimum);
    }
  });
});

describe("wash: структура градиента", () => {
  it("линейный 135°, три стопа, самый тёмный — первый, последний — белый", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const { wash, washStops } = palette(key);

      expect(wash, `тема ${key}`).toMatch(/^linear-gradient\(135deg,/);
      expect(washStops.length, `тема ${key}: стопы wash`).toBe(3);
      expect(wash, `тема ${key}: промежуточный стоп`).toContain("55%");
      expect(washStops[washStops.length - 1]?.toLowerCase(), `тема ${key}: последний стоп`).toBe(
        "#ffffff",
      );

      const luminances = washStops.map((stop) => relativeLuminance(parseHexColor(stop)));
      const darkest = Math.min(...luminances);
      expect(luminances[0], `тема ${key}: первый стоп должен быть самым тёмным`).toBe(darkest);
    }
  });
});

for (const key of TOPIC_THEME_KEYS) {
  describe(`контраст палитры «${key}»`, () => {
    it("белый текст на акценте и на цвете наведения ≥ 4.5:1", () => {
      const { accent, accentHover } = palette(key);

      const onAccent = contrastRatioHex("#ffffff", accent);
      expect(
        onAccent,
        `${key}: белый на ${accent} = ${formatRatio(onAccent)}:1, нужно ≥ ${CONTRAST_MIN}`,
      ).toBeGreaterThanOrEqual(CONTRAST_MIN);

      const onHover = contrastRatioHex("#ffffff", accentHover);
      expect(
        onHover,
        `${key}: белый на ${accentHover} = ${formatRatio(onHover)}:1, нужно ≥ ${CONTRAST_MIN}`,
      ).toBeGreaterThanOrEqual(CONTRAST_MIN);
    });

    it("акцент на бумаге, поверхности и accent-soft ≥ 4.5:1", () => {
      const { accent, accentSoft } = palette(key);
      const paper = requireToken(rootTokens(), "--color-paper", "@theme");
      const surface = requireToken(rootTokens(), "--color-surface", "@theme");

      const pairs: ReadonlyArray<readonly [string, string]> = [
        ["бумага", paper],
        ["поверхность карточки", surface],
        ["accent-soft", accentSoft],
      ];

      for (const [label, background] of pairs) {
        const ratio = contrastRatioHex(accent, background);
        expect(
          ratio,
          `${key}: ${accent} на ${background} (${label}) = ${formatRatio(ratio)}:1, нужно ≥ ${CONTRAST_MIN}`,
        ).toBeGreaterThanOrEqual(CONTRAST_MIN);
      }
    });

    it("основной и вторичный текст на каждом стопе wash ≥ 7:1", () => {
      const { washStops } = palette(key);
      const tokens = rootTokens();
      const ink = requireToken(tokens, "--color-ink", "@theme");
      const muted = requireToken(tokens, "--color-muted", "@theme");

      expect(washStops.length, `тема ${key}: стопы wash`).toBeGreaterThan(0);

      for (const stop of washStops) {
        const inkRatio = contrastRatioHex(ink, stop);
        expect(
          inkRatio,
          `${key}: «чернила» ${ink} на стопе ${stop} = ${formatRatio(inkRatio)}:1, нужно ≥ ${TEXT_ON_TEXTURE_MIN}`,
        ).toBeGreaterThanOrEqual(TEXT_ON_TEXTURE_MIN);

        const mutedRatio = contrastRatioHex(muted, stop);
        expect(
          mutedRatio,
          `${key}: вторичный текст ${muted} на стопе ${stop} = ${formatRatio(mutedRatio)}:1, нужно ≥ ${TEXT_ON_TEXTURE_MIN}`,
        ).toBeGreaterThanOrEqual(TEXT_ON_TEXTURE_MIN);
      }
    });
  });
}

describe("декоративный слой", () => {
  it("уровень A без паттерна, уровень B с паттерном", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const { heroPattern } = palette(key);

      if (isTopicHeroThemeKey(key)) {
        expect(heroPattern, `тема ${key}: паттерн уровня B обязателен`).not.toBe("none");
        expect(heroPattern, `тема ${key}: ожидался градиент или SVG-тайл`).toMatch(
          /^(repeating-linear-gradient|url\()/,
        );
      } else {
        expect(heroPattern, `тема ${key}: у уровня A паттерна быть не должно`).toBe("none");
      }
    }
  });

  it("уровень B — ровно пять тем из реестра", () => {
    const heroKeys = TOPIC_THEME_KEYS.filter((key) => isTopicHeroThemeKey(key));
    expect(heroKeys).toEqual([...TOPIC_THEME_HERO_KEYS]);
  });

  it("SVG-тайлы не превышают заявленную непрозрачность: животные 6 %, магия 20 %", () => {
    const limits = [
      { key: "animals", limit: 0.06 },
      { key: "magic", limit: 0.2 },
    ] as const;

    for (const { key, limit } of limits) {
      const { heroPattern } = palette(key);

      expect(isSvgTile(heroPattern), `тема ${key}: ожидался SVG-тайл`).toBe(true);

      const opacities = svgTileOpacities(heroPattern);
      expect(opacities.length, `тема ${key}: в тайле нет opacity`).toBeGreaterThan(0);

      const tileOpacity = Math.max(...opacities);
      const layerOpacity = heroPatternLayerOpacity(key);
      const effective = tileOpacity * layerOpacity;

      expect(
        tileOpacity,
        `${key}: непрозрачность тайла ${tileOpacity} выше заявленной ${limit}`,
      ).toBeLessThanOrEqual(limit + EPSILON);

      expect(
        effective,
        `${key}: слой паттерна даёт ${effective.toFixed(3)} при пределе ${limit}`,
      ).toBeLessThanOrEqual(limit + EPSILON);
    }
  });

  it("градиентные паттерны не превышают 20 % в зоне без текста", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const { heroPattern } = palette(key);

      if (heroPattern === "none" || isSvgTile(heroPattern)) continue;

      const alphas = rgbaAlphas(heroPattern);
      expect(alphas.length, `тема ${key}: в градиенте нет rgba()`).toBeGreaterThan(0);

      const layerOpacity = heroPatternLayerOpacity(key);
      const effective = Math.max(...alphas) * layerOpacity;

      expect(
        effective,
        `${key}: эффективная непрозрачность слоя ${effective.toFixed(3)} при пределе ${TEXTURE_ALPHA_MAX}`,
      ).toBeLessThanOrEqual(TEXTURE_ALPHA_MAX + EPSILON);
    }
  });

  it("декор не тянет внешние файлы: только градиенты и data-URI", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const { heroPattern, bandPattern, stripe } = palette(key);

      for (const [name, value] of [
        ["--topic-hero-pattern", heroPattern],
        ["--topic-band-pattern", bandPattern],
        ["--topic-stripe", stripe],
      ] as const) {
        const withoutDataUris = value.replace(/url\(\s*["']?data:[^)]*\)/gi, "");
        expect(withoutDataUris, `тема ${key}: ${name} без url(…) на внешний файл`).not.toMatch(
          /url\(/i,
        );
        expect(value, `тема ${key}: ${name} без запрещённых слов`).not.toMatch(
          new RegExp(FORBIDDEN_TEXTURE_WORDS.join("|"), "i"),
        );
      }
    }
  });
});

describe("сцены VIS-02: кино, литература, магия", () => {
  const STAGE_KEYS = ["cinema", "literature", "magic"] as const;
  const STAGE_TOKENS = [
    "--topic-stage-image",
    "--topic-stage-image-set",
    "--topic-stage-image-mobile-set",
    "--topic-stage-overlay",
    "--topic-stage-tint",
    "--topic-stage-ink",
    "--topic-stage-ink-soft",
    "--topic-stage-muted",
    "--topic-stage-accent",
  ] as const;

  it("сцена объявлена ровно у трёх тем, остальные живут на wash", () => {
    for (const key of TOPIC_THEME_KEYS) {
      const tokens = themeTokens(key);
      const hasStage = tokens.has("--topic-stage-image");
      const shouldHave = (STAGE_KEYS as readonly string[]).includes(key);

      expect(hasStage, `тема ${key}: сцена ${shouldHave ? "обязательна" : "не нужна"}`).toBe(
        shouldHave,
      );

      if (shouldHave) {
        for (const name of STAGE_TOKENS) {
          expect(tokens.has(name), `тема ${key}: нет токена ${name}`).toBe(true);
        }
      }
    }
  });

  it("файлы сцены только локальные, из папки своего ключа, с AVIF/WebP", () => {
    for (const key of STAGE_KEYS) {
      const tokens = themeTokens(key);
      const image = requireToken(tokens, "--topic-stage-image", `темы «${key}»`);
      const imageSet = requireToken(tokens, "--topic-stage-image-set", `темы «${key}»`);
      const mobileSet = requireToken(tokens, "--topic-stage-image-mobile-set", `темы «${key}»`);

      expect(image, `тема ${key}: фолбэк — JPEG из public/themes`).toBe(
        `url("/themes/${key}/stage.jpg")`,
      );

      expect(imageSet, `тема ${key}: 1600 px — из своей папки`).toContain(
        `url("/themes/${key}/stage-1600.avif") type("image/avif")`,
      );
      expect(imageSet, `тема ${key}: 1600 px — WebP рядом с AVIF`).toContain(
        `url("/themes/${key}/stage-1600.webp") type("image/webp")`,
      );
      expect(mobileSet, `тема ${key}: мобильный кроп 800 px, AVIF`).toContain(
        `url("/themes/${key}/stage-800.avif") type("image/avif")`,
      );
      expect(mobileSet, `тема ${key}: мобильный кроп 800 px, WebP`).toContain(
        `url("/themes/${key}/stage-800.webp") type("image/webp")`,
      );

      // Никаких внешних CDN: CSP не расширяем, ассеты — только из public/.
      for (const value of [image, imageSet, mobileSet]) {
        expect(value, `тема ${key}: внешний URL в сцене`).not.toMatch(/https?:\/\//i);
      }
    }
  });

  it("оверлей — три стопа, плотнее слева: заголовок стоит на тёмном/светлом поле", () => {
    for (const key of STAGE_KEYS) {
      const overlay = requireToken(themeTokens(key), "--topic-stage-overlay", `темы «${key}»`);
      const alphas = rgbaAlphas(overlay);

      expect(overlay, `тема ${key}: ожидался linear-gradient`).toMatch(/^linear-gradient\(/);
      expect(alphas.length, `тема ${key}: у оверлея должно быть три стопа`).toBe(3);

      const [left = 0, middle = 0, right = 1] = alphas;

      expect(left, `тема ${key}: слева оверлей самый плотный`).toBeGreaterThanOrEqual(0.85);
      expect(
        left >= middle && middle >= right,
        `тема ${key}: плотность оверлея должна убывать слева направо (${alphas.join(", ")})`,
      ).toBe(true);
      // Правый край обязан остаться сценой, а не плоской заливкой.
      expect(right, `тема ${key}: справа сцена должна просвечивать`).toBeLessThanOrEqual(0.15);
    }
  });

  it("текст в шапке ≥ 7:1 на плотном участке сцены и ≥ 4.5:1 у акцента", () => {
    for (const key of STAGE_KEYS) {
      const tokens = themeTokens(key);
      const tint = requireToken(tokens, "--topic-stage-tint", `темы «${key}»`);

      const pairs = [
        ["основной текст", requireToken(tokens, "--topic-stage-ink", `темы «${key}»`)],
        ["текст soft", requireToken(tokens, "--topic-stage-ink-soft", `темы «${key}»`)],
        ["вторичный текст", requireToken(tokens, "--topic-stage-muted", `темы «${key}»`)],
      ] as const;

      for (const [label, foreground] of pairs) {
        const ratio = contrastRatioHex(foreground, tint);
        expect(
          ratio,
          `${key}: ${label} ${foreground} на ${tint} = ${formatRatio(ratio)}:1, нужно ≥ ${TEXT_ON_TEXTURE_MIN}`,
        ).toBeGreaterThanOrEqual(TEXT_ON_TEXTURE_MIN);
      }

      const accent = requireToken(tokens, "--topic-stage-accent", `темы «${key}»`);
      const accentRatio = contrastRatioHex(accent, tint);
      expect(
        accentRatio,
        `${key}: акцент ${accent} на ${tint} = ${formatRatio(accentRatio)}:1, нужно ≥ ${CONTRAST_MIN}`,
      ).toBeGreaterThanOrEqual(CONTRAST_MIN);
    }
  });

  it("шапка темы подменяет токены текста и включает сцену, знак скрыт", () => {
    /**
     * У селектора несколько правил: основное, мобильное (`@media max-width`)
     * и печатное. Берём то, где объявлен нужный признак: токены сцены —
     * у основного, `display` — у правила скрытия знака.
     */
    const findRule = (selector: string, marker: string): ReadonlyMap<string, string> => {
      for (const body of ruleBodies(CSS, selector)) {
        const decls = declarations(body);
        if (decls.has(marker)) return decls;
      }
      throw new Error(`В app/globals.css нет правила ${selector} с ${marker}`);
    };

    for (const key of STAGE_KEYS) {
      const hero = findRule(`[data-topic-theme="${key}"] .topic-hero`, "--color-ink");
      const art = findRule(`[data-topic-theme="${key}"] .topic-hero-art`, "display");

      expect(hero.get("--color-ink"), `тема ${key}: светлый/тёмный основной текст`).toBe(
        "var(--topic-stage-ink)",
      );
      expect(hero.get("--color-ink-soft"), `тема ${key}: текст soft`).toBe(
        "var(--topic-stage-ink-soft)",
      );
      expect(hero.get("--color-muted"), `тема ${key}: вторичный текст`).toBe(
        "var(--topic-stage-muted)",
      );
      expect(hero.get("--color-accent"), `тема ${key}: акцент поверх сцены`).toBe(
        "var(--topic-stage-accent)",
      );

      expect(hero.get("min-height"), `тема ${key}: у сцены задана высота`).toMatch(/^clamp\(/);
      expect(hero.get("width"), `тема ${key}: сцена во всю ширину окна`).toBe("100vw");
      expect(hero.get("margin-inline"), `тема ${key}: сцена выходит из контейнера`).toBe(
        "calc(50% - 50vw)",
      );
      expect(
        hero.get("--topic-hero-pad-x"),
        `тема ${key}: поле сцены по сетке контейнера`,
      ).toContain("(100vw - 64rem)");
      expect(hero.get("padding-inline"), `тема ${key}: текст на сетке контейнера`).toBe(
        "var(--topic-hero-pad-x)",
      );

      // Картину рисует подложка страницы, а шапка остаётся прозрачной:
      // сцена не обрывается на кромке первого экрана.
      expect(hero.get("background-image"), `тема ${key}: шапка без своей картины`).toBe("none");

      expect(art.get("display"), `тема ${key}: SVG-знак должен уступить сцене`).toBe("none");
    }
  });

  it("полноэкранная сцена не даёт горизонтального скролла и убирает полосу", () => {
    // У `html` несколько правил (основное, настройка «уменьшить движение»,
    // печать): берём то, где объявлен `overflow-x`.
    const htmlClip = ruleBodies(CSS, "html")
      .map((body) => declarations(body))
      .find((decls) => decls.has("overflow-x"));
    expect(htmlClip, "в app/globals.css нет правила html с overflow-x").toBeDefined();
    expect(
      htmlClip?.get("overflow-x"),
      "html: 100vw без скроллбара — только overflow-x: clip",
    ).toBe("clip");

    for (const key of STAGE_KEYS) {
      const stripe = ruleBody(CSS, `[data-topic-theme="${key}"] .topic-hero + .topic-stripe`);
      expect(stripe, `тема ${key}: полосы под сценой быть не должно`).not.toBeNull();
      expect(declarations(stripe ?? "").get("display")).toBe("none");
    }
  });

  it("хлебные крошки живут внутри сцены и держат её сетку", () => {
    for (const key of STAGE_KEYS) {
      const crumbs = ruleBodies(CSS, `[data-topic-theme="${key}"] .topic-hero-crumbs`)
        .map((body) => declarations(body))
        .find((decls) => decls.has("position"));
      expect(crumbs, `тема ${key}: нет правила крошек в сцене`).toBeDefined();

      // Крошки не отнимают высоту у заголовка: сцена начинается с картины.
      expect(crumbs?.get("position"), `тема ${key}: крошки поверх сцены`).toBe("absolute");
      expect(crumbs?.get("inset-block-start"), `тема ${key}: крошки у верхней кромки`).toBe("0");
      expect(crumbs?.get("padding-inline"), `тема ${key}: крошки на сетке контейнера`).toBe(
        "var(--topic-hero-pad-x)",
      );
    }
  });

  it("подложка страницы: картина за всей страницей, а не только в шапке", () => {
    const findRule = (selector: string, marker: string): ReadonlyMap<string, string> => {
      for (const body of ruleBodies(CSS, selector)) {
        const decls = declarations(body);
        if (decls.has(marker)) return decls;
      }
      throw new Error(`В app/globals.css нет правила ${selector} с ${marker}`);
    };

    for (const key of STAGE_KEYS) {
      const page = findRule(`[data-topic-theme="${key}"] .topic-page`, "isolation");
      expect(page.get("position"), `тема ${key}: контекст для подложки`).toBe("relative");
      expect(page.get("isolation"), `тема ${key}: слой за контентом`).toBe("isolate");

      const backdrop = findRule(`[data-topic-theme="${key}"] .topic-page-backdrop`, "position");
      // Слой занимает окно целиком и не уезжает при прокрутке.
      expect(backdrop.get("position"), `тема ${key}: подложка к окну`).toBe("fixed");
      expect(backdrop.get("inset"), `тема ${key}: подложка во весь экран`).toBe("0");
      expect(backdrop.get("z-index"), `тема ${key}: подложка за контентом`).toBe("-1");
      expect(backdrop.get("background-color"), `тема ${key}: тон сцены`).toBe(
        "var(--topic-stage-tint)",
      );
      expect(backdrop.get("background-image"), `тема ${key}: картина подключена`).toContain(
        "var(--topic-stage-image-set)",
      );

      // Плашка для текста вне белых карточек: тот же тон, что проверен на контраст.
      const note = findRule(`[data-topic-theme="${key}"] .stage-note`, "background-color");
      expect(note.get("background-color"), `тема ${key}: плашка на тоне сцены`).toBe(
        "var(--topic-stage-tint)",
      );
      expect(note.get("color"), `тема ${key}: текст плашки`).toBe("var(--topic-stage-ink)");
      expect(note.get("--color-muted"), `тема ${key}: вторичный текст плашки`).toBe(
        "var(--topic-stage-muted)",
      );
    }
  });

  it("шапка тренировки: текст — на сплошной плашке tint", () => {
    const findRule = (selector: string, marker: string): ReadonlyMap<string, string> => {
      for (const body of ruleBodies(CSS, selector)) {
        const decls = declarations(body);
        if (decls.has(marker)) return decls;
      }
      throw new Error(`В app/globals.css нет правила ${selector} с ${marker}`);
    };

    for (const key of STAGE_KEYS) {
      const head = findRule(`[data-topic-theme="${key}"] .attempt-head`, "--color-ink");
      const body = findRule(`[data-topic-theme="${key}"] .attempt-head-body`, "padding");

      // Та же палитра, что у шапки темы: тренировка не выпадает из атмосферы.
      expect(head.get("--color-ink"), `тема ${key}: основной текст`).toBe("var(--topic-stage-ink)");
      expect(head.get("--color-muted"), `тема ${key}: вторичный текст`).toBe(
        "var(--topic-stage-muted)",
      );
      expect(head.get("--color-accent"), `тема ${key}: акцент и знак`).toBe(
        "var(--topic-stage-accent)",
      );
      expect(head.get("color"), `тема ${key}: цвет текста шапки`).toBe("var(--topic-stage-ink)");

      // Текст стоит на сплошном tint: контраст посчитан именно для него.
      expect(head.get("background-color"), `тема ${key}: плашка на цвете сцены`).toBe(
        "var(--topic-stage-tint)",
      );
      expect(
        head.get("background-image"),
        `тема ${key}: картина не должна лежать под текстом — иначе контраст не гарантирован`,
      ).toBeUndefined();

      expect(head.get("width"), `тема ${key}: плашка во всю ширину окна`).toBe("100vw");
      expect(head.get("margin-inline")).toBe("calc(50% - 50vw)");
      expect(head.get("margin-block-start"), `тема ${key}: без полосы бумаги над сценой`).toBe(
        "-2.5rem",
      );

      // Текст выровнен с колонкой вопроса (max-w-3xl = 48 rem).
      expect(body.get("padding"), `тема ${key}: текст на сетке вопроса`).toContain(
        "(100vw - 48rem)",
      );
    }
  });
});

describe("самопроверка порогов", () => {
  it("светлый акцент на белом не проходит AA — значит проверка способна упасть", () => {
    // #ffe08a на белом — 1.38:1: если бы формула считала неправильно,
    // этот тест «позеленил» бы плохую палитру.
    expect(contrastRatioHex("#ffe08a", "#ffffff")).toBeLessThan(CONTRAST_MIN);
    // Контрольная точка: чёрный на белом — ровно 21:1.
    expect(contrastRatioHex("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  it("подмена акцента в CSS ловится тем же путём: разбор → контраст", () => {
    const mutated = CSS.replace(
      /(\[data-topic-theme="cinema"\]\s*\{[^}]*--color-accent:\s*)#[0-9a-f]{6}/i,
      "$1#c9a17a",
    );
    expect(mutated, "мутация должна попасть в блок cinema").not.toBe(CSS);

    const mutatedAccent = requireToken(
      requireBlock(mutated, '[data-topic-theme="cinema"]'),
      "--color-accent",
      "мутированной темы cinema",
    );

    expect(mutatedAccent).toBe("#c9a17a");
    expect(
      contrastRatioHex("#ffffff", mutatedAccent),
      "светлый акцент обязан проваливать порог 4.5:1",
    ).toBeLessThan(CONTRAST_MIN);
  });
});
