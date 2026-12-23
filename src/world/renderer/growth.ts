// Crescimento visual do mapa por fases.
//
// Uma aldeia fundada por colonos começa só com praça e 2 casas: nada de
// campo de futebol, painéis publicitários, candeeiros ou passeio marítimo
// no primeiro dia. A infraestrutura surge com a evolução (população e
// serviços aprovados pela Junta); os caminhos já nascem dos edifícios
// (edges casa→praça e serviço→praça). Aldeias clássicas/existentes, sem
// villageProfile.founding, mantêm tudo como sempre esteve.
import type { WorldState } from '../../types/simulation'

export interface MapGrowth {
  /** 0 fundação · 1 primeiros serviços · 2 aldeia a crescer · 3 consolidada */
  phase: 0 | 1 | 2 | 3
  /** Quantos candeeiros (dos 9) já foram instalados, junto aos caminhos. */
  lamps: number
  fountain: boolean
  gardens: boolean
  /** Horta comunitária semeada pela Junta (evento inicial A). */
  communityGarden: boolean
  football: boolean
  promenade: boolean
  umbrellas: boolean
  /** Trilhos de terra a sair da aldeia (fundo fora do mapa). */
  trails: boolean
  /** Painéis publicitários: só com Oficina Gráfica aberta. */
  billboards: boolean
  /** Serviços mínimos já instalados (água/luz/saúde). */
  water: boolean
  power: boolean
  health: boolean
}

const FULL: MapGrowth = {
  phase: 3, lamps: 9, fountain: true, gardens: true, football: true,
  promenade: true, umbrellas: true, trails: true, billboards: true, water: true, power: true, health: true, communityGarden: false,
}

export function mapGrowth(world: WorldState): MapGrowth {
  if (!world.villageProfile?.founding) {
    // Visita/clássica: a horta existe se o lote estiver no snapshot.
    return { ...FULL, communityGarden: world.locations.some((l) => l.type === 'horta') }
  }
  const pop = world.residents.filter((r) => r.alive && !r.emigrated).length
  const services = world.services.filter((s) => !s.permanentlyClosed)
  const hasGrafica = services.some((s) => s.id === 'srv_grafica')
  const water = services.some((s) => s.id === 'srv_agua')
  const power = services.some((s) => s.id === 'srv_luz')
  const health = services.some((s) => s.id === 'srv_saude')
  // Horta comunitária: só existe se foi semeada (opção A) — saves
  // antigos recuperam-na do diário. Não nasce por fase de crescimento.
  const communityGarden = world.locations.some((l) => l.type === 'horta')
    || Boolean(world.villageProfile.founding.communityGarden)
    || world.diary.some((d) => d.text.includes('horta comunitária nasceu')
      || (d.title.includes('Horta comunitária') && d.title.includes('opção A')))
  const phase: MapGrowth['phase'] =
    pop >= 14 || services.length >= 5 ? 3
    : pop >= 10 || services.length >= 3 ? 2
    : pop >= 6 || services.length >= 1 ? 1
    : 0
  return {
    phase,
    // Candeeiros acompanham os caminhos: primeiro os da praça, depois o resto.
    // Candeeiros só com rede elétrica; fonte só com água canalizada.
    lamps: !power ? 0 : phase === 0 ? 3 : phase === 1 ? 3 : phase === 2 ? 6 : 9,
    fountain: water && phase >= 1,
    gardens: communityGarden,
    communityGarden,
    football: phase >= 3,
    promenade: phase >= 2,
    umbrellas: phase >= 2,
    trails: phase >= 1,
    billboards: hasGrafica,
    water, power, health,
  }
}
