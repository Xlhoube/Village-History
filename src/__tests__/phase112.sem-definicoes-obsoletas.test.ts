import { describe, expect, it } from 'vitest'
import configModal from '../components/ConfigModal.tsx?raw'
import { DEFAULT_CONFIG, normalizeSimulationConfig } from '../engine/config'
import { createInitialWorld } from '../engine/simulation'

const OBSOLETE = [
  'initialResidentCount',
  'birthRateMultiplier',
  'mortalityRateMultiplier',
  'eventProbability',
  'destinyCooldownDisabled',
] as const

describe('Fase 112 — sem definições obsoletas', () => {
  it('Definições já não mostram os controlos removidos', () => {
    expect(configModal).not.toContain('Residentes iniciais')
    expect(configModal).not.toContain('Multiplicador de natalidade')
    expect(configModal).not.toContain('Multiplicador de mortalidade')
    expect(configModal).not.toContain('Probabilidade diária de eventos')
    expect(configModal).not.toContain('Desativar prazos das propostas')
    for (const key of OBSOLETE) expect(configModal).not.toContain(key)
  })

  it('config por omissão não traz os campos obsoletos', () => {
    for (const key of OBSOLETE) expect(DEFAULT_CONFIG).not.toHaveProperty(key)
  })

  it('saves antigos perdem os campos obsoletos ao normalizar', () => {
    const legacy = {
      ...DEFAULT_CONFIG,
      initialResidentCount: 16,
      birthRateMultiplier: 3,
      mortalityRateMultiplier: 0.2,
      eventProbability: 0.4,
      destinyCooldownDisabled: true,
    }
    const normalized = normalizeSimulationConfig(legacy)
    for (const key of OBSOLETE) expect(normalized).not.toHaveProperty(key)
    expect(normalized.visitorFrequency).toBe(DEFAULT_CONFIG.visitorFrequency)
  })

  it('aldeia clássica continua a nascer com 14 residentes', () => {
    expect(createInitialWorld({}, 42).residents).toHaveLength(14)
  })
})
