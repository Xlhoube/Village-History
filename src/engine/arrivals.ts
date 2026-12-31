// Registo de chegadas: quem chegou, quando, de onde e como.
// Cada residente guarda a sua chegada (ficha) e a crónica (diário)
// conta a mesma história. Saves antigos sem este registo são
// completados a partir das entradas do diário que já existiam
// (marcos preservados), sem inventar serviços que não existiam:
// colonos de uma aldeia em fundação chegam de carrinha/carro próprio
// pelo caminho — nunca de autocarro/comboio/barco que ainda não há.
import type { ArrivalKind, Resident, ResidentArrival, WorldState } from '../types/simulation'
import { generationLabelForTick } from './generations'

const ORIGINS = [
  'Vale Verde', 'Porto Claro', 'Serra Branca', 'Ribeira Alta',
  'Monte Azul', 'Vila do Rio', 'Pedra Clara', 'Campos do Sul', 'Baía Serena', 'Pinhal Novo',
]

const COLONIST_REASONS = [
  'souberam que a aldeia nova precisava de mãos e quiseram ajudar a fundá-la',
  'procuravam uma vida mais calma, com casa e terra para recomeçar',
  'vieram pelo trabalho e pela promessa de uma aldeia a nascer',
  'quiseram criar os filhos longe da cidade e perto da comunidade',
]

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Origem estável para uma chave (casal/família partilha a mesma). */
export function originFor(state: WorldState, key: string): string {
  const pool = ORIGINS.filter((o) => normalize(o) !== normalize(state.villageName))
  return pool[hash(`${state.villageName}|${key}`) % pool.length]
}

export function reasonFor(state: WorldState, key: string): string {
  return COLONIST_REASONS[hash(`razao|${state.villageName}|${key}`) % COLONIST_REASONS.length]
}

/**
 * Como chegaram, só com meios que já existem na aldeia nesse momento.
 * Sem estrada/autocarro, estação ou cais, chegam a pé ou de carroça pelo caminho de terra.
 */
export function transportFor(state: WorldState, key: string): string {
  const hasRoad =
    state.services.some((s) => s.id === 'srv_autocarro' && !s.permanentlyClosed) ||
    state.locations.some((l) => l.id === 'paragem_autocarro')
  const options: string[] = hasRoad
    ? [
        'de autocarro, com as malas da mudança',
        'de carrinha carregada de móveis e ferramentas, pela estrada da aldeia',
      ]
    : [
        'a pé pelos trilhos, com as malas e ferramentas da mudança',
        'de carroça pelo caminho de terra, carregada de móveis e ferramentas',
      ]
  if (state.locations.some((l) => l.id === 'estacao_comboio')) {
    options.push('de comboio, apeando-se na estação da aldeia com as malas')
  }
  if (state.locations.some((l) => l.id === 'cais' && l.type === 'cais')) {
    options.push('de barco de passageiros, desembarcando no cais com as malas')
  }
  return options[hash(`transporte|${state.villageName}|${key}`) % options.length]
}

/** Data do calendário simulado correspondente a um tick. */
export function calendarForTick(state: WorldState, tick: number) {
  const diffHours = state.clock.totalTicks - tick
  const d = new Date(Date.UTC(state.clock.year, state.clock.month - 1, state.clock.day, state.clock.hour) - diffHours * 3600000)
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1,
    day: d.getUTCDate(), hour: d.getUTCHours(),
  }
}

export function makeArrival(
  state: WorldState,
  input: { kind: ArrivalKind; origin: string; transport: string; reason: string; companionNames?: string[]; homeName?: string; tick?: number },
): ResidentArrival {
  const tick = input.tick ?? state.clock.totalTicks
  return { tick, ...calendarForTick(state, tick), ...input }
}

/** «1ª Gen, dia 3 ano 1 · 03/06/2026 às 09:00» */
export function arrivalWhenLabel(arrival: ResidentArrival): string {
  const dd = String(arrival.day).padStart(2, '0')
  const mm = String(arrival.month).padStart(2, '0')
  const hh = String(arrival.hour).padStart(2, '0')
  return `${generationLabelForTick(arrival.tick)} · ${dd}/${mm}/${arrival.year} às ${hh}:00`
}

export const ARRIVAL_KIND_LABEL: Record<ArrivalKind, string> = {
  fundador: 'Casais fundadores',
  colono: 'Chegou como colono/a',
  nascimento: 'Nasceu na aldeia',
  visitante: 'Chegou como visitante e ficou',
  migracao: 'Veio de outra aldeia da rede',
  mudanca: 'Mudou-se para a aldeia',
  habitante_inicial: 'Já cá vivia no início da crónica',
}

const FOUNDER_IDS = new Set(['res_1', 'res_2', 'res_4', 'res_5'])

function founderArrival(state: WorldState, r: Resident): ResidentArrival {
  const partner = r.partnerId ? state.residents.find((x) => x.id === r.partnerId) : undefined
  const key = `fundadores|${r.homeId}`
  const home = state.locations.find((l) => l.id === r.homeId)
  return makeArrival(state, {
    kind: 'fundador', tick: 0,
    origin: originFor(state, key),
    transport: 'de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra',
    reason: `vieram fundar ${state.villageName} do zero — praça, duas casas e nenhum serviço ainda`,
    companionNames: partner ? [partner.name] : [],
    homeName: home?.name,
  })
}

/**
 * Completa o registo de chegada de quem ainda não o tem (saves
 * antigos), a partir do diário. Idempotente: quem já tem registo
 * fica como está, e o diário só ganha a frase de origem uma vez.
 */
export function ensureResidentArrivals(state: WorldState): number {
  let filled = 0
  const founding = Boolean(state.villageProfile?.founding)
  const hasActiveSchool = state.services.some((s) => s.type === 'escola' && !s.permanentlyClosed)
  const diaryAsc = [...(state.diary ?? [])].sort((a, b) => a.tick - b.tick)
  const byId = new Map(state.residents.map((r) => [r.id, r]))

  for (const r of state.residents) {
    // Repara crianças nascidas na aldeia que herdaram incorretamente a chegada de carrinha dos pais.
    if (
      r.arrival &&
      r.arrival.kind === 'colono' &&
      !FOUNDER_IDS.has(r.id) &&
      r.parentIds.length > 0 &&
      r.birthYear >= r.arrival.year
    ) {
      const birthParents = r.parentIds.map((id) => byId.get(id)).filter((p): p is Resident => Boolean(p))
      const tick = Math.max(0, state.clock.totalTicks - r.age * 365 * 24)
      r.arrival = makeArrival(state, {
        kind: 'nascimento', tick, origin: state.villageName,
        transport: 'nasceu na aldeia', reason: 'filho/a da terra, nascido/a cá',
        companionNames: birthParents.map((p) => p.name),
      })
      filled++
    }
    // Sem escola ativa, crianças abaixo dos 13 anos sem local de trabalho não devem aparecer como "Estudante".
    if (!hasActiveSchool && r.alive && r.age < 13 && !r.workplaceServiceId && r.profession === 'Estudante') {
      r.profession = 'Criança'
    }
    if (r.arrival) continue
    if (founding && FOUNDER_IDS.has(r.id)) {
      r.arrival = founderArrival(state, r); filled++; continue
    }
    const entry = diaryAsc.find((d) => d.residentIds.includes(r.id) && (
      d.title.startsWith('Novos colonos') ||
      d.title.startsWith('Nascimento de') ||
      d.title.endsWith('ficou para sempre') ||
      d.title.startsWith('Novo habitante:') ||
      d.title.includes(' chegou a ')
    ))
    if (entry) {
      const companions = entry.residentIds.filter((id) => id !== r.id)
        .map((id) => byId.get(id)?.name).filter((n): n is string => Boolean(n))
      const home = state.locations.find((l) => l.id === r.homeId)
      if (entry.title.startsWith('Novos colonos')) {
        const origin = originFor(state, entry.id)
        const transport = 'de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra'
        r.arrival = makeArrival(state, {
          kind: 'colono', tick: entry.tick, origin, transport,
          reason: reasonFor(state, entry.id), companionNames: companions, homeName: home?.name,
        })
        if (!entry.text.includes('Vieram de ')) {
          entry.text += ` Vieram de ${origin}, ${transport} — ${reasonFor(state, entry.id)}.`
        }
      } else if (entry.title.startsWith('Nascimento de')) {
        r.arrival = makeArrival(state, {
          kind: 'nascimento', tick: entry.tick, origin: state.villageName,
          transport: 'nasceu na aldeia', reason: 'filho/a da terra, nascido/a cá',
          companionNames: companions, homeName: home?.name,
        })
      } else if (entry.title.endsWith('ficou para sempre')) {
        const origin = /viera de ([^,]+)/.exec(entry.text)?.[1] ?? originFor(state, entry.id)
        r.arrival = makeArrival(state, {
          kind: 'visitante', tick: entry.tick, origin,
          transport: 'chegou como visitante e decidiu ficar',
          reason: 'apaixonou-se pela aldeia e tornou-se residente',
          companionNames: companions, homeName: home?.name,
        })
      } else if (entry.title.startsWith('Novo habitante:')) {
        const origin = /vindo de ([^ ]+(?: [^ ]+)*?) (?:de|no|na) /.exec(entry.text)?.[1]
          ?? /de ([^.]+)\./.exec(entry.text)?.[1] ?? originFor(state, entry.id)
        r.arrival = makeArrival(state, {
          kind: 'migracao', tick: entry.tick, origin,
          transport: 'veio de outra aldeia da rede',
          reason: 'em busca de vida nova', companionNames: companions, homeName: home?.name,
        })
      } else {
        const origin = originFor(state, entry.id)
        r.arrival = makeArrival(state, {
          kind: 'mudanca', tick: entry.tick, origin,
          transport: transportFor(state, entry.id),
          reason: 'mudou-se para a aldeia', companionNames: companions, homeName: home?.name,
        })
        if (!entry.text.includes('Veio de ')) {
          entry.text += ` Veio de ${origin}, ${r.arrival.transport}.`
        }
      }
      filled++; continue
    }
    // Criança que chegou com os pais colonos (só se já tinha nascido antes da chegada dos pais).
    const parents = r.parentIds.map((id) => byId.get(id)).filter((p): p is Resident => Boolean(p))
    const parentArrival = parents.find((p) => p.arrival?.kind === 'colono')?.arrival
    if (parentArrival && r.age < 18 && r.birthYear < parentArrival.year) {
      r.arrival = {
        ...parentArrival,
        companionNames: parents.map((p) => p.name),
        reason: 'veio com os pais, ainda criança',
      }
      filled++; continue
    }
    if (parents.length && r.age < 18) {
      const tick = Math.max(0, state.clock.totalTicks - r.age * 365 * 24)
      r.arrival = makeArrival(state, {
        kind: 'nascimento', tick, origin: state.villageName,
        transport: 'nasceu na aldeia', reason: 'filho/a da terra, nascido/a cá',
        companionNames: parents.map((p) => p.name),
      })
      filled++; continue
    }
    r.arrival = makeArrival(state, {
      kind: 'habitante_inicial', tick: 0, origin: state.villageName,
      transport: 'já cá vivia quando a crónica começou',
      reason: 'habitante da aldeia desde o início do registo',
    })
    filled++
  }

  // A entrada da fundação passa a dizer de onde vieram os fundadores.
  if (founding) {
    const start = diaryAsc.find((d) => d.title.startsWith('Início da crónica'))
    if (start && !start.text.includes('Chegaram de ')) {
      const couples = [...new Map(state.residents
        .filter((r) => FOUNDER_IDS.has(r.id) && r.arrival)
        .map((r) => [r.homeId, r])).values()]
      if (couples.length) {
        start.text += ' Chegaram ' + couples.map((r) => {
          const partner = r.partnerId ? byId.get(r.partnerId) : undefined
          return `${r.firstName}${partner ? ` e ${partner.firstName}` : ''} de ${r.arrival!.origin}`
        }).join(' e ') + ', de carrinha própria pelo caminho de terra, com móveis e ferramentas.'
      }
    }
  }
  return filled
}
