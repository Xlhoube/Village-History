import { createContext, useContext } from 'react'
import { getLang, setLang, translate, type Lang, type TFunction } from './core'

export interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: TFunction
}

// Default value lets components render outside the provider (e.g. in tests).
export const I18nContext = createContext<I18nValue>({
  lang: getLang(),
  setLang,
  t: (key, params) => translate(getLang(), key, params),
})

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}

export function useT(): TFunction {
  return useContext(I18nContext).t
}
