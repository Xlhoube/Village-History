// Aldeia Viva — Web Push (VAPID) para eventos especiais com a app fechada.
//
// Como chega um evento a um telemóvel com a app fechada?
//  1. A aldeia sincroniza para a Neon (app aberta noutro aparelho, ou o
//     catch-up ao reabrir); o servidor compara o diário novo com o que
//     já lá estava e extrai os eventos especiais novos.
//  2. Propostas de outras aldeias (comércio/migração/ideia) nascem no
//     servidor, por isso notificam a recetora mesmo com tudo fechado.
// O servidor envia Web Push (RFC 8291/8292) para as subscrições da
// aldeia guardadas na Neon. Sem rede/sem subscrições, as notificações
// locais continuam a funcionar como antes (fallback).
//
// Chaves VAPID: se VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY estiverem nas
// Environment Variables da Vercel, mandam elas. Sem elas, o servidor
// gera um par na primeira utilização e guarda-o na Neon (tabela
// push_config) — a chave privada nunca sai do servidor nem vai para
// logs/respostas. Rodar as chaves invalida subscrições antigas: a app
// volta a subscrever ao abrir (permissão já concedida, sem prompt).

import { createHash } from 'node:crypto'
import * as webpush from 'web-push'
import { isRecord, type EnvLike } from './_brain.js'
import type { SqlRunner } from './_db.js'

export const PUSH_EVENT_TYPES = [
  'casamento', 'nascimento', 'falecimento', 'nova_casa', 'nova_empresa',
] as const
export type PushEventType = (typeof PUSH_EVENT_TYPES)[number]

export const PUSH_ICONS: Record<PushEventType, string> = {
  casamento: '💍', nascimento: '👶', falecimento: '🕯️',
  nova_casa: '🏠', nova_empresa: '🏪',
}

export interface PushPrefs {
  enabled: boolean
  types: Record<PushEventType, boolean>
}

export function parsePushPrefs(raw: unknown): PushPrefs {
  const rec = isRecord(raw) ? raw : {}
  const types = isRecord(rec.types) ? rec.types : {}
  return {
    enabled: rec.enabled !== false,
    types: Object.fromEntries(
      PUSH_EVENT_TYPES.map((t) => [t, types[t] !== false]),
    ) as Record<PushEventType, boolean>,
  }
}

// ---------------------------------------------------------------------------
// Subscrição (validação defensiva; endpoint só de serviços push conhecidos,
// para o servidor nunca ser usado como SSRF para endereços internos)
// ---------------------------------------------------------------------------

export interface PushSubscriptionInput {
  endpoint: string
  p256dh: string
  auth: string
}

const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
]
const B64URL_RE = /^[A-Za-z0-9_-]+$/

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:') return false
    return PUSH_HOST_SUFFIXES.some(
      (suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`),
    )
  } catch {
    return false
  }
}

export function parsePushSubscription(raw: unknown): PushSubscriptionInput | null {
  if (!isRecord(raw)) return null
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : ''
  const keys = isRecord(raw.keys) ? raw.keys : {}
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : ''
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : ''
  if (endpoint.length < 20 || endpoint.length > 1024) return null
  if (!isAllowedPushEndpoint(endpoint)) return null
  if (p256dh.length < 40 || p256dh.length > 200 || !B64URL_RE.test(p256dh)) return null
  if (auth.length < 10 || auth.length > 100 || !B64URL_RE.test(auth)) return null
  return { endpoint, p256dh, auth }
}

export function endpointHash(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex')
}

// ---------------------------------------------------------------------------
// Chaves VAPID (env manda; senão gera e persiste na Neon)
// ---------------------------------------------------------------------------

export interface VapidKeys { publicKey: string; privateKey: string; subject: string }

function processEnv(): EnvLike {
  const proc = (globalThis as { process?: { env?: EnvLike } }).process
  return proc?.env ?? {}
}

const DEFAULT_SUBJECT = 'https://village-history.vercel.app'

export function vapidFromEnv(env: EnvLike = processEnv()): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = env.VAPID_PRIVATE_KEY?.trim()
  if (!publicKey && !privateKey) return null
  if (!publicKey || !privateKey) return null // par incompleto: não usar
  if (!B64URL_RE.test(publicKey) || !B64URL_RE.test(privateKey)) return null
  const subject = env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT
  return { publicKey, privateKey, subject }
}

let cachedKeys: VapidKeys | null = null

/** Só para testes. */
export function __resetVapidCacheForTests(): void {
  cachedKeys = null
}

export async function ensureVapidKeys(
  run: SqlRunner, env: EnvLike = processEnv(),
): Promise<VapidKeys> {
  const fromEnv = vapidFromEnv(env)
  if (fromEnv) return fromEnv
  if (cachedKeys) return cachedKeys
  const existing = (await run(
    `SELECT public_key, private_key FROM push_config WHERE id = 1`,
  )).rows[0]
  if (existing && typeof existing.public_key === 'string' &&
      typeof existing.private_key === 'string') {
    cachedKeys = {
      publicKey: existing.public_key,
      privateKey: existing.private_key,
      subject: env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT,
    }
    return cachedKeys
  }
  const generated = webpush.generateVAPIDKeys()
  await run(
    `INSERT INTO push_config (id, public_key, private_key) VALUES (1, $1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [generated.publicKey, generated.privateKey],
  )
  // Relê: se outra instância ganhou a corrida, usa-se o par dela.
  const stored = (await run(
    `SELECT public_key, private_key FROM push_config WHERE id = 1`,
  )).rows[0]
  cachedKeys = {
    publicKey: String(stored?.public_key ?? generated.publicKey),
    privateKey: String(stored?.private_key ?? generated.privateKey),
    subject: env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT,
  }
  return cachedKeys
}

// ---------------------------------------------------------------------------
// Eventos especiais a partir do diário (mesma classificação do cliente)
// ---------------------------------------------------------------------------

export interface DiaryLike {
  id: string
  category: string
  title: string
  text: string
}

export function classifyPushEvent(entry: DiaryLike): PushEventType | null {
  switch (entry.category) {
    case 'casamento': return 'casamento'
    case 'nascimento': return entry.title.startsWith('Nascimento') ? 'nascimento' : null
    case 'morte': return 'falecimento'
    case 'evolucao':
      if (/^Nova moradia construída/.test(entry.title)) return 'nova_casa'
      if (/^Novo negócio: abriu/.test(entry.title)) return 'nova_empresa'
      return null
    default: return null
  }
}

function diaryEntries(state: Record<string, unknown> | null | undefined): DiaryLike[] {
  if (!state || !Array.isArray(state.diary)) return []
  const out: DiaryLike[] = []
  for (const raw of state.diary) {
    if (!isRecord(raw)) continue
    if (typeof raw.id !== 'string' || typeof raw.category !== 'string' ||
        typeof raw.title !== 'string') continue
    out.push({
      id: raw.id, category: raw.category, title: raw.title,
      text: typeof raw.text === 'string' ? raw.text : '',
    })
  }
  return out
}

export interface PushPayload {
  title: string
  body: string
  tag: string
  url: string
  /** null = sempre (ex.: proposta de outra aldeia), respeita só o master. */
  type: PushEventType | null
  dedupeKey: string
}

export const PUSH_GROUP_THRESHOLD = 3
export const PUSH_MAX_PER_WINDOW = 4
export const PUSH_WINDOW_MINUTES = 15

/** Eventos novos (diário novo vs ids já conhecidos) -> payloads agrupados. */
export function planPushPayloads(
  knownDiaryIds: ReadonlySet<string> | null,
  newState: Record<string, unknown>,
  villageName: string,
): PushPayload[] {
  // Sem base de comparação (1.ª sincronização/migração): histórico não
  // notifica, senão a aldeia inteira chegava de uma vez ao telemóvel.
  if (!knownDiaryIds) return []
  const events = diaryEntries(newState)
    .filter((e) => !knownDiaryIds.has(e.id))
    .map((e) => ({ entry: e, type: classifyPushEvent(e) }))
    .filter((x): x is { entry: DiaryLike; type: PushEventType } => x.type !== null)
  if (events.length === 0) return []

  if (events.length > PUSH_GROUP_THRESHOLD) {
    const counts = new Map<PushEventType, number>()
    for (const e of events) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
    const parts = [...counts.entries()].map(([t, n]) => `${PUSH_ICONS[t]} ${n}`)
    const fingerprint = createHash('sha256')
      .update(events.map((e) => e.entry.id).sort().join(',')).digest('hex').slice(0, 24)
    return [{
      title: `🏘️ Novidades em ${villageName}`,
      body: `${events.length} eventos especiais: ${parts.join(' · ')}. Toca para ver o diário.`,
      tag: 'aldeia-viva-resumo',
      url: '/#diario',
      type: null,
      dedupeKey: `resumo:${fingerprint}`,
    }]
  }

  // Mesma tag das notificações locais: se o aparelho também mostrar a
  // local, o sistema substitui em vez de duplicar.
  return events.map(({ entry, type }) => ({
    title: `${PUSH_ICONS[type]} ${entry.title}`.slice(0, 160),
    body: entry.text.slice(0, 400),
    tag: `aldeia-viva-${entry.id}`,
    url: '/#diario',
    type,
    dedupeKey: `diario:${entry.id}`,
  }))
}

// ---------------------------------------------------------------------------
// Envio (anti-spam + dedupe + limpeza de subscrições mortas)
// ---------------------------------------------------------------------------

export type PushSender = (
  subscription: PushSubscriptionInput,
  payload: string,
  vapid: VapidKeys,
  tag: string,
) => Promise<void>

export const defaultPushSender: PushSender = async (subscription, payload, vapid, tag) => {
  await webpush.sendNotification(
    {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    },
    payload,
    {
      vapidDetails: {
        subject: vapid.subject,
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
      },
      TTL: 24 * 60 * 60,
      urgency: 'normal',
      // Topic colapsa notificações pendentes com a mesma tag no serviço push.
      topic: createHash('sha256').update(tag).digest('base64url').slice(0, 32),
    },
  )
}

export interface PushSendResult { sent: number; removed: number; skipped: number }

interface StoredSubscription extends PushSubscriptionInput {
  hash: string
  prefs: PushPrefs
}

async function loadSubscriptions(
  run: SqlRunner, villageId: string,
): Promise<StoredSubscription[]> {
  const { rows } = await run(
    `SELECT endpoint_hash, endpoint, p256dh, auth, prefs
       FROM push_subscriptions WHERE village_id = $1 LIMIT 20`,
    [villageId],
  )
  const out: StoredSubscription[] = []
  for (const row of rows) {
    const sub = parsePushSubscription({
      endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth },
    })
    if (!sub) continue
    out.push({
      ...sub,
      hash: String(row.endpoint_hash ?? endpointHash(sub.endpoint)),
      prefs: parsePushPrefs(row.prefs),
    })
  }
  return out
}

/**
 * Envia payloads às subscrições da aldeia.
 * Anti-spam: máx. PUSH_MAX_PER_WINDOW payloads por aldeia em
 * PUSH_WINDOW_MINUTES (registo em push_log, que também faz dedupe —
 * o mesmo evento nunca é enviado duas vezes, mesmo com syncs repetidos).
 */
export async function sendPushToVillage(
  run: SqlRunner,
  villageId: string,
  payloads: PushPayload[],
  deps: { sender?: PushSender; env?: EnvLike } = {},
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, removed: 0, skipped: 0 }
  if (payloads.length === 0) return result
  const subscriptions = await loadSubscriptions(run, villageId)
  if (subscriptions.length === 0) {
    result.skipped = payloads.length
    return result
  }

  const recent = (await run(
    `SELECT COUNT(*) AS n FROM push_log
      WHERE village_id = $1 AND sent_at > now() - ($2 || ' minutes')::interval`,
    [villageId, String(PUSH_WINDOW_MINUTES)],
  )).rows[0]
  let budget = Math.max(0, PUSH_MAX_PER_WINDOW - (Number(recent?.n ?? 0) || 0))

  const vapid = await ensureVapidKeys(run, deps.env)
  const sender = deps.sender ?? defaultPushSender

  for (const payload of payloads) {
    const targets = subscriptions.filter(
      (s) => s.prefs.enabled && (payload.type === null || s.prefs.types[payload.type]),
    )
    if (targets.length === 0) { result.skipped += 1; continue }
    if (budget <= 0) { result.skipped += 1; continue }
    // Dedupe atómico: só quem inserir o registo é que envia.
    const inserted = (await run(
      `INSERT INTO push_log (village_id, dedupe_key) VALUES ($1, $2)
       ON CONFLICT (village_id, dedupe_key) DO NOTHING RETURNING dedupe_key`,
      [villageId, payload.dedupeKey],
    )).rows
    if (inserted.length === 0) { result.skipped += 1; continue }
    budget -= 1

    const body = JSON.stringify({
      title: payload.title, body: payload.body, tag: payload.tag, url: payload.url,
    })
    for (const target of targets) {
      try {
        await sender(target, body, vapid, payload.tag)
        result.sent += 1
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode
        if (status === 404 || status === 410) {
          // Subscrição morta (app desinstalada/permissão revogada): limpar.
          await run(
            `DELETE FROM push_subscriptions WHERE endpoint_hash = $1`, [target.hash],
          ).catch(() => undefined)
          result.removed += 1
        }
        // Outros erros: fica para a próxima ronda; nunca rebenta o pedido.
      }
    }
  }
  // Poda do registo anti-spam/dedupe antigo (best-effort).
  await run(
    `DELETE FROM push_log WHERE village_id = $1 AND sent_at < now() - interval '30 days'`,
    [villageId],
  ).catch(() => undefined)
  return result
}

/** Best-effort: nunca lança (não pode partir o save/proposta que o chamou). */
export async function notifyVillageDiaryEvents(
  run: SqlRunner,
  villageId: string,
  villageName: string,
  knownDiaryIds: ReadonlySet<string> | null,
  newState: Record<string, unknown>,
  deps: { sender?: PushSender; env?: EnvLike } = {},
): Promise<PushSendResult> {
  try {
    const payloads = planPushPayloads(knownDiaryIds, newState, villageName)
    return await sendPushToVillage(run, villageId, payloads, deps)
  } catch {
    return { sent: 0, removed: 0, skipped: 0 }
  }
}

const EXCHANGE_TITLES: Record<string, { title: string; body: (from: string) => string }> = {
  comercio: {
    title: '🚂 Proposta de comércio',
    body: (from) => `${from} quer comerciar com a tua aldeia. Toca para ver.`,
  },
  migracao: {
    title: '🧳 Alguém quer mudar-se para a tua aldeia',
    body: (from) => `Um habitante de ${from} propõe-se a viver aí. Toca para ver.`,
  },
  ideia: {
    title: '💡 Uma ideia viajou até à tua aldeia',
    body: (from) => `Chegou uma ideia/rumor de ${from}. Toca para ver.`,
  },
}

/** Best-effort: proposta nova notifica a aldeia recetora (app fechada incluída). */
export async function notifyVillageExchange(
  run: SqlRunner,
  toVillageId: string,
  fromVillageName: string,
  kind: string,
  exchangeId: string,
  deps: { sender?: PushSender; env?: EnvLike } = {},
): Promise<PushSendResult> {
  try {
    const copy = EXCHANGE_TITLES[kind] ?? EXCHANGE_TITLES.ideia
    return await sendPushToVillage(run, toVillageId, [{
      title: copy.title,
      body: copy.body(fromVillageName.slice(0, 60) || 'Uma aldeia vizinha'),
      tag: `aldeia-viva-troca-${exchangeId}`,
      url: '/#diario',
      type: null,
      dedupeKey: `troca:${exchangeId}`,
    }], deps)
  } catch {
    return { sent: 0, removed: 0, skipped: 0 }
  }
}
