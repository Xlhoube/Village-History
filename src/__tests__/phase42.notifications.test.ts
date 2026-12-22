import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  classifySpecialEvent, planNotifications, specialEventsFrom,
  DEFAULT_NOTIFICATION_PREFS, MAX_PER_WINDOW, WINDOW_MS,
  type NotificationPrefs, type SpecialEvent,
} from '../notifications'
import type { DiaryEntry } from '../types/simulation'

function entry(partial: Partial<DiaryEntry>): DiaryEntry {
  return {
    id: 'dia_1', tick: 1, year: 2026, month: 1, day: 1, hour: 10,
    category: 'evento', title: '', text: 'texto', residentIds: [], isMilestone: true,
    ...partial,
  }
}
const on: NotificationPrefs = { enabled: true, types: { ...DEFAULT_NOTIFICATION_PREFS.types } }
const ev = (type: SpecialEvent['type'], id: string): SpecialEvent =>
  ({ type, title: `T${id}`, text: 'x', entryId: id })

describe('notificações de eventos especiais', () => {
  it('classifica os cinco tipos a partir do diário', () => {
    expect(classifySpecialEvent(entry({ category: 'casamento', title: 'Casamento de A e B' }))).toBe('casamento')
    expect(classifySpecialEvent(entry({ category: 'nascimento', title: 'Nascimento de Maria' }))).toBe('nascimento')
    expect(classifySpecialEvent(entry({ category: 'nascimento', title: 'Gravidez de Ana' }))).toBeNull()
    expect(classifySpecialEvent(entry({ category: 'morte', title: 'Faleceu Zé' }))).toBe('falecimento')
    expect(classifySpecialEvent(entry({ category: 'evolucao', title: 'Nova moradia construída: Casa do Sol' }))).toBe('nova_casa')
    expect(classifySpecialEvent(entry({ category: 'evolucao', title: 'Novo negócio: abriu Gelataria da Praia!' }))).toBe('nova_empresa')
    expect(classifySpecialEvent(entry({ category: 'evolucao', title: 'Café encerrou portas' }))).toBeNull()
    expect(classifySpecialEvent(entry({ category: 'conversa', title: 'Conversa' }))).toBeNull()
  })

  it('respeita master desligado e tipos desligados', () => {
    const entries = [
      entry({ id: 'a', category: 'casamento', title: 'Casamento' }),
      entry({ id: 'b', category: 'morte', title: 'Faleceu' }),
    ]
    expect(specialEventsFrom(entries, { ...on, enabled: false })).toHaveLength(0)
    const semMorte = { ...on, types: { ...on.types, falecimento: false } }
    expect(specialEventsFrom(entries, semMorte).map((e) => e.type)).toEqual(['casamento'])
  })

  it('lote pequeno: uma notificação por evento, com ícone e tag única', () => {
    const { payloads } = planNotifications([ev('casamento', '1'), ev('nascimento', '2')], 'Valadares', 1000, [])
    expect(payloads).toHaveLength(2)
    expect(payloads[0].title).toContain('💍')
    expect(payloads[0].tag).not.toBe(payloads[1].tag)
  })

  it('rajada (catch-up/16x) agrupa num resumo único', () => {
    const many = Array.from({ length: 9 }, (_, i) => ev(i % 2 ? 'nascimento' : 'casamento', String(i)))
    const { payloads } = planNotifications(many, 'Valadares', 1000, [])
    expect(payloads).toHaveLength(1)
    expect(payloads[0].body).toContain('9 eventos especiais')
  })

  it('limite anti-spam por janela; janela expirada liberta', () => {
    const now = 10 * WINDOW_MS
    const full = Array.from({ length: MAX_PER_WINDOW }, () => now - 1000)
    expect(planNotifications([ev('casamento', '1')], 'V', now, full).payloads).toHaveLength(0)
    const old = Array.from({ length: MAX_PER_WINDOW }, () => now - WINDOW_MS - 1)
    expect(planNotifications([ev('casamento', '1')], 'V', now, old).payloads).toHaveLength(1)
  })

  it('permissão só a partir das Definições; SW trata o clique', () => {
    const config = readFileSync('src/components/ConfigModal.tsx', 'utf8')
    expect(config).toContain('requestNotificationPermission')
    expect(config).toContain('Notificações de eventos especiais')
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).not.toContain('requestNotificationPermission')
    const sw = readFileSync('public/sw.js', 'utf8')
    expect(sw).toContain('notificationclick')
    expect(sw).toContain('/#diario')
  })
})
