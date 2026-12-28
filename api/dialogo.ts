// Aldeia Viva v4 — POST /api/dialogo (+ GET de estado)
//
// POST: contexto { speakers: [{name, age, profession, personality, mood} x2],
//   location, hour, weather, relationship, topic, memories[], news[] }
//   -> { ok, source: 'gemini'|'openrouter'|'fallback',
//        lines: [{speaker, text}],
//        consequence: {relationshipDelta, rumor, promise, invite} }
//   Em fallback: ok:false, lines:[] — o frontend usa os templates atuais.
// GET: estado { configured, providers, usedToday, budgets, ... } sem segredos.

import {
  brainStatus,
  buildDialoguePrompt,
  callBrain,
  extractJson,
  getBrainConfig,
  guardPost,
  isRequestAllowed,
  normalizeDialogueContext,
  normalizeLang,
  readJsonBody,
  sendJson,
  validateDialogue,
  type AiDialogueConsequence,
  type ApiRequest,
  type ApiResponse,
} from './_brain.js'

const EMPTY_CONSEQUENCE: AiDialogueConsequence = {
  relationshipDelta: 0,
  rumor: null,
  promise: null,
  invite: null,
}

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
    sendJson(res, 400, { ok: false, source: 'fallback', error: 'invalid_json' })
    return
  }

  const context = normalizeDialogueContext(body)
  if (context === null) {
    sendJson(res, 400, { ok: false, source: 'fallback', error: 'invalid_context' })
    return
  }

  const names: [string, string] = [context.speakers[0].name, context.speakers[1].name]
  const lang = normalizeLang(body.lang)
  const prompt = buildDialoguePrompt(context, lang)
  const result = await callBrain(prompt, {
    priority: 'dialogo',
    json: true,
    maxTokens: 600,
    temperature: 0.85,
    validate: (text) => validateDialogue(extractJson(text), names) !== null,
  })

  const dialogue = result.text ? validateDialogue(extractJson(result.text), names) : null
  if (dialogue === null) {
    // Sem IA disponível (sem chave / orçamento / erro): templates no frontend.
    sendJson(res, 200, { ok: false, source: 'fallback', lines: [], consequence: EMPTY_CONSEQUENCE })
    return
  }

  sendJson(res, 200, {
    ok: true,
    source: result.source,
    lines: dialogue.lines,
    consequence: dialogue.consequence,
  })
}
