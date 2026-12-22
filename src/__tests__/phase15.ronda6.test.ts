import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import diaryPanel from '../components/DiaryPanel.tsx?raw'
import statsPanel from '../components/StatsPanel.tsx?raw'
import topBar from '../components/TopBar.tsx?raw'
import css from '../index.css?inline'
import { groupDiaryEntries, visitorGroupSummary, visitorMovement } from '../engine/diaryGroups'
import { summarizeSeries } from '../components/statsSummary'
import {
  THEME_KEY,
  parseThemePreference,
  readThemePreference,
  resolveTheme,
  storeThemePreference,
} from '../theme'
import type { DiaryEntry } from '../types/simulation'

const entry = (partial: Partial<DiaryEntry>): DiaryEntry => ({
  id: 'dia_x',
  tick: 0,
  year: 2026,
  month: 8,
  day: 10,
  hour: 9,
  category: 'visitante',
  title: 'Ana Costa chegou de comboio',
  text: 'x',
  residentIds: [],
  isMilestone: false,
  ...partial,
})

describe('Ronda 6 — tema claro/escuro/sistema', () => {
  it('preferência inválida/ausente cai para sistema; resolução respeita a escolha', () => {
    expect(parseThemePreference(null)).toBe('sistema')
    expect(parseThemePreference('roxo')).toBe('sistema')
    expect(parseThemePreference('escuro')).toBe('escuro')
    expect(resolveTheme('sistema', true)).toBe('escuro')
    expect(resolveTheme('sistema', false)).toBe('claro')
    expect(resolveTheme('claro', true)).toBe('claro')
    expect(resolveTheme('escuro', false)).toBe('escuro')
  })

  it('persiste em localStorage e lê de volta; armazenamento partido não rebenta', () => {
    const store = new Map<string, string>()
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    }
    storeThemePreference('escuro', fake)
    expect(store.get(THEME_KEY)).toBe('escuro')
    expect(readThemePreference(fake)).toBe('escuro')
    const broken = {
      getItem: () => {
        throw new Error('sem acesso')
      },
      setItem: () => {
        throw new Error('sem acesso')
      },
    }
    expect(readThemePreference(broken)).toBe('sistema')
    expect(() => storeThemePreference('claro', broken)).not.toThrow()
  })

  it('script anti-flash no index.html usa a mesma chave/regra e o controlo é acessível', () => {
    expect(indexHtml).toContain(`localStorage.getItem('${THEME_KEY}')`)
    expect(indexHtml).toContain('prefers-color-scheme: dark')
    expect(indexHtml).toContain('document.documentElement.dataset.theme')
    expect(topBar).toContain('aria-label="Tema da página"')
    expect(topBar).toContain('aria-pressed={theme === opt.value}')
  })

  it('blocos escuros manual e do sistema têm exatamente as mesmas variáveis', () => {
    const varsOf = (selector: string) => {
      const start = css.indexOf(selector)
      expect(start).toBeGreaterThan(-1)
      const block = css.slice(start, css.indexOf('}', start))
      return [...block.matchAll(/(--[\w-]+:[^;]+;)/g)].map((m) => m[1]).sort()
    }
    const manual = varsOf(':root[data-theme="escuro"]{')
    const sistema = varsOf(':root:not([data-theme]){')
    expect(manual.length).toBeGreaterThan(15)
    expect(sistema).toEqual(manual)
    // Escolha manual clara ganha ao sistema escuro: media só sem data-theme
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).not.toMatch(/@media \(prefers-color-scheme: dark\)\{\s*:root\{/)
  })
})

describe('Ronda 6 — Diário agrupa visitantes do mesmo dia', () => {
  it('só chegadas/partidas rotineiras contam; marcos e temporal ficam de fora', () => {
    expect(visitorMovement(entry({}))).toBe('chegada')
    expect(visitorMovement(entry({ title: 'Rui Silva partiu de barco' }))).toBe('partida')
    expect(visitorMovement(entry({ title: '🎪 O circo chegou à praça!', isMilestone: true }))).toBeNull()
    expect(visitorMovement(entry({ title: 'Ana Costa ficou para sempre', isMilestone: true }))).toBeNull()
    expect(visitorMovement(entry({ title: 'Comboio atrasado pelo temporal' }))).toBeNull()
    expect(visitorMovement(entry({ category: 'evento', title: 'Ana Costa chegou de comboio' }))).toBeNull()
  })

  it('agrupa 2+ movimentos do dia na posição do mais recente, sem perder entradas', () => {
    const entries = [
      entry({ id: 'a', hour: 17, title: 'Rui Silva partiu de barco' }),
      entry({ id: 'b', category: 'conversa', title: 'Conversa na praça' }),
      entry({ id: 'c', hour: 9, title: 'Ana Costa chegou de comboio' }),
      entry({ id: 'd', day: 9, title: 'João Santos chegou de barco' }),
    ]
    const items = groupDiaryEntries(entries)
    expect(items).toHaveLength(3)
    expect(items[0].kind).toBe('visitantes')
    if (items[0].kind === 'visitantes') {
      expect(items[0].entries.map((e) => e.id)).toEqual(['a', 'c'])
      expect(visitorGroupSummary(items[0])).toBe('1 chegada e 1 partida')
    }
    expect(items[1]).toMatchObject({ kind: 'entrada', entry: { id: 'b' } })
    // Movimento sozinho noutro dia fica entrada normal
    expect(items[2]).toMatchObject({ kind: 'entrada', entry: { id: 'd' } })
    // Nada se perde: todas as entradas originais aparecem exatamente uma vez
    const seen = items.flatMap((i) => (i.kind === 'entrada' ? [i.entry.id] : i.entries.map((e) => e.id)))
    expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('painel mostra grupo expansível acessível com os detalhes originais', () => {
    expect(diaryPanel).toContain('groupDiaryEntries(filtered)')
    expect(diaryPanel).toContain('aria-expanded={open}')
    expect(diaryPanel).toContain('Ver detalhes')
  })
})

describe('Ronda 6 — legendas acessíveis dos gráficos', () => {
  const data = [
    { label: '01/01', population: 14 },
    { label: '15/06', population: 9 },
    { label: '31/12', population: 23 },
  ]
  it('resume início, fim, mínimo, máximo e tendência em pt-PT', () => {
    expect(summarizeSeries(data, 'population', 'Residentes')).toBe(
      'Residentes: de 14 (01/01) para 23 (31/12); mínimo 9, máximo 23; a subir.',
    )
    expect(summarizeSeries([...data].reverse(), 'population', 'Residentes')).toContain('a descer')
    expect(summarizeSeries([], 'population', 'Residentes')).toContain('ainda sem dados')
    expect(summarizeSeries([data[0]], 'population', 'Residentes')).toBe('Residentes: 14 (01/01).')
  })

  it('cada gráfico tem role img com o resumo e o resumo visível por baixo', () => {
    expect(statsPanel.match(/role="img"/g)).toHaveLength(4)
    expect(statsPanel.match(/className="chart-summary"/g)).toHaveLength(4)
    expect(statsPanel).toContain('<Legend />')
  })
})
