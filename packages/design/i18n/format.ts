import {
  createIntl,
  createIntlCache,
  IntlErrorCode,
  type IntlShape,
} from "@formatjs/intl";
import { en, type MessageKey } from "./en.ts";
import { LOCALES } from "./locales/mod.ts";

export type { MessageKey } from "./en.ts";

/** ICU 문장의 `{name}`에 넣는 값. */
export type MessageValues = Readonly<Record<string, string | number | Date>>;

export type Translate = (key: MessageKey, values?: MessageValues) => string;

// locale(언어 부분)마다 catalog. 없는 locale과 없는 key는 en 문장으로 보인다.
const CATALOGS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en,
  ...LOCALES,
};

const cache = createIntlCache();
const translators = new Map<string, Translate>();

function catalogOf(locale: string): Readonly<Record<string, string>> {
  const language = locale.split("-")[0] ?? locale;
  return CATALOGS[locale] ?? CATALOGS[language] ?? {};
}

function make(locale: string): Translate {
  const intl: IntlShape = createIntl(
    {
      locale,
      defaultLocale: "en",
      messages: catalogOf(locale),
      // 번역이 없는 key는 en 문장으로 보이는 것이 정상이다. 그 밖의 오류(ICU 문법·값 모자람)만 알린다.
      onError(error) {
        if (error.code !== IntlErrorCode.MISSING_TRANSLATION) {
          console.error(error);
        }
      },
    },
    cache,
  );
  return (key, values) =>
    String(intl.formatMessage({ id: key, defaultMessage: en[key] }, values));
}

/** locale 하나의 `t`. 같은 locale은 같은 함수다. */
export function translator(locale: string): Translate {
  let found = translators.get(locale);
  if (found === undefined) {
    found = make(locale);
    translators.set(locale, found);
  }
  return found;
}

/** 지원하는 화면 표시 언어. */
export const SUPPORTED_LOCALES = [
  "en",
  "ko",
  "ja",
  "zh-CN",
  "zh-TW",
  "es",
  "fr",
  "de",
  "pt-BR",
] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** 언어 선택 메뉴에 보이는 각 언어의 원어 이름. */
export const LOCALE_LABELS: Readonly<Record<SupportedLocale, string>> = {
  en: "English",
  ko: "한국어",
  ja: "日本語",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  "pt-BR": "Português (Brasil)",
};

const SUPPORTED_SET: ReadonlySet<string> = new Set(SUPPORTED_LOCALES);

/** 지원하는 언어 코드면 돌려주고, 아니면 null이다. */
export function parseLocale(value: unknown): SupportedLocale | null {
  return typeof value === "string" && SUPPORTED_SET.has(value)
    ? (value as SupportedLocale)
    : null;
}

/** lophn 화면의 기본 언어. */
export const LOPHN_LOCALE: SupportedLocale = "en";

let activeLocale: SupportedLocale = LOPHN_LOCALE;
let activeTranslator: Translate = translator(activeLocale);

/** 현재 활성 화면 표시 언어. */
export function getLocale(): SupportedLocale {
  return activeLocale;
}

/** 현재 활성 화면 표시 언어를 바꾼다. 지원하지 않는 값은 기본 언어(`en`)로 돌린다. */
export function setLocale(locale: unknown): SupportedLocale {
  const next = parseLocale(locale) ?? LOPHN_LOCALE;
  if (next !== activeLocale) {
    activeLocale = next;
    activeTranslator = translator(next);
  }
  return next;
}

/** lophn 화면의 `t`. `setLocale()`이 고른 현재 언어의 번역기를 따른다. */
export const t: Translate = (key, values) => activeTranslator(key, values);
