// Motor de Produção e Cadeias de Abastecimento — Aldeia Viva
// Centraliza receitas, dependências entre setores primário/transformação/comércio,
// deteção de gargalos e índice de autossuficiência produtiva da aldeia.

import type { Service, WorldState } from '../types/simulation'

export type ChainCategory = 'alimentacao' | 'saude' | 'textil' | 'construcao' | 'oficinas'

export type ChainStatus = 'ativa' | 'parada_sem_stock' | 'parada_sem_equipa' | 'em_falta'

export interface ProductionChainSpec {
  id: string
  name: string
  category: ChainCategory
  /** Serviço produtor (por `service.id` ou `service.type`) */
  producerMatch: { id?: string; type?: Service['type'] }
  /** Recursos de entrada necessários (vazio se for extração/setor primário) */
  inputs: string[]
  /** Recursos produzidos por este elo */
  outputs: string[]
  /** IDs/tipos de serviços que fornecem as matérias-primas (para sugerir abertura) */
  upstreamServiceIds: string[]
  /** Se é considerado essencial para o cálculo de autossuficiência base */
  essential: boolean
}

export interface SupplyBottleneck {
  id: string
  severity: 'alta' | 'media' | 'baixa'
  category: ChainCategory
  resource: string
  message: string
  /** Serviço sugerido para resolver o gargalo (ex: 'srv_quinta', 'srv_ervanaria') */
  suggestedServiceId?: string
}

export interface ChainStatusItem {
  id: string
  name: string
  category: ChainCategory
  status: ChainStatus
  /** Rácio médio de stock dos outputs (0 a 1), ou 0 se em falta */
  stockRatio: number
  missingInputs: string[]
}

export interface SupplyChainReport {
  chains: ChainStatusItem[]
  bottlenecks: SupplyBottleneck[]
  /** Percentagem de cadeias essenciais ativas (0–100) */
  selfSufficiencyPct: number
  activeChainsCount: number
  totalChainsCount: number
  /** Serviço prioritário recomendado para desbloquear o maior gargalo atual */
  recommendedNextServiceId: string | null
}

/** Catálogo único das cadeias produtivas da aldeia */
export const PRODUCTION_CHAINS: ProductionChainSpec[] = [
  {
    id: 'agricultura',
    name: 'Quinta Agrícola',
    category: 'alimentacao',
    producerMatch: { type: 'quinta' },
    inputs: [],
    outputs: ['farinha', 'vegetais', 'frutas'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'pecuaria',
    name: 'Quinta Pecuária',
    category: 'alimentacao',
    producerMatch: { type: 'pecuaria' },
    inputs: [],
    outputs: ['leite', 'ovos', 'la'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'pesca',
    name: 'Pesca Local',
    category: 'alimentacao',
    producerMatch: { type: 'pesca' },
    inputs: [],
    outputs: ['peixe'],
    upstreamServiceIds: [],
    essential: false,
  },
  {
    id: 'panificacao',
    name: 'Padaria',
    category: 'alimentacao',
    producerMatch: { type: 'padaria' },
    inputs: ['farinha'],
    outputs: ['pao'],
    upstreamServiceIds: ['srv_quinta'],
    essential: true,
  },
  {
    id: 'restauracao',
    name: 'Café e Refeições',
    category: 'alimentacao',
    producerMatch: { type: 'cafe' },
    inputs: ['vegetais'],
    outputs: ['refeicao'],
    upstreamServiceIds: ['srv_quinta'],
    essential: false,
  },
  {
    id: 'ervanaria',
    name: 'Ervanária',
    category: 'saude',
    producerMatch: { id: 'srv_ervanaria' },
    inputs: [],
    outputs: ['ervas_medicinais'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'farmacia',
    name: 'Farmácia',
    category: 'saude',
    producerMatch: { id: 'srv_farmacia' },
    inputs: ['ervas_medicinais'],
    outputs: ['medicamentos'],
    upstreamServiceIds: ['srv_ervanaria'],
    essential: true,
  },
  {
    id: 'tecelagem',
    name: 'Tear e Roupa de Lã',
    category: 'textil',
    producerMatch: { id: 'srv_tear' },
    inputs: ['la'],
    outputs: ['roupa_la'],
    upstreamServiceIds: ['srv_pecuaria'],
    essential: false,
  },
  {
    id: 'serraria',
    name: 'Serraria (Madeira)',
    category: 'construcao',
    producerMatch: { id: 'srv_serraria' },
    inputs: [],
    outputs: ['madeira'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'pedreira',
    name: 'Pedreira (Pedra)',
    category: 'construcao',
    producerMatch: { id: 'srv_pedreira' },
    inputs: [],
    outputs: ['pedra'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'mina_ferro',
    name: 'Prospeção de Ferro',
    category: 'construcao',
    producerMatch: { id: 'srv_mina_ferro' },
    inputs: [],
    outputs: ['ferro'],
    upstreamServiceIds: [],
    essential: true,
  },
  {
    id: 'construcao',
    name: 'Empresa de Construção',
    category: 'construcao',
    producerMatch: { id: 'srv_construcao' },
    inputs: ['madeira', 'pedra', 'ferro'],
    outputs: ['materiais_obra'],
    upstreamServiceIds: ['srv_serraria', 'srv_pedreira', 'srv_mina_ferro'],
    essential: false,
  },
  {
    id: 'carpintaria',
    name: 'Carpintaria (Móveis)',
    category: 'oficinas',
    producerMatch: { id: 'srv_carpintaria' },
    inputs: ['madeira'],
    outputs: ['moveis'],
    upstreamServiceIds: ['srv_serraria'],
    essential: false,
  },
  {
    id: 'serralharia',
    name: 'Serralharia (Ferramentas)',
    category: 'oficinas',
    producerMatch: { id: 'srv_serralharia' },
    inputs: ['ferro'],
    outputs: ['ferramentas'],
    upstreamServiceIds: ['srv_mina_ferro'],
    essential: false,
  },
]

function findMatchingService(state: WorldState, spec: ProductionChainSpec): Service | undefined {
  return state.services.find((s) => {
    if (s.permanentlyClosed) return false
    if (spec.producerMatch.id && s.id === spec.producerMatch.id) return true
    if (spec.producerMatch.type && s.type === spec.producerMatch.type) return true
    return false
  })
}

function getStockAcrossVillage(state: WorldState, resourceKey: string): { qty: number; max: number } {
  let qty = 0
  let max = 0
  for (const s of state.services) {
    if (s.permanentlyClosed) continue
    const item = s.stock?.[resourceKey]
    if (item) {
      qty += item.quantity
      max += item.maxQuantity
    }
  }
  return { qty, max }
}

/**
 * Avalia o estado de todas as cadeias produtivas da aldeia, deteta gargalos
 * reais de abastecimento e calcula a autossuficiência produtiva.
 */
export function getSupplyChainReport(state: WorldState): SupplyChainReport {
  const chains: ChainStatusItem[] = []
  const bottlenecks: SupplyBottleneck[] = []

  let essentialTotal = 0
  let essentialActive = 0
  let activeChainsCount = 0

  for (const spec of PRODUCTION_CHAINS) {
    if (spec.essential) essentialTotal++

    const service = findMatchingService(state, spec)
    if (!service) {
      chains.push({
        id: spec.id,
        name: spec.name,
        category: spec.category,
        status: 'em_falta',
        stockRatio: 0,
        missingInputs: [],
      })
      continue
    }

    // Verificar se existem entradas em falta na aldeia
    const missingInputs: string[] = []
    for (const input of spec.inputs) {
      const ownQty = service.stock?.[input]?.quantity ?? 0
      const villageQty = getStockAcrossVillage(state, input).qty
      if (ownQty <= 0 && villageQty <= 0) {
        missingInputs.push(input)
      }
    }

    // Calcular rácio de stock dos outputs deste serviço
    let ratioSum = 0
    let ratioCount = 0
    for (const out of spec.outputs) {
      const item = service.stock?.[out]
      if (item && item.maxQuantity > 0) {
        ratioSum += item.quantity / item.maxQuantity
        ratioCount++
      }
    }
    const stockRatio = ratioCount > 0 ? Math.round((ratioSum / ratioCount) * 100) / 100 : 1

    const staffIds = [service.ownerId, ...(service.employeeIds ?? [])].filter((x): x is string => Boolean(x))
    const hasStaff = staffIds.some((id) => {
      const r = state.residents.find((res) => res.id === id)
      return Boolean(r && r.alive && !r.emigrated)
    })
    let status: ChainStatus = 'ativa'
    if (!hasStaff) {
      status = 'parada_sem_equipa'
      bottlenecks.push({
        id: `staff_${spec.id}`,
        severity: spec.essential ? 'alta' : 'media',
        category: spec.category,
        resource: spec.outputs[0] ?? spec.id,
        message: `${service.name} sem trabalhadores: produção parada.`,
      })
    } else if (missingInputs.length > 0) {
      status = 'parada_sem_stock'
      bottlenecks.push({
        id: `input_${spec.id}`,
        severity: spec.essential ? 'alta' : 'media',
        category: spec.category,
        resource: missingInputs[0],
        message: `${service.name} sem ${missingInputs.join(', ')} em stock.`,
        suggestedServiceId: spec.upstreamServiceIds.find(
          (id) => !state.services.some((s) => s.id === id && !s.permanentlyClosed),
        ),
      })
    } else {
      activeChainsCount++
      if (spec.essential) essentialActive++
    }

    chains.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      status,
      stockRatio,
      missingInputs,
    })
  }

  // Gargalos estruturais (cadeias-base ainda não abertas)
  const hasQuinta = state.services.some((s) => s.type === 'quinta' && !s.permanentlyClosed)
  const hasPecuaria = state.services.some((s) => s.type === 'pecuaria' && !s.permanentlyClosed)
  const hasErvanaria = state.services.some((s) => s.id === 'srv_ervanaria' && !s.permanentlyClosed)
  const hasFarmacia = state.services.some((s) => s.id === 'srv_farmacia' && !s.permanentlyClosed)
  const hasConstrucao = state.services.some((s) => s.id === 'srv_construcao' && !s.permanentlyClosed)

  if (!hasQuinta) {
    bottlenecks.push({
      id: 'missing_quinta',
      severity: 'alta',
      category: 'alimentacao',
      resource: 'farinha',
      message: 'Sem Quinta Agrícola: cereais, vegetais e frutas dependem de reposição externa.',
      suggestedServiceId: 'srv_quinta',
    })
  }
  if (!hasPecuaria) {
    bottlenecks.push({
      id: 'missing_pecuaria',
      severity: 'media',
      category: 'alimentacao',
      resource: 'la',
      message: 'Sem Quinta Pecuária: leite, ovos e lã ainda não são produzidos na aldeia.',
      suggestedServiceId: 'srv_pecuaria',
    })
  }
  if (hasFarmacia && !hasErvanaria) {
    bottlenecks.push({
      id: 'missing_ervanaria',
      severity: 'alta',
      category: 'saude',
      resource: 'ervas_medicinais',
      message: 'Farmácia sem Ervanária local: medicamentos dependem de stock externo.',
      suggestedServiceId: 'srv_ervanaria',
    })
  }
  if (hasConstrucao) {
    const missingRaw: Array<{ id: string; label: string }> = [
      { id: 'srv_serraria', label: 'madeira (Serraria)' },
      { id: 'srv_pedreira', label: 'pedra (Pedreira)' },
      { id: 'srv_mina_ferro', label: 'ferro (Prospeção de Ferro)' },
    ].filter((r) => !state.services.some((s) => s.id === r.id && !s.permanentlyClosed))

    if (missingRaw.length > 0) {
      bottlenecks.push({
        id: 'missing_build_raw',
        severity: 'media',
        category: 'construcao',
        resource: 'materiais_obra',
        message: `Construção limitada: falta produção local de ${missingRaw.map((r) => r.label).join(', ')}.`,
        suggestedServiceId: missingRaw[0].id,
      })
    }
  }

  // Ordenar por severidade (alta > media > baixa)
  const rank: Record<SupplyBottleneck['severity'], number> = { alta: 0, media: 1, baixa: 2 }
  bottlenecks.sort((a, b) => rank[a.severity] - rank[b.severity])

  const selfSufficiencyPct = essentialTotal > 0
    ? Math.round((essentialActive / essentialTotal) * 100)
    : 100

  const recommendedNextServiceId = bottlenecks.find((b) => b.suggestedServiceId)?.suggestedServiceId ?? null

  return {
    chains,
    bottlenecks,
    selfSufficiencyPct,
    activeChainsCount,
    totalChainsCount: PRODUCTION_CHAINS.length,
    recommendedNextServiceId,
  }
}

/** Devolve as mensagens de gargalos prontas para a Roda Económica / Governo. */
export function getBottleneckMessages(state: WorldState, maxItems = 4): string[] {
  return getSupplyChainReport(state).bottlenecks.slice(0, maxItems).map((b) => b.message)
}

/** Devolve o próximo serviço recomendado pelo motor de produção para desbloquear gargalos. */
export function getProductionPriorityService(state: WorldState): string | null {
  return getSupplyChainReport(state).recommendedNextServiceId
}
