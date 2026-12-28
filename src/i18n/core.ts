// Lightweight i18n core (no dependencies). Usable outside React via translate()/getLang().
import { pt, type Dictionary } from './pt'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'

export type Lang = 'pt' | 'en' | 'es' | 'fr'

export const LANG_KEY = 'aldeia-viva-lang'
export const DEFAULT_LANG: Lang = 'pt'

export const LANGS: { value: Lang; flag: string; label: string }[] = [
  { value: 'pt', flag: '🇵🇹', label: 'Português' },
  { value: 'en', flag: '🇬🇧', label: 'English' },
  { value: 'es', flag: '🇪🇸', label: 'Español' },
  { value: 'fr', flag: '🇫🇷', label: 'Français' },
]

export const DICTIONARIES: Record<Lang, Dictionary> = { pt, en, es, fr }

/** BCP-47 tags used for <html lang> and Intl formatting. */
export const LANG_LOCALE: Record<Lang, string> = { pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' }

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never
type Leaves<T, D extends number = 5> = [D] extends [never]
  ? never
  : T extends string
    ? ''
    : { [K in keyof T & string]: T[K] extends string ? K : Join<K, Leaves<T[K], Prev[D]>> }[keyof T & string]
type Prev = [never, 0, 1, 2, 3, 4, 5]

export type TKey = Leaves<Dictionary>
export type TParams = Record<string, string | number>
export type TFunction = (key: TKey, params?: TParams) => string

export function parseLang(raw: string | null | undefined): Lang | null {
  if (!raw) return null
  const p = raw.toLowerCase().slice(0, 2)
  return p === 'pt' || p === 'en' || p === 'es' || p === 'fr' ? p : null
}

export function detectInitialLang(): Lang {
  try {
    const stored = parseLang(localStorage.getItem(LANG_KEY))
    if (stored) return stored
  } catch {
    // No storage available.
  }
  if (typeof navigator !== 'undefined') return parseLang(navigator.language) ?? DEFAULT_LANG
  return DEFAULT_LANG
}

let currentLang: Lang = typeof window !== 'undefined' ? detectInitialLang() : DEFAULT_LANG

export function getLang(): Lang {
  return currentLang
}

/** Alias for non-React callers (e.g. aiBrain.ts). */
export function getCurrentLang(): Lang {
  return currentLang
}

export function setLang(lang: Lang): void {
  currentLang = lang
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {
    // Session-only when storage is unavailable.
  }
  if (typeof document !== 'undefined') document.documentElement.lang = LANG_LOCALE[lang]
}

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : undefined
}

export function interpolate(text: string, params?: TParams): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m))
}

/** Translate a key for a given language, falling back to pt and then to the key itself. */
export function translate(lang: Lang, key: TKey | string, params?: TParams): string {
  const text = lookup(DICTIONARIES[lang], key) ?? lookup(pt, key) ?? key
  return interpolate(text, params)
}

/** Non-React helper bound to the current global language. */
export function tr(key: TKey, params?: TParams): string {
  return translate(currentLang, key, params)
}
