// Balões de conversa e de pensamento no mapa — só com zoom aproximado.
//
// Com a aldeia inteira à vista (zoom out) não se vê balão nenhum: seria
// ruído ilegível. Ao aproximar (pinça, roda, duplo toque ou seguir um
// habitante), os balões aparecem suavemente sobre quem está cá fora:
// primeiro as conversas ativas (linha a linha, quem fala de cada vez),
// depois pensamentos de quem está perto do centro da vista, derivados
// do estado real da pessoa (reflexão recente, necessidades, ânimo,
// tempo, ação atual). Quem está dentro de um edifício nunca tem balão.

import type { Resident, WorldState } from '../../types/simulation'

export type MapBubbleKind = 'conversa' | 'pensamento'

export interface MapBubble {
  id: string
  personId: string
  kind: MapBubbleKind
  /** Nome de quem fala/pensa (primeiro nome). */
  name: string
  text: string
}

/**
 * Opacidade dos balões conforme o zoom relativo ao enquadramento da
 * aldeia inteira (1 = zoom out total). Abaixo de ~1,3× nada; a partir
 * de ~1,7× (duplo toque é 1,9×) balões bem visíveis. Transição suave
 * para não piscarem ao fazer pinça.
 */
export function bubbleVisibilityForZoom(zoomRatio: number): number {
  if (!Number.isFinite(zoomRatio) || zoomRatio <= 1.28) return 0
  if (zoomRatio >= 1.72) return 1
  const t = (zoomRatio - 1.28) / (1.72 - 1.28)
  return t * t * (3 - 2 * t) // smoothstep
}

const hashText = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Pensamento curto e coerente com o estado real do habitante. */
export function thoughtTextForResident(world: WorldState, r: Resident, nowMs: number): string {
  const bucket = Math.floor(nowMs / 12000)
  const pick = (options: string[]) => options[hashText(`${r.id}|${bucket}`) % options.length]

  // Reflexão recente é o pensamento mais verdadeiro que temos.
  const reflection = r.reflections?.[0]
  if (reflection && world.clock.totalTicks - reflection.tick <= 24 * 7 && reflection.text.trim()) {
    return reflection.text.trim()
  }
  if (r.isSick) return pick(['Não me sinto nada bem hoje…', 'Preciso de descansar e de um chá quente.'])
  if (r.pregnancy) return pick(['Um bebé a caminho… que alegria e que nervos.', 'Já imagino a cara do nosso bebé.'])
  const n = r.needs
  if (n.fome < 32) return pick(['Estou com uma fome…', 'Um pãozinho quente caía mesmo bem agora.'])
  if (n.sono < 30 || n.energia < 28) return pick(['Estou a cair de sono.', 'Hoje o corpo pede cama cedo.'])
  if (n.socializacao < 30) return pick(['Apetece-me conversar com alguém.', 'Há dias em que a aldeia parece vazia.'])
  if (n.dinheiro < 25) return pick(['Tenho de apertar o cinto este mês.', 'As contas não esperam por ninguém…'])
  if (world.weather.condition === 'chuva' || world.weather.condition === 'temporal') {
    return pick(['Com esta chuva, só apetece ficar por casa.', 'A chuva faz a aldeia cheirar a terra molhada.'])
  }
  if (r.mood > 38) return pick(['Hoje sinto-me capaz de tudo.', 'Que bom é viver aqui.', 'Há dias em que tudo corre bem.'])
  if (r.mood < -28) return pick(['Dia difícil… um passo de cada vez.', 'Preciso de mar, silêncio e tempo.'])
  const action = r.currentAction?.trim()
  if (action && !/^a caminho/i.test(action)) {
    return pick([`${action} — e a vida segue.`, 'Um dia de cada vez, como sempre.'])
  }
  return pick([
    'A aldeia está calma hoje.',
    'Quem me dera um café agora.',
    'O mar estava bonito de manhã.',
    'Há sempre qualquer coisa a acontecer por aqui.',
  ])
}

export interface MapBubblesOptions {
  /** Pessoas visíveis no mapa (cá fora, acordadas), por ordem de
   *  proximidade ao centro da vista / foco — a primeira é a mais perto. */
  visibleIds: string[]
  /** Habitante selecionado/seguido: tem prioridade para balão. */
  focusId?: string | null
  max?: number
  nowMs: number
}

/**
 * Escolhe até `max` balões: conversas ativas primeiro (a linha roda a
 * cada ~4,5 s entre quem fala), pensamentos a preencher o resto.
 * À noite não há balões — a aldeia dorme.
 */
export function mapBubbles(world: WorldState, opts: MapBubblesOptions): MapBubble[] {
  const max = opts.max ?? 3
  if (max <= 0) return []
  if (world.clock.hour >= 22 || world.clock.hour < 6) return []
  const visible = new Set(opts.visibleIds)
  const priority = new Map(opts.visibleIds.map((id, i) => [id, i]))
  const rank = (id: string) => (id === opts.focusId ? -1 : priority.get(id) ?? 999)

  const bubbles: MapBubble[] = []
  const busy = new Set<string>()

  const dialogues = [...(world.activeDialogues ?? [])]
    .filter((d) => visible.has(d.speakerId) && visible.has(d.listenerId) && d.lines.length > 0)
    .sort((a, b) => Math.min(rank(a.speakerId), rank(a.listenerId)) - Math.min(rank(b.speakerId), rank(b.listenerId)))
  for (const d of dialogues) {
    if (bubbles.length >= max) break
    if (busy.has(d.speakerId) || busy.has(d.listenerId)) continue
    const lineIdx = Math.floor(opts.nowMs / 4500 + hashText(d.id) % 7) % d.lines.length
    const line = d.lines[lineIdx]
    const speakerId = visible.has(line.speakerId) ? line.speakerId : d.speakerId
    const name = speakerId === d.speakerId ? d.speakerName : d.listenerName
    const text = line.text.trim()
    if (!text) continue
    bubbles.push({ id: `${d.id}:${lineIdx}`, personId: speakerId, kind: 'conversa', name, text })
    busy.add(d.speakerId)
    busy.add(d.listenerId)
  }

  if (bubbles.length < max) {
    const thinkers = world.residents
      .filter((r) => r.alive && !r.emigrated && r.statusIcon !== 'sleeping'
        && r.lifeStage !== 'bebe' && visible.has(r.id) && !busy.has(r.id))
      .sort((a, b) => rank(a.id) - rank(b.id))
    for (const r of thinkers) {
      if (bubbles.length >= max) break
      bubbles.push({
        id: `pensamento:${r.id}:${Math.floor(opts.nowMs / 12000)}`,
        personId: r.id,
        kind: 'pensamento',
        name: r.firstName,
        text: thoughtTextForResident(world, r, opts.nowMs),
      })
    }
  }
  return bubbles
}
