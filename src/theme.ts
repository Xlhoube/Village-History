// Tema claro/escuro/sistema: preferência persistente, sem tocar no save da aldeia.
// O script inline em index.html aplica o tema antes da primeira pintura (sem flash);
// este módulo mantém a mesma regra quando o utilizador alterna ou o sistema muda.

export type ThemePreference = 'claro' | 'escuro' | 'sistema'
export type ResolvedTheme = 'claro' | 'escuro'

export const THEME_KEY = 'aldeia-viva-tema'
export const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'sistema', label: 'Sistema' },
  { value: 'claro', label: 'Claro' },
  { value: 'escuro', label: 'Escuro' },
]

/** Valores desconhecidos/ausentes caem para «sistema» (comportamento anterior). */
export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  return raw === 'claro' || raw === 'escuro' || raw === 'sistema' ? raw : 'sistema'
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (pref === 'claro') return 'claro'
  if (pref === 'escuro') return 'escuro'
  return systemDark ? 'escuro' : 'claro'
}

export function readThemePreference(storage?: Pick<Storage, 'getItem'> | null): ThemePreference {
  try {
    return parseThemePreference((storage ?? localStorage).getItem(THEME_KEY))
  } catch {
    return 'sistema'
  }
}

export function storeThemePreference(pref: ThemePreference, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    ;(storage ?? localStorage).setItem(THEME_KEY, pref)
  } catch {
    // Sem armazenamento (modo privado): o tema vale só para esta sessão.
  }
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}

/** Aplica o tema resolvido ao <html> (data-theme + color-scheme para controlos nativos). */
export function applyTheme(pref: ThemePreference, systemDark = systemPrefersDark()): ResolvedTheme {
  const resolved = resolveTheme(pref, systemDark)
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved
    document.documentElement.style.colorScheme = resolved === 'escuro' ? 'dark' : 'light'
  }
  return resolved
}
