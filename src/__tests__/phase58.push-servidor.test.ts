// Push de servidor (Web Push VAPID): validação, chaves geradas/persistidas,
// payloads do diário, dedupe/anti-spam, toggles, limpeza e handler.
import { describe, expect, it, beforeEach } from 'vitest'
import config from '../components/ConfigModal.tsx?raw'
import app from '../App.tsx?raw'
import sw from '../../public/sw.js?raw'
import { hashToken, __resetSchemaForTests, type SqlRunner } from '../../api/_db'
import {
  __resetVapidCacheForTests, ensureVapidKeys, isAllowedPushEndpoint,
  notifyVillageDiaryEvents, notifyVillageExchange, parsePushSubscription,
  planPushPayloads, sendPushToVillage, vapidFromEnv, type PushSender,
} from '../../api/_push'
import { handlePush } from '../../api/push'
import type { ApiRequest, ApiResponse } from '../../api/_brain'

const TOKEN = 'segredo_abcdefghijklmnopqrstuvwx'
const SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: {
    p256dh: 'BExampleKey_abcdefghijklmnopqrstuvwxyz0123456789ABCD',
    auth: 'authSecret_123456',
  },
}

function fakeRes() {
  const out: { status: number; body: unknown } = { status: 0, body: null }
  const res: ApiResponse = {
    status(code) { out.status = code; return res },
    json(body) { out.body = body },
    setHeader() { /* noop */ },
  }
  return { res, out }
}

function req(partial: Partial<ApiRequest> & { url?: string }): ApiRequest {
  return {
    method: 'GET',
    headers: { origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app' },
    ...partial,
  } as ApiRequest
}

/** SQL simulado: aldeia+token, push_config, subscrições e registo. */
function fakeDb() {
  const state = {
    config: null as { public_key: string; private_key: string } | null,
    subs: new Map<string, Record<string, unknown>>(),
    log: new Map<string, number>(), // dedupe_key -> sent_at ms
  }
  const run: SqlRunner = async (query, params = []) => {
    const q = query.replace(/\s+/g, ' ')
    if (q.startsWith('CREATE') || q.startsWith('ALTER')) return { rows: [] }
    if (q.includes('FROM aldeias a JOIN utilizadores')) {
      return params[0] === 'aldeia_teste'
        ? { rows: [{ name: 'Valadares', owner_id: 'utilizador_teste', token_hash: hashToken(TOKEN) }] }
        : { rows: [] }
    }
    if (q.startsWith('SELECT public_key, private_key FROM push_config')) {
      return { rows: state.config ? [state.config] : [] }
    }
    if (q.startsWith('INSERT INTO push_config')) {
      if (!state.config) {
        state.config = { public_key: String(params[0]), private_key: String(params[1]) }
      }
      return { rows: [] }
    }
    if (q.startsWith('INSERT INTO push_subscriptions')) {
      const [hash, village_id, user_id, endpoint, p256dh, auth, prefs] = params
      state.subs.set(String(hash), {
        endpoint_hash: hash, village_id, user_id, endpoint, p256dh, auth,
        prefs: JSON.parse(String(prefs)),
      })
      return { rows: [] }
    }
    if (q.includes('FROM push_subscriptions WHERE village_id')) {
      return { rows: [...state.subs.values()].filter((s) => s.village_id === params[0]) }
    }
    if (q.startsWith('DELETE FROM push_subscriptions WHERE endpoint_hash')) {
      state.subs.delete(String(params[0]))
      return { rows: [] }
    }
    if (q.startsWith('UPDATE push_subscriptions')) {
      const sub = state.subs.get(String(params[0]))
      if (sub) sub.prefs = JSON.parse(String(params[2]))
      return { rows: [] }
    }
    if (q.includes('COUNT(*) AS n FROM push_log')) {
      const since = Date.now() - 15 * 60 * 1000
      const n = [...state.log.entries()]
        .filter(([k, at]) => k.startsWith(`${params[0]}|`) && at > since).length
      return { rows: [{ n }] }
    }
    if (q.startsWith('INSERT INTO push_log')) {
      const key = `${params[0]}|${params[1]}`
      if (state.log.has(key)) return { rows: [] }
      state.log.set(key, Date.now())
      return { rows: [{ dedupe_key: params[1] }] }
    }
    if (q.startsWith('DELETE FROM push_log')) return { rows: [] }
    throw new Error(`query inesperada: ${q.slice(0, 80)}`)
  }
  return { run, state }
}

const diaryState = (entries: Record<string, unknown>[]) => ({
  villageName: 'Valadares', diary: entries,
})
const wedding = {
  id: 'dia_cas1', category: 'casamento',
  title: 'Casamento de Rosa e Zé Manel', text: 'Casaram na praça.',
}

describe('phase58 push de servidor (app fechada)', () => {
  beforeEach(() => {
    __resetSchemaForTests()
    __resetVapidCacheForTests()
  })

  it('endpoint só de serviços push conhecidos (anti-SSRF)', () => {
    expect(isAllowedPushEndpoint(SUB.endpoint)).toBe(true)
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true)
    expect(isAllowedPushEndpoint('https://web.push.apple.com/Q123')).toBe(true)
    expect(isAllowedPushEndpoint('https://169.254.169.254/latest/meta-data')).toBe(false)
    expect(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/x')).toBe(false)
    expect(parsePushSubscription(SUB)).not.toBeNull()
    expect(parsePushSubscription({ ...SUB, endpoint: 'https://evil.example.com/x' })).toBeNull()
    expect(parsePushSubscription({ endpoint: SUB.endpoint, keys: {} })).toBeNull()
  })

  it('VAPID: env manda; sem env gera uma vez e persiste na Neon', async () => {
    const db = fakeDb()
    expect(vapidFromEnv({})).toBeNull()
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: 'abc' })).toBeNull() // par incompleto
    const first = await ensureVapidKeys(db.run, {})
    expect(first.publicKey.length).toBeGreaterThan(40)
    expect(db.state.config?.public_key).toBe(first.publicKey)
    __resetVapidCacheForTests()
    const second = await ensureVapidKeys(db.run, {})
    expect(second.publicKey).toBe(first.publicKey) // mesmo par, sem rodar
    const fromEnv = await ensureVapidKeys(db.run, {
      VAPID_PUBLIC_KEY: 'publica_env_123', VAPID_PRIVATE_KEY: 'privada_env_123',
    })
    expect(fromEnv.publicKey).toBe('publica_env_123')
  })

  it('payloads: 1.ª sincronização não notifica; eventos novos sim; rajada agrupa', () => {
    expect(planPushPayloads(null, diaryState([wedding]), 'Valadares')).toHaveLength(0)
    const one = planPushPayloads(new Set(['dia_old']), diaryState([wedding]), 'Valadares')
    expect(one).toHaveLength(1)
    expect(one[0].title).toContain('💍')
    expect(one[0].tag).toBe('aldeia-viva-dia_cas1') // mesma tag da local
    const many = Array.from({ length: 6 }, (_, i) => ({ ...wedding, id: `dia_${i}` }))
    const grouped = planPushPayloads(new Set(), diaryState(many), 'Valadares')
    expect(grouped).toHaveLength(1)
    expect(grouped[0].body).toContain('6 eventos especiais')
  })

  it('envio: dedupe, toggles por tipo, anti-spam e limpeza de subscrição morta', async () => {
    const db = fakeDb()
    const sent: string[] = []
    const sender: PushSender = async (_sub, payload) => { sent.push(payload) }
    // Subscreve com falecimentos desligados
    let { res, out } = fakeRes()
    await handlePush(req({
      method: 'POST',
      body: {
        action: 'subscribe', villageId: 'aldeia_teste', token: TOKEN,
        subscription: SUB,
        prefs: { enabled: true, types: { falecimento: false } },
      },
    }), res, db.run, { sender })
    expect(out.status).toBe(200)
    expect(JSON.stringify(out.body)).not.toContain(db.state.config?.private_key ?? 'nada')

    const death = {
      id: 'dia_morte1', category: 'morte', title: 'Faleceu o Zé', text: 'Luto.',
    }
    const first = await notifyVillageDiaryEvents(
      db.run, 'aldeia_teste', 'Valadares', new Set(), diaryState([wedding, death]),
      { sender, env: {} },
    )
    expect(first.sent).toBe(1) // casamento sim, falecimento desligado
    // Sync repetido com o mesmo diário: dedupe, nada outra vez
    const again = await notifyVillageDiaryEvents(
      db.run, 'aldeia_teste', 'Valadares', new Set(), diaryState([wedding]),
      { sender, env: {} },
    )
    expect(again.sent).toBe(0)
    expect(sent).toHaveLength(1)

    // Proposta de outra aldeia notifica a recetora
    const troca = await notifyVillageExchange(
      db.run, 'aldeia_teste', 'Alto da Serra', 'comercio', 'troca_1', { sender, env: {} },
    )
    expect(troca.sent).toBe(1)

    // Anti-spam: encher a janela (4) bloqueia o resto
    for (let i = 0; i < 5; i++) {
      await sendPushToVillage(db.run, 'aldeia_teste', [{
        title: 'x', body: 'y', tag: `t${i}`, url: '/#diario',
        type: null, dedupeKey: `extra:${i}`,
      }], { sender, env: {} })
    }
    expect(sent.length).toBeLessThanOrEqual(4)

    // Subscrição morta (410) é removida
    const deadSender: PushSender = async () => {
      throw Object.assign(new Error('gone'), { statusCode: 410 })
    }
    db.state.log.clear()
    const cleaned = await sendPushToVillage(db.run, 'aldeia_teste', [{
      title: 'x', body: 'y', tag: 'tz', url: '/#diario',
      type: null, dedupeKey: 'extra:z',
    }], { sender: deadSender, env: {} })
    expect(cleaned.removed).toBe(1)
    expect(db.state.subs.size).toBe(0)
  })

  it('handler: token errado não subscreve; GET devolve só a chave pública; teste envia', async () => {
    const db = fakeDb()
    const sender: PushSender = async () => undefined

    let { res, out } = fakeRes()
    await handlePush(req({
      method: 'POST',
      body: {
        action: 'subscribe', villageId: 'aldeia_teste',
        token: 'segredo_errado1234567890abcd', subscription: SUB, prefs: {},
      },
    }), res, db.run, { sender })
    expect(out.status).toBe(403)
    expect(db.state.subs.size).toBe(0)

    ;({ res, out } = fakeRes())
    await handlePush(req({ method: 'GET' }), res, db.run, { sender })
    expect(out.status).toBe(200)
    const body = out.body as { configured: boolean; publicKey: string }
    expect(body.configured).toBe(true)
    expect(body.publicKey).toBe(db.state.config?.public_key)
    expect(JSON.stringify(body)).not.toContain(db.state.config?.private_key ?? 'nada')

    ;({ res, out } = fakeRes())
    await handlePush(req({
      method: 'POST',
      body: { action: 'subscribe', villageId: 'aldeia_teste', token: TOKEN, subscription: SUB, prefs: {} },
    }), res, db.run, { sender })
    expect(out.status).toBe(200)

    ;({ res, out } = fakeRes())
    await handlePush(req({
      method: 'POST',
      body: { action: 'teste', villageId: 'aldeia_teste', token: TOKEN },
    }), res, db.run, { sender })
    expect((out.body as { sent: number }).sent).toBe(1)

    ;({ res, out } = fakeRes())
    await handlePush(req({
      method: 'POST',
      body: {
        action: 'unsubscribe', villageId: 'aldeia_teste', token: TOKEN,
        endpoint: SUB.endpoint,
      },
    }), res, db.run, { sender })
    expect(out.status).toBe(200)
    expect(db.state.subs.size).toBe(0)

    // Sem Neon: configured:false, fallback local
    ;({ res, out } = fakeRes())
    await handlePush(req({ method: 'GET' }), res, null, { sender })
    expect((out.body as { configured: boolean }).configured).toBe(false)
  })

  it('permissão só nas Definições; SW trata push e clique', () => {
    expect(config).toContain('requestNotificationPermission')
    expect(config).toContain('ensurePushSubscription')
    expect(config).toContain('app totalmente fechada')
    expect(app).not.toContain('requestPermission')
    expect(sw).toContain("addEventListener('push'")
    expect(sw).toContain('pushsubscriptionchange')
    expect(sw).toContain('notificationclick')
  })
})
