import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetBrainStateForTests,
  brainStatus,
  buildDialoguePrompt,
  buildTextPrompt,
  callBrain,
  getGeminiKeySlots,
  normalizeDialogueContext,
  normalizeVillageContext,
  orderGeminiSlots,
  type ApiRequest,
  type ApiResponse,
} from '../../api/_brain'
import textoHandler from '../../api/texto'
import { buildVillageAiContext } from '../engine/aiBrain'
import type { WorldState } from '../types/simulation'

function makeMockWorld(overrides: {
  name: string
  biome: 'costa' | 'montanha' | 'planicie' | 'floresta'
  services: Array<{ name: string; permanentlyClosed?: boolean }>
  presidentName?: string
}): WorldState {
  const residents = overrides.presidentName
    ? [
        { id: 'r1', name: overrides.presidentName, alive: true, emigrated: false },
        { id: 'r2', name: 'Beatriz', alive: true, emigrated: false },
      ]
    : [{ id: 'r2', name: 'Beatriz', alive: true, emigrated: false }]
  return {
    villageName: overrides.name,
    villageProfile: {
      id: `v_${overrides.biome}`,
      biome: overrides.biome,
      foundedAtRealMs: 0,
      resources: {},
    },
    config: { biome: overrides.biome },
    residents,
    services: overrides.services.map((s, i) => ({
      id: `s${i}`,
      name: s.name,
      permanentlyClosed: s.permanentlyClosed ?? false,
    })),
    government: overrides.presidentName
      ? {
          budget: 1000,
          presidentId: 'r1',
          termEndTick: 9999,
          taxRate: 0.08,
          requests: [],
          decisions: [],
          ledger: [],
        }
      : undefined,
  } as unknown as WorldState
}

function makeRes() {
  const res: ApiResponse & { statusCode: number; payload: unknown } = {
    statusCode: 0,
    payload: null,
    status(code: number) {
      res.statusCode = code
      return res
    },
    json(body: unknown) {
      res.payload = body
    },
    setHeader() {},
  }
  return res
}

describe('Identidade da aldeia no cérebro de IA (Gemini)', () => {
  const origEnv = { ...process.env }

  beforeEach(() => {
    __resetBrainStateForTests()
    process.env.GEMINI_API_KEY = 'test-key-123'
    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite'
    process.env.OPENROUTER_API_KEY = ''
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...origEnv }
  })

  it('normalizeVillageContext aceita campos EN/PT e devolve null se vazio', () => {
    expect(normalizeVillageContext(null)).toBeNull()
    expect(normalizeVillageContext({})).toBeNull()
    expect(normalizeVillageContext({ name: '   ', specialties: [''] })).toBeNull()

    const en = normalizeVillageContext({
      name: 'Alto da Serra',
      biome: 'Montanha',
      specialties: ['queijo', 'leite'],
      lacks: ['peixe'],
      services: ['Queijaria', 'Café da Praça'],
      population: 18,
      president: 'António',
    })
    expect(en).toEqual({
      name: 'Alto da Serra',
      biome: 'Montanha',
      description: null,
      specialties: ['queijo', 'leite'],
      lacks: ['peixe'],
      services: ['Queijaria', 'Café da Praça'],
      population: 18,
      president: 'António',
    })

    const pt = normalizeVillageContext({
      nome: 'Pinhal Fundo',
      bioma: 'Floresta',
      especialidades: ['madeira', 'mel'],
      faltas: ['cereais'],
      servicos: ['Serraria'],
      populacao: 9,
      presidente: 'Clara',
    })
    expect(pt?.name).toBe('Pinhal Fundo')
    expect(pt?.biome).toBe('Floresta')
    expect(pt?.specialties).toEqual(['madeira', 'mel'])
    expect(pt?.lacks).toEqual(['cereais'])
    expect(pt?.services).toEqual(['Serraria'])
    expect(pt?.population).toBe(9)
    expect(pt?.president).toBe('Clara')
  })

  it('normalizeDialogueContext propaga village/aldeia', () => {
    const ctx = normalizeDialogueContext({
      speakers: [{ name: 'Ana' }, { name: 'Rui' }],
      aldeia: { nome: 'Campo Largo', bioma: 'Planície', especialidades: ['cereais'] },
    })
    expect(ctx?.village?.name).toBe('Campo Largo')
    expect(ctx?.village?.biome).toBe('Planície')
    expect(ctx?.village?.specialties).toEqual(['cereais'])
  })

  it('buildDialoguePrompt personaliza a aldeia sem fixar Valadares', () => {
    const prompt = buildDialoguePrompt({
      speakers: [
        { name: 'Ana', age: 30, profession: 'pastora', personality: 'calma', mood: 'bem' },
        { name: 'Rui', age: 42, profession: 'carpinteiro', personality: 'prático', mood: 'atento' },
      ],
      location: 'Queijaria',
      hour: '10h',
      weather: 'Frio 6°C',
      relationship: 'vizinhos',
      topic: 'pasto',
      memories: [],
      news: [],
      village: {
        name: 'Alto da Serra',
        biome: 'Montanha',
        description: 'Pastos altos, vacas e queijo curado.',
        specialties: ['queijo', 'leite'],
        lacks: ['peixe'],
        services: ['Queijaria'],
        population: 14,
        president: 'António',
      },
    })
    expect(prompt).toContain('Alto da Serra')
    expect(prompt).toContain('Montanha')
    expect(prompt).toContain('queijo, leite')
    expect(prompt).toContain('peixe')
    expect(prompt).toContain('António')
    expect(prompt).not.toContain('Valadares')
  })

  it('buildTextPrompt personaliza jornal, resumo e reflexão sem fixar Valadares', () => {
    const village = {
      name: 'Alto da Serra',
      biome: 'Montanha',
      description: 'Pastos altos.',
      specialties: ['queijo'],
      lacks: ['peixe'],
      services: ['Queijaria'],
      population: 14,
      president: null,
    }
    for (const kind of ['jornal', 'resumo', 'reflexao'] as const) {
      const prompt = buildTextPrompt(kind, ['Chegou uma carrinha de peixe fresco.'], null, village)
      expect(prompt).toContain('Alto da Serra')
      expect(prompt).toContain('Montanha')
      expect(prompt).toContain('queijo')
      expect(prompt).toContain('peixe')
      expect(prompt).not.toContain('Valadares')
    }
  })

  it('api/texto envia a identidade da aldeia no prompt enviado ao Gemini', async () => {
    let capturedPrompt = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          contents?: Array<{ parts?: Array<{ text?: string }> }>
        }
        capturedPrompt = parsed.contents?.[0]?.parts?.[0]?.text ?? ''
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: 'Frio intenso em Alto da Serra\nOs pastos acordaram cobertos de geada na serra.' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    const req: ApiRequest = {
      method: 'POST',
      headers: {
        host: 'village-history.vercel.app',
        origin: 'https://village-history.vercel.app',
      },
      body: {
        kind: 'jornal',
        facts: ['Geada forte na serra.'],
        village: {
          name: 'Alto da Serra',
          biome: 'Montanha',
          specialties: ['queijo', 'lã'],
          lacks: ['peixe'],
        },
      },
    }
    const res = makeRes()
    await textoHandler(req, res)

    expect(res.statusCode).toBe(200)
    expect((res.payload as { ok: boolean; source: string }).ok).toBe(true)
    expect((res.payload as { ok: boolean; source: string }).source).toBe('gemini')
    expect(capturedPrompt).toContain('Alto da Serra')
    expect(capturedPrompt).toContain('Montanha')
    expect(capturedPrompt).toContain('queijo, lã')
    expect(capturedPrompt).not.toContain('Valadares')
  })

  it('buildVillageAiContext distingue aldeias de costa e montanha', () => {
    const costa = buildVillageAiContext(
      makeMockWorld({
        name: 'Maré Alta',
        biome: 'costa',
        services: [
          { name: 'Lota de Peixe' },
          { name: 'Antiga Padaria', permanentlyClosed: true },
        ],
        presidentName: 'Manel',
      }),
    )
    const montanha = buildVillageAiContext(
      makeMockWorld({
        name: 'Alto da Serra',
        biome: 'montanha',
        services: [{ name: 'Queijaria da Serra' }],
      }),
    )

    expect(costa.name).toBe('Maré Alta')
    expect(costa.biome).toBe('Costa')
    expect(costa.specialties).toContain('peixe')
    expect(costa.services).toEqual(['Lota de Peixe'])
    expect(costa.population).toBe(2)

    expect(montanha.name).toBe('Alto da Serra')
    expect(montanha.biome).toBe('Montanha')
    expect(montanha.specialties).toContain('queijo')
    expect(montanha.lacks).toContain('peixe')
    expect(montanha.services).toEqual(['Queijaria da Serra'])
    expect(montanha.population).toBe(1)
  })
})

describe('Pool de 7 chaves Gemini por tarefa com fallback cruzado', () => {
  const poolEnv = {
    GEMINI_API_KEY_DIALOGO_1: 'k-dlg-1',
    GEMINI_API_KEY_DIALOGO_2: 'k-dlg-2',
    GEMINI_API_KEY_DIALOGO_3: 'k-dlg-3',
    GEMINI_API_KEY_JORNAL_1: 'k-jrn-1',
    GEMINI_API_KEY_JORNAL_2: 'k-jrn-2',
    GEMINI_API_KEY_REFLEXAO: 'k-ref-1',
    GEMINI_API_KEY_FALLBACK: 'k-fb-1',
    AI_GEMINI_DAILY_BUDGET: '200',
  }

  beforeEach(() => {
    __resetBrainStateForTests()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('orderGeminiSlots prioriza a tarefa, depois fallback, depois as restantes', () => {
    const slots = getGeminiKeySlots(poolEnv)
    expect(slots).toHaveLength(7)

    expect(orderGeminiSlots(slots, 'dialogo').map((s) => s.envName)).toEqual([
      'GEMINI_API_KEY_DIALOGO_1',
      'GEMINI_API_KEY_DIALOGO_2',
      'GEMINI_API_KEY_DIALOGO_3',
      'GEMINI_API_KEY_FALLBACK',
      'GEMINI_API_KEY_JORNAL_1',
      'GEMINI_API_KEY_JORNAL_2',
      'GEMINI_API_KEY_REFLEXAO',
    ])

    expect(orderGeminiSlots(slots, 'jornal').map((s) => s.envName)).toEqual([
      'GEMINI_API_KEY_JORNAL_1',
      'GEMINI_API_KEY_JORNAL_2',
      'GEMINI_API_KEY_FALLBACK',
      'GEMINI_API_KEY_DIALOGO_1',
      'GEMINI_API_KEY_DIALOGO_2',
      'GEMINI_API_KEY_DIALOGO_3',
      'GEMINI_API_KEY_REFLEXAO',
    ])

    expect(orderGeminiSlots(slots, 'resumo')[0].envName).toBe('GEMINI_API_KEY_JORNAL_1')
    expect(orderGeminiSlots(slots, 'reflexao').map((s) => s.envName)).toEqual([
      'GEMINI_API_KEY_REFLEXAO',
      'GEMINI_API_KEY_FALLBACK',
      'GEMINI_API_KEY_JORNAL_1',
      'GEMINI_API_KEY_JORNAL_2',
      'GEMINI_API_KEY_DIALOGO_1',
      'GEMINI_API_KEY_DIALOGO_2',
      'GEMINI_API_KEY_DIALOGO_3',
    ])
  })

  it('callBrain em dialogo faz fallback 429 de DIALOGO_1 -> DIALOGO_2 -> DIALOGO_3 -> FALLBACK', async () => {
    const usedKeys: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>
        const key = headers['x-goog-api-key']
        usedKeys.push(key)
        if (key === 'k-dlg-1' || key === 'k-dlg-2' || key === 'k-dlg-3') {
          return new Response('rate limit', { status: 429 })
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Resposta pelo fallback!' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    const res = await callBrain('Olá', { priority: 'dialogo', env: poolEnv, cacheKey: null })
    expect(res.source).toBe('gemini')
    expect(res.text).toBe('Resposta pelo fallback!')
    expect(usedKeys).toEqual(['k-dlg-1', 'k-dlg-2', 'k-dlg-3', 'k-fb-1'])
  })

  it('callBrain em jornal usa JORNAL_1 primeiro', async () => {
    const usedKeys: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>
        usedKeys.push(headers['x-goog-api-key'])
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Gazeta escrita pela chave do jornal.' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    const res = await callBrain('Notícia', { priority: 'jornal', env: poolEnv, cacheKey: null })
    expect(res.source).toBe('gemini')
    expect(usedKeys).toEqual(['k-jrn-1'])
  })

  it('brainStatus agrega orçamento e uso sem expor nenhuma chave', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Resposta OK para contagem.' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    await callBrain('A', { priority: 'dialogo', env: poolEnv, cacheKey: null })
    await callBrain('B', { priority: 'jornal', env: poolEnv, cacheKey: null })

    const status = brainStatus(poolEnv)
    expect(status.configured).toBe(true)
    expect(status.providers.gemini.keyCount).toBe(7)
    expect(status.providers.gemini.budget).toBe(1400)
    expect(status.providers.gemini.usedToday).toBe(2)
    expect(status.budgets.gemini).toBe(1400)
    expect(status.usedToday.gemini).toBe(2)

    const serialized = JSON.stringify(status)
    for (const key of Object.values(poolEnv).slice(0, 7)) {
      expect(serialized).not.toContain(key)
    }
  })
})
