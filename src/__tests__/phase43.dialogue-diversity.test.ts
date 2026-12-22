import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { PAIR_DIALOGUE_COOLDOWN, stepDialogues } from '../agents/dialogue'

describe('Diversidade de diálogos', () => {
  it('distribui conversas por muitos residentes e pares, sem monopólio Rosa/Zé Manel', () => {
    const state = createInitialWorld({}, 42, new Date(2026, 5, 24, 9, 0))
    const seen = new Set<string>()
    const perPerson = new Map<string, number>()
    const perPair = new Map<string, number>()
    const pairTicks = new Map<string, number[]>()
    let total = 0

    for (let i = 0; i < 24 * 21; i++) {
      stepTicks(state, 1)
      for (const d of state.activeDialogues) {
        if (seen.has(d.id)) continue
        seen.add(d.id)
        total += 1
        perPerson.set(d.speakerName, (perPerson.get(d.speakerName) ?? 0) + 1)
        perPerson.set(d.listenerName, (perPerson.get(d.listenerName) ?? 0) + 1)
        const pair = [d.speakerId, d.listenerId].sort().join('|')
        perPair.set(pair, (perPair.get(pair) ?? 0) + 1)
        pairTicks.set(pair, [...(pairTicks.get(pair) ?? []), d.tick])
      }
    }

    console.log(
      `[dialogos] total=${total} pessoas=${perPerson.size} pares=${perPair.size} ` +
        `top=${[...perPerson.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([n, c]) => `${n}:${c}`).join(' ')}`
    )
    expect(total).toBeGreaterThan(40)
    // Muitos residentes participam
    expect(perPerson.size).toBeGreaterThanOrEqual(10)
    // Ninguém domina: o mais falador fica abaixo de 35% das participações
    const maxPerson = Math.max(...perPerson.values())
    expect(maxPerson / (total * 2)).toBeLessThan(0.35)
    // Muitos pares distintos e nenhum par domina
    expect(perPair.size).toBeGreaterThanOrEqual(20)
    expect(Math.max(...perPair.values()) / total).toBeLessThan(0.2)
    // Cooldown do par respeitado
    for (const ticks of pairTicks.values()) {
      const sorted = [...ticks].sort((x, y) => x - y)
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(PAIR_DIALOGUE_COOLDOWN)
      }
    }
  })

  it('visitante presente conversa com residente no mesmo local', () => {
    const state = createInitialWorld({}, 7, new Date(2026, 5, 24, 10, 0))
    state.clock.hour = 10
    const host = state.residents[0]
    host.statusIcon = 'none'
    host.locationId = 'praca'
    for (const r of state.residents.slice(1)) r.locationId = 'casa_1'
    state.visitors = [
      {
        id: 'vis_teste',
        name: 'Visitante Teste',
        firstName: 'Visitante',
        lastName: 'Teste',
        gender: 'F',
        age: 30,
        kind: 'turista',
        origin: 'Porto',
        reason: 'Vim conhecer a praia.',
        transport: 'comboio',
        arrivalTick: state.clock.totalTicks,
        departureTick: state.clock.totalTicks + 48,
        hostResidentId: host.id,
        lodgingLocationId: 'praca',
        locationId: 'praca',
        x: host.x,
        y: host.y,
        money: 100,
        spent: 0,
        temperament: 'alegre',
        status: 'presente',
        knownFace: false,
        promiseToReturn: false,
      } as never,
    ]
    let found = false
    for (let i = 0; i < 12 && !found; i++) {
      state.clock.totalTicks += 5
      stepDialogues(state)
      found = state.activeDialogues.some((d) => d.listenerId === 'vis_teste')
    }
    expect(found).toBe(true)
  })
})
