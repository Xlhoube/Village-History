// Aldeia Viva v4 — POST /api/texto
//
// POST: { kind: 'jornal'|'resumo'|'reflexao', facts?: string[], context?: string }
//   -> { ok, source: 'gemini'|'openrouter'|'fallback', text: string|null }
//   Em fallback: ok:false, text:null — o frontend usa os templates atuais.
// GET: mesmo estado de /api/dialogo (sem segredos), por simetria.

import {
  brainStatus,
  buildTextPrompt,
  callBrain,
  cleanString,
  cleanStringArray,
  getBrainConfig,
  guardPost,
  isRequestAllowed,
  isAiTextKind,
  normalizeLang,
  normalizeVillageContext,
  readJsonBody,
  sendJson,
  validateAiText,
  type ApiRequest,
  type ApiResponse,
} from './_brain.js'

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const config = getBrainConfig()

  if (req.method === 'GET') {
    if (!isRequestAllowed(req, config)) {
      sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
      return
    }
    sendJson(res, 200, brainStatus())
    return
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, source: 'fallback', error: 'method_not_allowed' })
    return
  }
  if (!guardPost(req, res, config)) return

  const body = readJsonBody(req, config.maxBodyBytes)
  if (body === null) {
    sendJson(res, 400, { ok: false, source: 'fallback', text: null, error: 'invalid_json' })
    return
  }

  const kind = body.kind
  if (!isAiTextKind(kind)) {
    sendJson(res, 400, { ok: false, source: 'fallback', text: null, error: 'invalid_kind' })
    return
  }

  const facts = cleanStringArray(body.facts, 30, 300)
  const context =
    cleanString(body.context, 2000) ??
    (body.context && typeof body.context === 'object'
      ? JSON.stringify(body.context).slice(0, 2000)
      : null)
  if (facts.length === 0 && context === null) {
    sendJson(res, 400, { ok: false, source: 'fallback', text: null, error: 'missing_facts' })
    return
  }

  const village = normalizeVillageContext(body.village ?? body.aldeia)
  const lang = normalizeLang(body.lang)
  const prompt = buildTextPrompt(kind, facts, context, village, lang)
  const result = await callBrain(prompt, {
    // Prioridade abaixo dos diálogos: jornal/resumo usam no máximo 75%
    // do orçamento, reflexões 90% (ver budgetFractionFor em _brain.ts).
    priority: kind,
    json: false,
    maxTokens: kind === 'jornal' ? 800 : 600,
    temperature: 0.7,
    validate: (text) => validateAiText(text, kind) !== null,
  })

  const text = result.text ? validateAiText(result.text, kind) : null
  if (text === null) {
    sendJson(res, 200, { ok: false, source: 'fallback', text: null, error: result.error ?? null })
    return
  }

  sendJson(res, 200, { ok: true, source: result.source, text })
}
