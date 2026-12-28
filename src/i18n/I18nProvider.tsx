import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext } from './context'
import { getLang, LANG_LOCALE, setLang as setGlobalLang, translate, type Lang, type TKey, type TParams } from './core'

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(getLang)

  useEffect(() => {
    document.documentElement.lang = LANG_LOCALE[lang]
  }, [lang])

  const setLang = useCallback((next: Lang) => {
    setGlobalLang(next)
    setLangState(next)
  }, [])

  const t = useCallback((key: TKey, params?: TParams) => translate(lang, key, params), [lang])

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
