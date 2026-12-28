// Aldeia Viva v4 — cliente do cérebro de IA (servidor).
//
// O frontend nunca fala diretamente com Gemini/OpenRouter nem vê chaves:
// chama POST /api/dialogo e POST /api/texto na própria Vercel (ver api/).
// Tudo aqui é assíncrono, com timeout curto e fallback silencioso (null):
// se a IA estiver desligada, sem orçamento ou a falhar, a simulação usa os
// templates atuais sem bloquear nem partir nada.

import type { WorldState } from '../types/simulation'
import { BIOMES } from './biomes'
import { juntaPresidentIdOf } from './government'
import { getCurrentLang } from '../i18n/core'

export type AiSource = 'gemini' | 'openrouter' | 'fallback'
export type AiTextKind = 'jornal' | 'resumo' | 'reflexao'

export interface AiVillageContext {
  name: string
  biome?: string
  description?: string
  specialties?: string[]
  lacks?: string[]
  services?: string[]
  population?: number
  president?: string
}

export interface AiSpeakerContext {
  name: string
  age?: number
  profession?: string
  personality?: string
  mood?: string
}

export interface AiDialogueContext {
  speakers: [AiSpeakerContext, AiSpeakerContext]
  location?: string
  hour?: number | string
  weather?: string
  relationship?: string
  topic?: string
  memories?: string[]
  news?: string[]
  village?: AiVillageContext
}

export interface AiDialogueLine {
  speaker: string
  text: string
}

export interface AiDialogueConsequence {
  relationshipDelta: number
  rumor: string | null
  promise: string | null
  invite: string | null
}

export interface AiDialogueResult {
  source: Exclude<AiSource, 'fallback'>
  lines: AiDialogueLine[]
  consequence: AiDialogueConsequence
}

export interface AiTextResult {
  source: Exclude<AiSource, 'fallback'>
  text: string
}

export interface BrainProviderStatus {
  configured: boolean
  model: string
  usedToday: number
  budget: number
  circuitOpen: boolean
}

export interface BrainStatus {
  ok: true
  configured: boolean
  day: string
  providers: Record<'gemini' | 'openrouter', BrainProviderStatus>
  usedToday: Record<'gemini' | 'openrouter', number>
  budgets: Record<'gemini' | 'openrouter', number>
  note?: string
}

const ENABLED_KEY = 'aldeia-viva-ai-enabled'
const API_BASE = (import.meta.env?.VITE_AI_API_BASE as string | undefined) ?? ''

const DEFAULT_DIALOGUE_TIMEOUT_MS = 9000
const DEFAULT_TEXT_TIMEOUT_MS = 9000
const DEFAULT_STATUS_TIMEOUT_MS = 4000

/** IA ligada por defeito; o utilizador pode desligar nas definições. */
export function isAiEnabled(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(ENABLED_KEY)
    return raw !== '0' && raw !== 'false'
  } catch {
    return true
  }
}

export function setAiEnabled(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    // Sem localStorage (modo privado, etc.): ignora silenciosamente.
  }
}

async function fetchJson(path: string, init: RequestInit, timeoutMs: number): Promise<unknown | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal })
    if (!res.ok) return null
    return (await res.json()) as unknown
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanNullableString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLength) : null
}

function clampDelta(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(-5, Math.min(5, Math.round(n)))
}

/** Estado do cérebro para as definições ("Cérebro da aldeia"). null = sem resposta. */
export async function fetchBrainStatus(
  timeoutMs: number = DEFAULT_STATUS_TIMEOUT_MS,
): Promise<BrainStatus | null> {
  const data = await fetchJson('/api/dialogo', { method: 'GET' }, timeoutMs)
  if (!isRecord(data) || data.ok !== true || !isRecord(data.providers)) return null
  return data as unknown as BrainStatus
}

/**
 * Pede um diálogo gerado por IA. Devolve null em qualquer falha
 * (desligado, fallback do servidor, timeout, resposta inválida) —
 * o chamador usa então os templates atuais.
 */
export async function requestAiDialogue(
  context: AiDialogueContext,
  timeoutMs: number = DEFAULT_DIALOGUE_TIMEOUT_MS,
): Promise<AiDialogueResult | null> {
  if (!isAiEnabled()) return null
  const data = await fetchJson(
    '/api/dialogo',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...context, lang: getCurrentLang() }),
    },
    timeoutMs,
  )
  if (!isRecord(data) || data.ok !== true) return null
  if (data.source !== 'gemini' && data.source !== 'openrouter') return null
  if (!Array.isArray(data.lines)) return null

  const names = [context.speakers[0].name, context.speakers[1].name]
  const lines: AiDialogueLine[] = []
  for (const item of data.lines) {
    if (!isRecord(item)) continue
    const speaker = cleanNullableString(item.speaker, 60)
    const text = cleanNullableString(item.text, 280)
    if (!speaker || !text || !names.includes(speaker)) continue
    lines.push({ speaker, text })
    if (lines.length >= 4) break
  }
  if (lines.length < 2) return null

  const rawConsequence = isRecord(data.consequence) ? data.consequence : {}
  return {
    source: data.source,
    lines,
    consequence: {
      relationshipDelta: clampDelta(rawConsequence.relationshipDelta),
      rumor: cleanNullableString(rawConsequence.rumor, 200),
      promise: cleanNullableString(rawConsequence.promise, 200),
      invite: cleanNullableString(rawConsequence.invite, 200),
    },
  }
}

export interface AiTextRequest {
  facts?: string[]
  context?: string
  village?: AiVillageContext
}

/**
 * Constrói o perfil de identidade da aldeia para o Gemini personalizar
 * diálogos, notícias e resumos de acordo com cada bioma e comunidade.
 */
export function buildVillageAiContext(world: WorldState): AiVillageContext {
  const biomeId = world.villageProfile?.biome ?? world.config?.biome ?? 'costa'
  const biomeDef = BIOMES.find((b) => b.id === biomeId)
  const living = world.residents.filter((r) => r.alive && !r.emigrated)
  const presidentId = juntaPresidentIdOf(world)
  const president = presidentId ? living.find((r) => r.id === presidentId)?.name : undefined
  const services = world.services
    .filter((s) => !s.permanentlyClosed)
    .map((s) => s.name)
    .slice(0, 15)
  return {
    name: world.villageName,
    biome: biomeDef?.label ?? biomeId,
    description: biomeDef?.description,
    specialties: biomeDef?.specialties,
    lacks: biomeDef?.lacks,
    services,
    population: living.length,
    president,
  }
}

/**
 * Pede texto gerado por IA (jornal/resumo/reflexão) a partir de factos
 * registados. null = usar template/fallback local.
 */
export async function requestAiText(
  kind: AiTextKind,
  request: AiTextRequest | string[],
  timeoutMs: number = DEFAULT_TEXT_TIMEOUT_MS,
): Promise<AiTextResult | null> {
  if (!isAiEnabled()) return null
  const payload: AiTextRequest = Array.isArray(request) ? { facts: request } : request
  const data = await fetchJson(
    '/api/texto',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        facts: payload.facts ?? [],
        context: payload.context,
        village: payload.village,
        lang: getCurrentLang(),
      }),
    },
    timeoutMs,
  )
  if (!isRecord(data) || data.ok !== true) return null
  if (data.source !== 'gemini' && data.source !== 'openrouter') return null
  const text = cleanNullableString(data.text, 2000)
  if (!text) return null
  return { source: data.source, text }
}

/**
 * Teste de ligação do menu Cérebro/APIs: pede uma frase curta ao
 * servidor (conta para o orçamento diário). Ignora o interruptor
 * local — é um teste explícito do utilizador. Nunca expõe chaves.
 */
export async function testBrainConnection(
  timeoutMs: number = 12000,
): Promise<{ ok: true; source: 'gemini' | 'openrouter'; text: string } | { ok: false; error?: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}/api/texto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'resumo',
        facts: ['Teste de ligação do Cérebro da aldeia.'],
        context: 'Responde com uma frase curta e simpática.',
        lang: getCurrentLang(),
      }),
      signal: controller.signal,
    })
    let data: unknown = null
    try {
      data = (await res.json()) as unknown
    } catch {
      data = null
    }
    const bodyError = isRecord(data) ? cleanNullableString(data.error, 180) : null
    if (!res.ok) {
      return { ok: false, error: bodyError ? `HTTP ${res.status}: ${bodyError}` : `HTTP ${res.status}` }
    }
    if (!isRecord(data) || data.ok !== true) {
      return { ok: false, error: bodyError ?? 'sem_detalhe' }
    }
    if (data.source !== 'gemini' && data.source !== 'openrouter') {
      return { ok: false, error: bodyError ?? 'sem_detalhe' }
    }
    const text = cleanNullableString(data.text, 280)
    return text ? { ok: true, source: data.source, text } : { ok: false, error: 'resposta_vazia' }
  } catch (err) {
    const isAbort = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
    return { ok: false, error: isAbort ? 'timeout_cliente' : 'erro_rede' }
  } finally {
    clearTimeout(timer)
  }
}
