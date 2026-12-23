import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import { generateContextualDialogue } from '../agents/dialogue'
import {
  DIALOGUE_LIBRARY,
  dialogueLibraryStats,
  pickDialogueFromCategory,
  pickVisitorDialogue,
  pickWeatherLine,
} from '../agents/dialogueLibrary'

const ALLOWED_PLACEHOLDERS = new Set([
  'a', 'b', 'aldeia', 'local', 'profissao', 'profissaoB', 'gosto', 'gostoB',
  'medo', 'objetivo', 'valor', 'noticia', 'temperatura', 'vento', 'estacao',
  'servico', 'origem', 'visitante', 'motivo', 'gentilico', 'festa', 'evento',
  'memoria', 'anos',
])

describe('Biblioteca extensa de diálogos sem API', () => {
  it('tem repertório grande, ids únicos e só marcadores conhecidos', () => {
    const stats = dialogueLibraryStats()
    console.log(
      `[biblioteca-dialogos] categorias=${stats.categories} cenas=${stats.scenes} ` +
        `frases=${stats.fragments} combinacoes=${stats.combinations}`,
    )
    expect(stats.categories).toBeGreaterThanOrEqual(100)
    expect(stats.scenes).toBeGreaterThanOrEqual(150)
    expect(stats.fragments).toBeGreaterThanOrEqual(2000)
    expect(stats.combinations).toBeGreaterThanOrEqual(8000)

    const ids = new Set<string>()
    const exact = new Map<string, number>()
    for (const [category, scenes] of Object.entries(DIALOGUE_LIBRARY)) {
      expect(scenes.length, category).toBeGreaterThan(0)
      for (const scene of scenes) {
        expect(ids.has(scene.id), scene.id).toBe(false)
        ids.add(scene.id)
        expect(scene.topic.trim().length).toBeGreaterThan(2)
        expect(scene.openers.length).toBeGreaterThanOrEqual(4)
        expect(scene.replies.length).toBeGreaterThanOrEqual(4)
        for (const fragment of [...scene.openers, ...scene.replies]) {
          expect(fragment.trim().length).toBeGreaterThan(8)
          for (const match of fragment.matchAll(/\{(\w+)\}/g)) {
            expect(ALLOWED_PLACEHOLDERS.has(match[1]), `${scene.id}: ${match[1]}`).toBe(true)
          }
          const key = fragment.toLowerCase().replace(/\s+/g, ' ')
          exact.set(key, (exact.get(key) ?? 0) + 1)
          // pt-PT: nada de vocabulário típico pt-BR.
          expect(fragment).not.toMatch(/\b(você|ônibus|celular|tela|banheiro|legal demais)\b/i)
        }
      }
    }
    const duplicated = [...exact.values()].filter((n) => n > 1).length
    expect(duplicated / exact.size).toBeLessThan(0.02)
  })

  it('cobre contexto, personalidade, relação, necessidades e visitantes', () => {
    for (const category of [
      'quotidiano', 'tempo_chuva', 'hora_manha', 'local_cafe', 'local_praca',
      'bioma_montanha', 'estacao_inverno', 'trabalho', 'profissao_saude',
      'temperamento_reservado', 'temperamento_sociavel', 'relacao_amizade',
      'relacao_casal', 'idade_idoso', 'necessidade_dinheiro', 'estado_triste',
      'governo', 'economia', 'noticias', 'gostos', 'objetivos',
      'visitante_turista', 'visitante_circo', 'especial_romance',
      'especial_reconciliacao', 'especial_servico_fechado',
    ]) {
      expect(DIALOGUE_LIBRARY[category]?.length, category).toBeGreaterThan(0)
    }
  })

  it('o mesmo par conversa muitas vezes sem repetir falas nem temas', () => {
    const state = createInitialWorld({}, 128, new Date(2026, 5, 24, 10, 0))
    state.clock.activeHoliday = null
    state.activeEvents = []
    state.rumors = []
    for (const svc of state.services) {
      svc.isOpen = true
      svc.closedReason = null
    }
    const a = state.residents.find((r) => r.age >= 25 && r.age <= 45)!
    const b = state.residents.find((r) => r.id !== a.id && r.age >= 25 && r.age <= 50)!
    // Sem ramos especiais: só biblioteca contextual.
    a.isMarried = true
    b.isMarried = true
    a.memories = []
    b.memories = []
    a.locationId = 'praca'
    b.locationId = 'praca'

    const firstLines = new Set<string>()
    const allLines = new Set<string>()
    const topics = new Set<string>()
    for (let i = 0; i < 140; i++) {
      state.clock.hour = 8 + (i % 12)
      state.clock.totalTicks += 1
      const dlg = generateContextualDialogue(state, a, b, 'praca')
      expect(dlg.lines).toHaveLength(2)
      for (const line of dlg.lines) {
        expect(line.text).not.toMatch(/\{[a-zA-Z]+\}/)
        expect(line.text.trim().length).toBeGreaterThan(8)
        allLines.add(line.text)
      }
      firstLines.add(dlg.lines[0].text)
      topics.add(dlg.topic)
    }
    expect(firstLines.size).toBeGreaterThanOrEqual(125)
    expect(allLines.size).toBeGreaterThanOrEqual(240)
    expect(topics.size).toBeGreaterThanOrEqual(25)
    expect(state.dialogueMemory!.recentFragments.length).toBeLessThanOrEqual(360)
    expect(state.dialogueMemory!.recentTopics.length).toBeLessThanOrEqual(48)
  })

  it('anti-repetição sobrevive a save antigo e migração', () => {
    const state = createInitialWorld({}, 129, new Date(2026, 5, 24, 10, 0))
    const a = state.residents[0]
    const b = state.residents[1]
    const first = pickDialogueFromCategory(state, 'quotidiano', a, b, 'praca')
    expect(state.dialogueMemory!.recentFragments.length).toBeGreaterThan(0)

    const migrated = migrateWorldState(JSON.parse(JSON.stringify(state)))
    expect(migrated.dialogueMemory!.recentFragments).toEqual(state.dialogueMemory!.recentFragments)
    const ma = migrated.residents.find((r) => r.id === a.id)!
    const mb = migrated.residents.find((r) => r.id === b.id)!
    const second = pickDialogueFromCategory(migrated, 'quotidiano', ma, mb, 'praca')
    expect(second.lines[0]).not.toBe(first.lines[0])

    const legacy = JSON.parse(JSON.stringify(state))
    delete legacy.dialogueMemory
    expect(migrateWorldState(legacy).dialogueMemory).toEqual({ recentFragments: [], recentTopics: [] })
  })

  it('visitante e tempo usam o repertório sem marcadores por resolver', () => {
    const state = createInitialWorld({}, 130, new Date(2026, 11, 23, 21, 0))
    state.weather.condition = 'chuva'
    state.weather.temperature = 11
    const lines = new Set<string>()
    for (let i = 0; i < 24; i++) {
      const line = pickWeatherLine(state, 'Ana')
      expect(line).toContain('11°C')
      expect(line.toLowerCase()).toContain('noite')
      expect(line).not.toMatch(/\{[a-zA-Z]+\}/)
      lines.add(line)
    }
    expect(lines.size).toBeGreaterThanOrEqual(6)

    const a = state.residents[0]
    const picked = pickVisitorDialogue(state, a, {
      id: 'vis_teste', firstName: 'Marta', origin: 'Porto', reason: 'Vim ver a aldeia.',
      kind: 'turista', hostResidentId: a.id, temperament: 'alegre',
    } as never, 'praca')
    expect(picked.lines[0]).not.toMatch(/\{[a-zA-Z]+\}/)
    expect(picked.lines[1]).not.toMatch(/\{[a-zA-Z]+\}/)
  })
})
