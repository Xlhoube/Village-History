import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetBrainStateForTests,
  brainStatus,
  callBrain,
  canUseBudget,
  CircuitBreaker,
  clampRelationshipDelta,
  DailyBudgetTracker,
  extractJson,
  getBrainConfig,
  isRequestAllowed,
  normalizeDialogueContext,
  parseBudget,
  RateLimiter,
  validateAiText,
  validateDialogue,
  type ApiRequest,
} from '../../api/_brain'
import { fetchBrainStatus, isAiEnabled, requestAiDialogue, requestAiText, setAiEnabled } from '../engine/aiBrain'

const NAMES: [string, string] = ['Maria', 'José']

describe('Aldeia Viva v4 — parsing/validação/clamp da IA', () => {
  it('extractJson tolera cercas ```json e texto à volta, rejeita lixo', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 })
    expect(extractJson('Claro! {"a":3} espero que ajude')).toEqual({ a: 3 })
    expect(extractJson('sem json nenhum')).toBeNull()
    expect(extractJson('{"a":')).toBeNull()
  })

  it('clampRelationshipDelta limita a [-5, 5] e arredonda', () => {
    expect(clampRelationshipDelta(99)).toBe(5)
    expect(clampRelationshipDelta(-99)).toBe(-5)
    expect(clampRelationshipDelta(2.6)).toBe(3)
    expect(clampRelationshipDelta('x')).toBe(0)
    expect(clampRelationshipDelta(undefined)).toBe(0)
  })

  it('validateDialogue aceita diálogo válido e clampa a consequência', () => {
    const dialogue = validateDialogue(
      {
        lines: [
          { speaker: 'Maria', text: 'Bom dia, José!' },
          { speaker: 'José', text: 'Bom dia! Viste o mercado novo?' },
          { speaker: 'Maria', text: 'Vi, está giro.' },
        ],
        consequence: { relationshipDelta: 42, rumor: 'Há mercado novo', promise: null, invite: '' },
      },
      NAMES,
    )
    expect(dialogue).not.toBeNull()
    expect(dialogue!.lines).toHaveLength(3)
    expect(dialogue!.consequence.relationshipDelta).toBe(5)
    expect(dialogue!.consequence.rumor).toBe('Há mercado novo')
    expect(dialogue!.consequence.promise).toBeNull()
    expect(dialogue!.consequence.invite).toBeNull()
  })

  it('validateDialogue rejeita monólogo, desconhecidos e menos de 2 falas; corta em 4', () => {
    expect(
      validateDialogue({ lines: [{ speaker: 'Maria', text: 'Olá' }, { speaker: 'Maria', text: 'Então?' }] }, NAMES),
    ).toBeNull()
    expect(
      validateDialogue(
        { lines: [{ speaker: 'Maria', text: 'Olá' }, { speaker: 'Intruso', text: 'Olá' }] },
        NAMES,
      ),
    ).toBeNull()
    expect(validateDialogue({ lines: [{ speaker: 'Maria', text: 'Olá' }] }, NAMES)).toBeNull()
    expect(validateDialogue(null, NAMES)).toBeNull()
    expect(validateDialogue({ lines: 'não' }, NAMES)).toBeNull()

    const many = validateDialogue(
      {
        lines: Array.from({ length: 8 }, (_, i) => ({
          speaker: i % 2 === 0 ? 'Maria' : 'José',
          text: `Fala ${i}`,
        })),
      },
      NAMES,
    )
    expect(many!.lines).toHaveLength(4)
    expect(many!.consequence).toEqual({ relationshipDelta: 0, rumor: null, promise: null, invite: null })
  })

  it('validateAiText rejeita vazio/curto e trunca por tipo', () => {
    expect(validateAiText('curto', 'jornal')).toBeNull()
    expect(validateAiText('   ', 'resumo')).toBeNull()
    const long = 'a'.repeat(5000)
    expect(validateAiText(long, 'reflexao')).toHaveLength(800)
    expect(validateAiText(long, 'jornal')).toHaveLength(2000)
  })

  it('normalizeDialogueContext exige dois intervenientes distintos e limpa campos', () => {
    const ctx = normalizeDialogueContext({
      speakers: [
        { name: ' Maria ', age: 34, profession: 'padeira', personality: 'alegre', mood: 'bem' },
        { nome: 'José', idade: 40 },
      ],
      location: 'Mercado',
      hour: 9,
      memories: ['conheceram-se na festa', 42, ''],
      news: ['mercado novo'],
    })
    expect(ctx).not.toBeNull()
    expect(ctx!.speakers[0].name).toBe('Maria')
    expect(ctx!.speakers[1].age).toBe(40)
    expect(ctx!.hour).toBe('9h')
    expect(ctx!.memories).toEqual(['conheceram-se na festa'])

    expect(normalizeDialogueContext({ speakers: [{ name: 'Maria' }] })).toBeNull()
    expect(normalizeDialogueContext({ speakers: [{ name: 'Maria' }, { name: 'Maria' }] })).toBeNull()
    expect(normalizeDialogueContext({})).toBeNull()
  })
})

describe('Aldeia Viva v4 — orçamento, circuit breaker, rate limit, origem', () => {
  it('parseBudget usa defaults e rejeita inválidos', () => {
    expect(parseBudget(undefined, 200)).toBe(200)
    expect(parseBudget('40', 200)).toBe(40)
    expect(parseBudget('abc', 40)).toBe(40)
    expect(parseBudget('-5', 40)).toBe(40)
    expect(parseBudget('0', 40)).toBe(0)
  })

  it('prioridades reservam orçamento para diálogos', () => {
    // Orçamento 40: jornal/resumo até 30, reflexões até 36, diálogos até 40.
    expect(canUseBudget(29, 40, 'jornal')).toBe(true)
    expect(canUseBudget(30, 40, 'jornal')).toBe(false)
    expect(canUseBudget(35, 40, 'reflexao')).toBe(true)
    expect(canUseBudget(36, 40, 'reflexao')).toBe(false)
    expect(canUseBudget(39, 40, 'dialogo')).toBe(true)
    expect(canUseBudget(40, 40, 'dialogo')).toBe(false)
    expect(canUseBudget(0, 0, 'dialogo')).toBe(false)
  })

  it('DailyBudgetTracker consome até ao limite e repõe no dia seguinte', () => {
    const day1 = new Date('2026-12-22T10:00:00Z').getTime()
    const day2 = new Date('2026-12-23T10:00:00Z').getTime()
    const tracker = new DailyBudgetTracker(day1)
    expect(tracker.tryConsume('gemini', 2, 'dialogo', day1)).toBe(true)
    expect(tracker.tryConsume('gemini', 2, 'dialogo', day1)).toBe(true)
    expect(tracker.tryConsume('gemini', 2, 'dialogo', day1)).toBe(false)
    expect(tracker.usedToday('gemini', day1)).toBe(2)
    expect(tracker.usedToday('openrouter', day1)).toBe(0)
    expect(tracker.tryConsume('gemini', 2, 'dialogo', day2)).toBe(true)
    expect(tracker.usedToday('gemini', day2)).toBe(1)
  })

  it('CircuitBreaker abre em 429 por 15 min e fecha depois', () => {
    const breaker = new CircuitBreaker()
    const now = 1_000_000
    expect(breaker.isOpen(now)).toBe(false)
    breaker.recordFailure('rate_limit', now)
    expect(breaker.isOpen(now + 60_000)).toBe(true)
    expect(breaker.isOpen(now + 16 * 60_000)).toBe(false)
    breaker.recordFailure('timeout', now)
    expect(breaker.isOpen(now + 60_000)).toBe(true)
    breaker.recordSuccess()
    expect(breaker.isOpen(now)).toBe(false)
  })

  it('RateLimiter limita por IP numa janela de 1 minuto', () => {
    const limiter = new RateLimiter()
    const now = 5_000_000
    expect(limiter.allow('1.2.3.4', 2, now)).toBe(true)
    expect(limiter.allow('1.2.3.4', 2, now)).toBe(true)
    expect(limiter.allow('1.2.3.4', 2, now)).toBe(false)
    expect(limiter.allow('5.6.7.8', 2, now)).toBe(true)
    expect(limiter.allow('1.2.3.4', 2, now + 61_000)).toBe(true)
  })

  it('isRequestAllowed: mesma origem ou segredo; origem estranha recusada', () => {
    const config = getBrainConfig({ AI_ENDPOINT_SECRET: 'segredo-teste' })
    const req = (headers: Record<string, string>): ApiRequest => ({ method: 'POST', headers })
    expect(isRequestAllowed(req({ origin: 'https://aldeia.vercel.app', host: 'aldeia.vercel.app' }), config)).toBe(true)
    expect(isRequestAllowed(req({ origin: 'https://evil.example', host: 'aldeia.vercel.app' }), config)).toBe(false)
    expect(isRequestAllowed(req({ 'x-ai-secret': 'segredo-teste' }), config)).toBe(true)
    expect(isRequestAllowed(req({ 'x-ai-secret': 'errado' }), config)).toBe(false)
    expect(isRequestAllowed(req({}), config)).toBe(false)
    // Auditoria 22dez: sem Origin é recusado mesmo sem segredo (curl queimava quota).
    expect(isRequestAllowed(req({}), getBrainConfig({}))).toBe(false)
  })

  it('brainStatus nunca expõe chaves', () => {
    __resetBrainStateForTests()
    const status = brainStatus({ GEMINI_API_KEY: 'chave-secreta-gemini', OPENROUTER_API_KEY: 'chave-secreta-or' })
    expect(status.configured).toBe(true)
    expect(status.providers.gemini.configured).toBe(true)
    expect(status.budgets).toEqual({ gemini: 200, openrouter: 40 })
    expect(JSON.stringify(status)).not.toContain('chave-secreta')
  })
})

describe('Aldeia Viva v4 — cadeia Gemini -> OpenRouter -> fallback', () => {
  beforeEach(() => __resetBrainStateForTests())
  afterEach(() => vi.unstubAllGlobals())

  it('sem chaves devolve fallback sem chamar a rede', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const result = await callBrain('olá', { priority: 'dialogo', env: {} })
    expect(result).toEqual({ source: 'fallback', text: null, model: null, cached: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Gemini 429 abre circuito e cai para OpenRouter, sem retries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'resposta do openrouter' } }] }),
      })
    vi.stubGlobal('fetch', fetchMock)
    const env = { GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o' }

    const first = await callBrain('prompt-1', { priority: 'dialogo', env, cacheKey: null })
    expect(first.source).toBe('openrouter')
    expect(first.text).toBe('resposta do openrouter')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Segundo pedido: circuito do Gemini aberto -> só OpenRouter é chamado.
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'outra' } }] }),
    })
    const second = await callBrain('prompt-2', { priority: 'dialogo', env, cacheKey: null })
    expect(second.source).toBe('openrouter')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    // Pedidos falhados também contam para o orçamento.
    expect(brainStatus(env).usedToday).toEqual({ gemini: 1, openrouter: 2 })
  })

  it('orçamento esgotado salta o fornecedor; resposta inválida tenta o seguinte', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"ok":true}' } }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    // Gemini com orçamento 0: nem é chamado.
    const result = await callBrain('prompt', {
      priority: 'dialogo',
      env: { GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o', AI_GEMINI_DAILY_BUDGET: '0' },
      cacheKey: null,
    })
    expect(result.source).toBe('openrouter')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('openrouter.ai')
  })

  it('cache devolve resposta sem gastar orçamento outra vez', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'resposta gemini' }] } }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const env = { GEMINI_API_KEY: 'g' }
    const first = await callBrain('mesmo prompt', { priority: 'dialogo', env })
    const second = await callBrain('mesmo prompt', { priority: 'dialogo', env })
    expect(first.source).toBe('gemini')
    expect(second.cached).toBe(true)
    expect(second.text).toBe('resposta gemini')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(brainStatus(env).usedToday.gemini).toBe(1)
  })
})

describe('Aldeia Viva v4 — cliente frontend aiBrain', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('ligado por defeito; setAiEnabled persiste em aldeia-viva-ai-enabled', () => {
    expect(isAiEnabled()).toBe(true)
    setAiEnabled(false)
    expect(isAiEnabled()).toBe(false)
    expect(globalThis.localStorage.getItem('aldeia-viva-ai-enabled')).toBe('0')
    setAiEnabled(true)
    expect(isAiEnabled()).toBe(true)
  })

  it('desligado: requestAiDialogue/requestAiText devolvem null sem fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    setAiEnabled(false)
    await expect(
      requestAiDialogue({ speakers: [{ name: 'Maria' }, { name: 'José' }] }),
    ).resolves.toBeNull()
    await expect(requestAiText('jornal', ['facto'])).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fallback do servidor e erros de rede viram null silencioso', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: false, source: 'fallback', lines: [], consequence: {} }),
      }),
    )
    await expect(
      requestAiDialogue({ speakers: [{ name: 'Maria' }, { name: 'José' }] }),
    ).resolves.toBeNull()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(requestAiText('resumo', ['facto'])).resolves.toBeNull()
    await expect(fetchBrainStatus()).resolves.toBeNull()
  })

  it('diálogo válido é clampado no cliente; texto válido passa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          source: 'gemini',
          lines: [
            { speaker: 'Maria', text: 'Bom dia!' },
            { speaker: 'José', text: 'Bom dia, Maria!' },
            { speaker: 'Intruso', text: 'buh' },
          ],
          consequence: { relationshipDelta: 99, rumor: null, promise: 'amanhã', invite: null },
        }),
      }),
    )
    const dialogue = await requestAiDialogue({ speakers: [{ name: 'Maria' }, { name: 'José' }] })
    expect(dialogue?.source).toBe('gemini')
    expect(dialogue?.lines).toHaveLength(2)
    expect(dialogue?.consequence.relationshipDelta).toBe(5)
    expect(dialogue?.consequence.promise).toBe('amanhã')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, source: 'openrouter', text: 'Notícia da aldeia.' }),
      }),
    )
    await expect(requestAiText('jornal', { facts: ['mercado novo'] })).resolves.toEqual({
      source: 'openrouter',
      text: 'Notícia da aldeia.',
    })
  })
})
