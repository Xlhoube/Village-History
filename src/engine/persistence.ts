// Persistência local fiável: IndexedDB (idb) + espelho síncrono localStorage + migração v1→v2 + Exportar/Importar JSON

import { openDB } from 'idb'
import type { Resident, WorldState } from '../types/simulation'
import { DEFAULT_CONFIG, DEFAULT_VILLAGE_NAME, MAP_HEIGHT, MAP_WIDTH, normalizeLegacyTimeState, normalizeSimulationConfig, WORLD_SCHEMA_VERSION } from './config'
import { buildPathNetwork, COMMUNITY_GARDEN_ID, createInitialLocations, ensureCemeteryLocation, ensureCommunityGardenLocation, ensureJuntaLocation, layoutFingerprint, reorganizeLocationsToLotPlan, snapPeopleToMovedLocations } from '../world/locations'
import { ensureReflections } from '../agents/memory'
import { baselineSkill } from '../agents/skills'
import { ensureWallPosts } from './wall'
import { ensureGovernment } from './government'
import { ensureVillageProfile } from './biomes'
import { ensureEducation } from './education'
import { backfillAchievements } from './achievements'
import { ensureResidentArrivals } from './arrivals'
import { repairUrbanOverlaps } from '../world/urbanPlanner'

/** JPEG sólido (canvas capturado antes do 1.º render) é minúsculo vs foto real do mapa. */
export function isLikelyBlankPhotoDataUrl(dataUrl:unknown):boolean{
  return typeof dataUrl!=='string'||dataUrl.length<4000
}

const DB_NAME = 'aldeia-viva-db'
const STORE_NAME = 'worlds'
const ACTIVE_KEY = 'current-world'
const LOCAL_STORAGE_KEY = 'aldeia-viva-state-v1'

async function getDb() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    },
  })
}

/** Valida de forma defensiva se um objeto corresponde a um WorldState válido */
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Validação defensiva profunda: um save importado/corrompido com a forma
 * certa mas campos errados (residentes sem idade, relógio sem ticks,
 * arrays gigantes) rebentava a migração ou a simulação. Rejeitar aqui
 * mantém a aldeia atual intacta.
 */
export function isValidWorldState(data: unknown): data is WorldState {
  if (!isRecord(data)) return false
  const obj = data as Partial<WorldState>
  if (!isRecord(obj.clock) || !isRecord(obj.weather) || !isRecord(obj.config)) return false
  if (!isFiniteNumber(obj.clock.totalTicks) || obj.clock.totalTicks < 0) return false
  if (!isFiniteNumber(obj.clock.year) || !isFiniteNumber(obj.clock.month) || !isFiniteNumber(obj.clock.day)) return false
  const arrays: unknown[] = [obj.locations, obj.services, obj.residents, obj.diary]
  if (!arrays.every(Array.isArray)) return false
  // Tetos generosos: aldeia real fica muito abaixo; protege de ficheiros absurdos.
  if ((obj.residents?.length ?? 0) > 500 || (obj.services?.length ?? 0) > 200) return false
  if ((obj.locations?.length ?? 0) > 500 || (obj.diary?.length ?? 0) > 20000) return false
  const residentsOk = (obj.residents ?? []).every(
    (r) => isRecord(r) && typeof r.id === 'string' && typeof r.name === 'string' &&
      isFiniteNumber(r.age) && isFiniteNumber(r.money),
  )
  const servicesOk = (obj.services ?? []).every(
    (s) => isRecord(s) && typeof s.id === 'string' && typeof s.name === 'string' && isFiniteNumber(s.cash),
  )
  const locationsOk = (obj.locations ?? []).every(
    (l) => isRecord(l) && typeof l.id === 'string' && isFiniteNumber(l.x) && isFiniteNumber(l.y),
  )
  return residentsOk && servicesOk && locationsOk
}


const HOUSE_NAME_FALLBACKS = [
  'Casa do Mar', 'Casa da Brisa', 'Casa do Jardim', 'Casa da Vela',
  'Casa da Oliveira', 'Casa do Sol', 'Casa da Serra', 'Casa da Ribeira',
]

/**
 * Repara saves com ids de residente duplicados (fundação: contador=len
 * fazia o 1.º colono novo nascer com id de um fundador). A primeira
 * ocorrência mantém o id; cada duplicado ganha id novo acima do maior
 * existente e as referências recíprocas/sem ambiguidade são remapeadas
 * (parceiro, pais/filhos, gravidez, dono/funcionário pelo local de
 * trabalho, diário/mural/pedido pelo nome). Casas voltam a listar quem
 * lá vive e casas com nome undefined ganham nome. Devolve quantos
 * residentes foram renumerados.
 */
export function repairDuplicateResidentIds(state: WorldState): number {
  const maxNum = state.residents.reduce((max, r) => {
    const m = /^res_(\d+)$/.exec(r.id)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)
  let counter = Math.max(state.counters?.resident ?? 0, maxNum)
  const seen = new Map<string, WorldState['residents'][number]>()
  const renamed: { oldId: string; newId: string; resident: WorldState['residents'][number]; first: WorldState['residents'][number] }[] = []
  for (const r of state.residents) {
    const first = seen.get(r.id)
    if (!first) { seen.set(r.id, r); continue }
    const oldId = r.id
    counter += 1
    r.id = `res_${counter}`
    seen.set(r.id, r)
    renamed.push({ oldId, newId: r.id, resident: r, first })
  }
  state.counters.resident = counter
  // Contador de casas também nunca atrás da maior casa existente.
  const maxHouse = state.locations.reduce((max, l) => {
    const m = /^casa_(\d+)$/.exec(l.id)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)
  state.counters.house = Math.max(state.counters.house ?? 0, maxHouse)
  // Casas com nome undefined/vazio (índice negativo antigo) ganham nome.
  const takenNames = new Set(state.locations.map((l) => l.name).filter(Boolean))
  for (const loc of state.locations) {
    if (loc.type === 'casa' && (!loc.name || loc.name === 'undefined')) {
      loc.name = HOUSE_NAME_FALLBACKS.find((n) => !takenNames.has(n)) ?? `Casa Nova ${loc.id.replace('casa_', '')}`
      takenNames.add(loc.name)
    }
  }
  if (renamed.length === 0) return 0

  for (const { oldId, newId, resident: dup, first } of renamed) {
    for (const r of state.residents) {
      if (r === dup) continue
      // Parceiro recíproco do duplicado (não do primeiro com o mesmo id).
      if (r.partnerId === oldId && dup.partnerId === r.id) r.partnerId = newId
      if (r.pregnancy?.partnerId === oldId && dup.partnerId === r.id) r.pregnancy.partnerId = newId
      // Filho do duplicado / pai do duplicado, por reciprocidade.
      if (r.parentIds?.includes(oldId) && dup.childIds?.includes(r.id)) {
        r.parentIds = r.parentIds.map((id) => (id === oldId ? newId : id))
      }
      if (r.childIds?.includes(oldId) && dup.parentIds?.includes(r.id)) {
        r.childIds = r.childIds.map((id) => (id === oldId ? newId : id))
      }
      // Relação com o duplicado (parceiro/família recíproca) muda de chave.
      const rel = r.relationships?.[oldId]
      if (rel && (dup.partnerId === r.id || dup.childIds?.includes(r.id) || dup.parentIds?.includes(r.id))) {
        if (!r.relationships[newId]) r.relationships[newId] = { ...rel, targetId: newId }
        if (first.partnerId !== r.id && !first.childIds?.includes(r.id) && !first.parentIds?.includes(r.id)) {
          delete r.relationships[oldId]
        }
      }
    }
    // Dono/funcionário: o local de trabalho desambigua quem era.
    for (const srv of state.services) {
      if (srv.ownerId === oldId && dup.workplaceServiceId === srv.id && first.workplaceServiceId !== srv.id) {
        srv.ownerId = newId
      }
      if (srv.employeeIds?.includes(oldId) && dup.workplaceServiceId === srv.id && first.workplaceServiceId !== srv.id) {
        srv.employeeIds = srv.employeeIds.map((id) => (id === oldId ? newId : id))
      }
    }
    // Diário/mural/pedido: o nome desambigua.
    for (const d of state.diary ?? []) {
      if (d.residentIds?.includes(oldId) && (d.title.includes(dup.name) || d.text.includes(dup.name)) &&
          !d.title.includes(first.name) && !d.text.includes(first.name)) {
        d.residentIds = d.residentIds.map((id) => (id === oldId ? newId : id))
      }
    }
    for (const w of state.wallPosts ?? []) {
      if (w.residentId === oldId && w.residentName === dup.name) w.residentId = newId
    }
    const card = state.pendingDecision
    if (card?.requesterId === oldId && card.requesterName === dup.name) card.requesterId = newId
    if (card?.targetId === oldId && card.requesterName === dup.name) card.targetId = newId
  }
  // Casas listam quem lá vive (ids já únicos, sem mortos/emigrados).
  for (const loc of state.locations) {
    if (loc.type !== 'casa') continue
    loc.residentIds = state.residents
      .filter((r) => r.alive && !r.emigrated && r.homeId === loc.id)
      .map((r) => r.id)
  }
  return renamed.length
}


/**
 * Gravidez não é nascimento + ligações de família coerentes nos dois sentidos.
 * Saves antigos registavam «esperam um bebé» na categoria nascimento (e o
 * marco «Primeiro bebé» disparava), mas o bebé só nasce 9 meses depois —
 * por isso o diário parecia anunciar um bebé que não estava na árvore.
 * Também repara parentIds/childIds desencontrados, para nenhum filho
 * nascido ficar fora da árvore genealógica da sua família.
 */
export function repairPregnancyAndFamilyLinks(state: WorldState): void {
  for (const d of state.diary ?? []) {
    if (d.category === 'nascimento' && /esperam um bebé/.test(d.title)) {
      d.category = 'gravidez'
      if (!/a caminho/.test(d.text)) {
        d.text += ' O bebé ainda está a caminho e deve nascer daqui a cerca de 9 meses (tempo da aldeia); até lá aparece na árvore genealógica como «bebé a caminho».'
      }
    }
  }
  const byId = new Map(state.residents.map((r) => [r.id, r]))
  const plausibleParentChild = (parent: Resident, child: Resident): boolean => {
    if (Number.isFinite(parent.birthYear) && Number.isFinite(child.birthYear)) {
      return child.birthYear - parent.birthYear >= 14
    }
    return parent.age - child.age >= 14
  }
  for (const r of state.residents) {
    r.parentIds = [...new Set((r.parentIds ?? []).filter((id) => {
      if (id === r.id) return false
      const parent = byId.get(id)
      return Boolean(parent && plausibleParentChild(parent, r))
    }))]
    r.childIds = [...new Set((r.childIds ?? []).filter((id) => {
      if (id === r.id) return false
      const child = byId.get(id)
      return Boolean(child && plausibleParentChild(r, child))
    }))]
  }
  for (const r of state.residents) {
    for (const pid of r.parentIds) {
      const parent = byId.get(pid)!
      if (!parent.childIds.includes(r.id)) parent.childIds.push(r.id)
    }
    for (const cid of r.childIds) {
      const child = byId.get(cid)!
      if (!child.parentIds.includes(r.id)) child.parentIds.push(r.id)
    }
  }
  // Relações órfãs ou com familyRole fantasma (ex.: saves fundados antes da
  // poda guardavam res_4/res_5 -> res_6 como «filha»; quando chegava o 1.º
  // colono adulto com id res_6, passava a aparecer como filho de 26 anos).
  for (const r of state.residents) {
    if (!r.relationships) continue
    for (const [targetId, rel] of Object.entries(r.relationships)) {
      const target = byId.get(targetId)
      if (!target || targetId === r.id) {
        delete r.relationships[targetId]
        continue
      }
      if (!rel?.familyRole) continue
      const invalidChild = (rel.familyRole === 'filho' || rel.familyRole === 'filha') && !r.childIds.includes(targetId)
      const invalidParent = (rel.familyRole === 'pai' || rel.familyRole === 'mae') && !r.parentIds.includes(targetId)
      const invalidSpouse = rel.familyRole === 'conjuge' && r.partnerId !== targetId
      if (invalidChild || invalidParent) {
        if (!target.relationships?.[r.id]) {
          delete r.relationships[targetId]
        } else {
          delete rel.familyRole
        }
      } else if (invalidSpouse) {
        delete rel.familyRole
      }
    }
  }
}

/** Migra saves v1 para o esquema v2 sem perder nenhum dado existente */
export function migrateWorldState(raw: WorldState): WorldState {
  const now = Date.now()
  const config = {
    // Remove modo/velocidade de tempo de saves antigos: o ritmo é único.
    ...normalizeSimulationConfig(raw.config),
    // Probabilidade de doença antiga (0.0012/h) fazia cada adulto adoecer ~9x/ano
    illnessProbability: (raw.config?.illnessProbability ?? 0) > 0.0006
      ? DEFAULT_CONFIG.illnessProbability
      : raw.config?.illnessProbability ?? DEFAULT_CONFIG.illnessProbability,
    // Saves antigos traziam Lisboa (38.72/-9.14) por defeito: corrigir para Valadares/Gaia.
    // Só quando o nome também é o antigo/defeito — uma localização escolhida pelo utilizador fica.
    weatherLocation: (() => {
      const loc = raw.config?.weatherLocation
      if (!loc) return { ...DEFAULT_CONFIG.weatherLocation }
      const isOldLisbonDefault =
        Math.abs(loc.lat - 38.72) < 0.05 && Math.abs(loc.lon - -9.14) < 0.05 &&
        (!loc.name || /lisboa/i.test(loc.name) || /valadares/i.test(loc.name))
      return isOldLisbonDefault ? { ...DEFAULT_CONFIG.weatherLocation } : loc
    })(),
  }
  const weather = {
    ...raw.weather,
    source: raw.weather.source ?? 'simulado',
    lastFetchedMs: raw.weather.lastFetchedMs ?? null,
    realSunriseHour: raw.weather.realSunriseHour ?? null,
    realSunsetHour: raw.weather.realSunsetHour ?? null,
  }
  const clock = {
    ...raw.clock,
    holidayDecoration: raw.clock.holidayDecoration ?? null,
  }
  // A fórmula antiga saturava quase todos os adultos exatamente em 70.
  const atOldCap = raw.residents.filter((r) => r.skillLevel === 70).length
  const redistributeSkills = atOldCap >= Math.max(3, Math.ceil(raw.residents.length / 2))
  const residents = raw.residents.map((r) => {
    const resident = {
      ...r,
      isClergy: r.isClergy ?? r.id === 'res_12',
      reflections: Array.isArray(r.reflections) ? r.reflections : [],
      skillLevel: typeof r.skillLevel === 'number' ? r.skillLevel : undefined,
    }
    if (resident.skillLevel === undefined || (redistributeSkills && resident.skillLevel === 70)) {
      resident.skillLevel = baselineSkill(resident)
    }
    // Só crianças vão à escola: jovem/adulto ligado à escola em
    // save antigo (sem ser professor) deixa de ser aluno.
    const escola = raw.services?.find((s) => s.id === 'srv_escola')
    const isTeacher = escola && (escola.ownerId === resident.id || escola.employeeIds?.includes(resident.id) || /professor/i.test(resident.profession ?? ''))
    if (resident.workplaceServiceId === 'srv_escola' && resident.age > 18 && !isTeacher) {
      resident.workplaceServiceId = null
      if (resident.profession === 'Estudante') resident.profession = 'A procurar trabalho'
      if (resident.locationId === 'escola') resident.locationId = resident.homeId
    }
    return resident
  })

  // Aldeia de colonos (founding): os edifícios que ainda não nasceram NÃO
  // são "em falta" — repô-los aqui fazia a aldeia nova acordar completa
  // ao recarregar/sincronizar. Só se mantêm praça, casas e edifícios de
  // serviços que já existem; isto também repara saves já contaminados
  // pela migração antiga. Aldeias clássicas mantêm a reposição habitual.
  const isFounding = Boolean(raw.villageProfile?.founding)
  let locations = [...raw.locations]
  let edges = [...(raw.edges ?? [])]
  if (isFounding) {
    const serviceLocIds = new Set((raw.services ?? []).map((s) => s.locationId))
    const homeIds = new Set(residents.map((r) => r.homeId))
    const foundedYear = raw.villageProfile?.foundedYear ?? raw.clock.year
    const gardenPaid = Boolean(raw.villageProfile?.founding?.communityGarden)
      || (raw.diary ?? []).some((d) => d.text?.includes('horta comunitária nasceu')
        || (d.title?.includes('Horta comunitária') && d.title?.includes('opção A')))
    locations = locations.filter((l) =>
      l.id === 'praca' || l.id === 'cemiterio' || l.id === 'junta' || serviceLocIds.has(l.id) || homeIds.has(l.id) ||
      (gardenPaid && l.id === COMMUNITY_GARDEN_ID) ||
      // casas legítimas: as 2 iniciais ou construídas já na era da aldeia
      // (as do template clássico têm builtYear antigo e ninguém lá mora)
      (l.type === 'casa' && (l.id === 'casa_1' || l.id === 'casa_2' ||
        (l.residentIds ?? []).some((id) => residents.some((r) => r.id === id)) ||
        (l.builtYear ?? 0) >= foundedYear)))
    // Horta já paga mas ainda sem lote (desenhada em cima da praça):
    // ganha o talhão próprio afastado da aldeia já na migração.
    if (gardenPaid) ensureCommunityGardenLocation(locations, raw.villageProfile?.layoutSeed)
    // Cemitério existe sempre: saves de fundação antigos ganham o lote.
    ensureCemeteryLocation(locations, raw.villageProfile?.layoutSeed)
    // Junta também: saves antigos ganham o edifício na ponta da avenida.
    ensureJuntaLocation(locations, raw.villageProfile?.layoutSeed)
    const kept = new Set(locations.map((l) => l.id))
    edges = edges.filter((e) => kept.has(e.from) && kept.has(e.to))
    for (const r of residents) {
      if (!kept.has(r.locationId)) r.locationId = kept.has(r.homeId) ? r.homeId : 'praca'
      if (r.targetLocationId && !kept.has(r.targetLocationId)) {
        r.targetLocationId = kept.has(r.homeId) ? r.homeId : 'praca'
      }
    }
  } else {
    const fresh = createInitialLocations()
    for (const loc of fresh.locations) if (!locations.some((l) => l.id === loc.id)) locations.push(loc)
    for (const e of fresh.edges) if (!edges.some((x) => x.from === e.from && x.to === e.to)) edges.push(e)
  }
  // Reorganização para o plano de lotes em TODAS as aldeias existentes
  // (Silvio, 2026-12-24): edifícios antigos, encostados/sobrepostos,
  // vão para o lote da sua zona sem perder habitantes nem serviços.
  // Aldeia clássica sem semente ganha uma determinística (identidade
  // da aldeia), para o desenho ser sempre o mesmo e os edifícios
  // futuros usarem os lotes. Idempotente: já organizada, move 0.
  const layoutSeed = raw.villageProfile?.layoutSeed ?? (() => {
    const identity = raw.villageProfile?.id ?? raw.villageName ?? 'aldeia'
    let h = 2166136261
    for (let i = 0; i < identity.length; i++) {
      h = Math.imul(h ^ identity.charCodeAt(i), 16777619)
    }
    return (h >>> 0) % 100000 + 1
  })()
  ensureJuntaLocation(locations, layoutSeed)
  const reorganized = reorganizeLocationsToLotPlan(locations, layoutSeed)
  if (reorganized.moved > 0) {
    snapPeopleToMovedLocations(locations, reorganized.movedIds, residents)
    snapPeopleToMovedLocations(
      locations, reorganized.movedIds,
      Array.isArray(raw.visitors) ? raw.visitors : [],
    )
  }
  // Caminhos são derivados das posições dos edifícios: regenerar na
  // migração repara saves antigos (traçados clássicos sobre layouts
  // novos atravessavam edifícios/mar) e liga edifícios sem rua.
  edges = buildPathNetwork(locations, raw.villageProfile?.biome ?? raw.config?.biome ?? 'costa')
  const migrated: WorldState = {
    ...raw,
    // Saves muito antigos sem dimensões do mapa: sem isto a câmara
    // ficava NaN e o mapa desaparecia (progresso intacto, só render).
    mapWidth: Number.isFinite(raw.mapWidth) && raw.mapWidth > 0 ? raw.mapWidth : MAP_WIDTH,
    mapHeight: Number.isFinite(raw.mapHeight) && raw.mapHeight > 0 ? raw.mapHeight : MAP_HEIGHT,
    locations,
    edges,
    visitors: Array.isArray(raw.visitors) ? raw.visitors : [],
    version: WORLD_SCHEMA_VERSION,
    villageName: raw.villageName ?? DEFAULT_VILLAGE_NAME,
    config,
    clock,
    weather,
    residents,
    lastRealTimestampMs: raw.lastRealTimestampMs ?? now,
    dailySummaries: Array.isArray(raw.dailySummaries) ? raw.dailySummaries : [],
    newspapers: Array.isArray(raw.newspapers) ? raw.newspapers : [],
    // Fotos sólidas/em branco de capturas antes do render são removidas do álbum.
    photos: Array.isArray(raw.photos) ? raw.photos.filter((p) => !isLikelyBlankPhotoDataUrl(p?.dataUrl)) : [],
    wallPosts: Array.isArray(raw.wallPosts) ? raw.wallPosts : [],
    pendingDecision: raw.pendingDecision ?? null,
    dialogueMemory: {
      recentFragments: Array.isArray(raw.dialogueMemory?.recentFragments)
        ? raw.dialogueMemory.recentFragments.filter((x): x is string => typeof x === 'string').slice(-360)
        : [],
      recentTopics: Array.isArray(raw.dialogueMemory?.recentTopics)
        ? raw.dialogueMemory.recentTopics.filter((x): x is string => typeof x === 'string').slice(-48)
        : [],
    },
    government: raw.government ?? undefined,
    lastDecisionTick: raw.lastDecisionTick ?? -9999,
    achievements: Array.isArray(raw.achievements) ? raw.achievements : [],
    campaign: raw.campaign ?? null,
    billboards: Array.isArray(raw.billboards) ? raw.billboards : [],
    destiny: raw.destiny ?? {
      points: 2,
      maxPoints: 3,
      lastRegenRealMs: now,
      cooldownUntilRealMs: 0,
      totalInterventions: 0,
    },
    counters: {
      diary: raw.counters?.diary ?? 0,
      memory: raw.counters?.memory ?? 0,
      dialogue: raw.counters?.dialogue ?? 0,
      rumor: raw.counters?.rumor ?? 0,
      event: raw.counters?.event ?? 0,
      house: raw.counters?.house ?? 0,
      resident: raw.counters?.resident ?? 0,
      service: raw.counters?.service ?? raw.services.length,
      summary: raw.counters?.summary ?? 0,
      newspaper: raw.counters?.newspaper ?? 0,
      photo: raw.counters?.photo ?? 0,
      visitor: raw.counters?.visitor ?? 0,
    },
  }
  // Funcionalidades novas em saves antigos: preencher já, sem esperar
  // pela próxima segunda-feira / próximo dia / próximo marco.
  // Pausa/velocidade antigas saem do save; se estava pausada, retoma
  // dos minutos congelados sem catch-up retroativo nem perda de progresso.
  repairDuplicateResidentIds(migrated) // ids duplicados + contadores + nomes de casa
  // Relações para quem não existe na aldeia (colonos filtrados de
  // saves antigos) saem — ninguém é amigo de um fantasma.
  {
    const peopleIds = new Set([
      ...migrated.residents.map((r) => r.id),
      ...(migrated.visitors ?? []).map((v) => v.id),
    ])
    for (const r of migrated.residents) {
      for (const targetId of Object.keys(r.relationships ?? {})) {
        if (!peopleIds.has(targetId)) delete r.relationships[targetId]
      }
    }
  }
  // Visitantes de saves antigos: comboio sem estação / barco sem cais
  // passam a carrinha pela estrada, e ninguém fica num local que já
  // não existe no mapa (praia/café de uma aldeia de colonos).
  {
    const locIds = new Set(migrated.locations.map((l) => l.id))
    const hasStation = locIds.has('estacao_comboio')
    const hasPier = migrated.locations.some((l) => l.id === 'cais' && l.type === 'cais')
    for (const v of migrated.visitors ?? []) {
      if ((v.transport === 'comboio' && !hasStation) || (v.transport === 'barco' && !hasPier)) {
        v.transport = 'carrinha'
      }
      if (!locIds.has(v.locationId)) v.locationId = 'praca'
      if (v.lodgingLocationId && !locIds.has(v.lodgingLocationId)) v.lodgingLocationId = 'praca'
    }
  }
  normalizeLegacyTimeState(migrated, now)
  ensureReflections(migrated)
  ensureWallPosts(migrated)
  ensureVillageProfile(migrated) // perfil/bioma p/ multi-aldeia, sem tocar no progresso
  // Semente do plano de lotes gravada (clássicas ganham a determinística
  // usada na reorganização) e impressão digital do desenho novo.
  if (migrated.villageProfile) {
    const seedAssigned = migrated.villageProfile.layoutSeed === undefined
    migrated.villageProfile.layoutSeed ??= layoutSeed
    if (seedAssigned || reorganized.moved > 0) {
      migrated.villageProfile.layoutFingerprint = layoutFingerprint(migrated.locations)
    }
  }
  if (reorganized.moved > 0) {
    migrated.counters.diary += 1
    migrated.diary.unshift({
      id: `dia_${migrated.counters.diary}`,
      tick: migrated.clock.totalTicks,
      year: migrated.clock.year, month: migrated.clock.month,
      day: migrated.clock.day, hour: migrated.clock.hour,
      category: 'evolucao',
      title: 'Aldeia reorganizada por lotes',
      text: `A Junta reorganizou a aldeia pelo plano de lotes: ${reorganized.moved} edifício(s) mudaram para o lote da sua zona — comércio à volta da praça, casas nas fileiras de habitação, cemitério ao lado da igreja, estação e paragem juntas na saída este, apartamentos nas pontas e a Junta a fechar a avenida central com a praça na outra ponta — nenhum edifício em cima das estradas. Ninguém perdeu a casa nem o trabalho: moradores e serviços ficaram os mesmos, só o mapa ficou arrumado, com ruas e respiro entre edifícios.`,
      residentIds: [], locationId: 'praca', isMilestone: true,
    })
  }
  ensureGovernment(migrated) // pontos antigos da Mão do Destino -> orçamento da Junta
  ensureEducation(migrated) // percurso académico: jovens em curso, adultos qualificados
  ensureResidentArrivals(migrated) // quem/quando/de onde/como chegou cada habitante
  repairPregnancyAndFamilyLinks(migrated) // gravidez != nascimento; filhos sempre na árvore
  backfillAchievements(migrated)
  repairUrbanOverlaps(migrated)
  return migrated
}

/** Gravação síncrona de emergência em localStorage (usada no beforeunload/visibilitychange) */
export function saveWorldSync(state: WorldState): void {
  try {
    // Remover dataUrls pesados apenas no espelho síncrono se ultrapassar quota
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))
  } catch {
    try {
      const lighter: WorldState = { ...state, photos: state.photos.slice(0, 5) }
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(lighter))
    } catch {
      // Ignorar se localStorage estiver bloqueado ou cheio
    }
  }
}

/** Guarda o estado exato da aldeia no IndexedDB e espelho localStorage */
export async function saveWorld(state: WorldState): Promise<void> {
  try {
    const db = await getDb()
    await db.put(STORE_NAME, state, ACTIVE_KEY)
  } catch {
    // Fallback segue para localStorage
  }
  saveWorldSync(state)
}

/** Carrega o estado mais recente (compara timestamp entre IndexedDB e localStorage para evitar rollback!) */
export async function loadWorld(): Promise<WorldState | null> {
  let idbState: WorldState | null = null
  let lsState: WorldState | null = null

  try {
    const db = await getDb()
    const saved = await db.get(STORE_NAME, ACTIVE_KEY)
    if (isValidWorldState(saved)) idbState = migrateWorldState(saved)
  } catch {
    // Tentar localStorage
  }

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (isValidWorldState(parsed)) lsState = migrateWorldState(parsed)
    }
  } catch {
    // Ignorar parse inválido
  }

  if (idbState && lsState) {
    // Escolher sempre o estado com mais progresso simulado ou timestamp real mais recente
    const idbScore = idbState.clock.totalTicks * 1e6 + (idbState.lastRealTimestampMs % 1e6)
    const lsScore = lsState.clock.totalTicks * 1e6 + (lsState.lastRealTimestampMs % 1e6)
    if (lsState.clock.totalTicks > idbState.clock.totalTicks) return lsState
    if (idbState.clock.totalTicks > lsState.clock.totalTicks) return idbState
    return lsScore >= idbScore ? lsState : idbState
  }

  return idbState ?? lsState
}

/** Remove o estado guardado */
export async function clearSavedWorld(): Promise<void> {
  try {
    const db = await getDb()
    await db.delete(STORE_NAME, ACTIVE_KEY)
  } catch {
    // Ignorar
  }
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY)
  } catch {
    // Ignorar
  }
}

/** Exporta o estado completo para ficheiro JSON */
export function exportWorldJson(state: WorldState): void {
  const payload = { ...state, version: WORLD_SCHEMA_VERSION }
  const safeName = state.villageName.toLowerCase().replace(/[^a-z0-9]+/gi, '-')
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `aldeia-viva-${safeName}-${state.clock.year}-${String(state.clock.month).padStart(2, '0')}-${String(state.clock.day).padStart(2, '0')}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** Importa e migra um estado completo a partir de uma string JSON */
export const MAX_IMPORT_BYTES = 12 * 1024 * 1024

/**
 * Um save importado não pode apagar nem renomear colonos da aldeia
 * atual: cada habitante existente tem de continuar presente, com o
 * mesmo nome. Para trocar de aldeia, apaga primeiro a atual.
 */
export function assertResidentIdentityPreserved(current: WorldState, incoming: WorldState): void {
  const byId = new Map(incoming.residents.map((r) => [r.id, r]))
  for (const r of current.residents) {
    const next = byId.get(r.id)
    if (!next) {
      throw new Error(
        `Importação recusada: ${r.name} desapareceria da aldeia. Os colonos não podem ser removidos; para trocar de aldeia, apaga primeiro a atual.`,
      )
    }
    if (next.firstName !== r.firstName || next.lastName !== r.lastName || next.name !== r.name) {
      throw new Error(
        `Importação recusada: ${r.name} passaria a chamar-se ${next.name}. O nome dos colonos não pode ser mudado depois da fundação.`,
      )
    }
  }
}

export function parseWorldJson(jsonText: string, current?: WorldState | null): WorldState {
  if (jsonText.length > MAX_IMPORT_BYTES) {
    throw new Error('Ficheiro demasiado grande para ser um save do Kinvale.')
  }
  const parsed = JSON.parse(jsonText)
  if (!isValidWorldState(parsed)) {
    throw new Error(
      'Formato inválido: o ficheiro precisa de conter clock, weather, locations, services, residents, diary e config.'
    )
  }
  const migrated = migrateWorldState(parsed)
  if (current) assertResidentIdentityPreserved(current, migrated)
  return migrated
}
