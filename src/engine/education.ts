// Percurso académico completo da Aldeia Viva.
//
// Antes, aos 13 anos os jovens saíam da escola e iam trabalhar a tempo
// inteiro. Agora há um percurso a sério:
//   6-12  Ensino básico na Escola Básica da aldeia.
//   13-18 Ensino secundário/profissional: cada jovem escolhe um curso
//         por área (saúde, comércio, mar e pesca, artes gráficas, ...),
//         frequenta a escola em horário letivo e faz estágio pontual —
//         nunca trabalha a tempo inteiro.
//   18+   Conclui o curso, ganha qualificação e competência na área e
//         entra no mercado: substitui profissionais reformados/falecidos
//         nas vagas da sua área ou, havendo um ofício novo por abrir,
//         propõe-no ao Governo Local (Junta) para aprovação/construção.
//
// A escolha do curso pondera a necessidade da aldeia (donos perto da
// reforma, serviços sem responsável, ofícios ainda por abrir), a
// personalidade e o ofício da família — forma-se gente para o que a
// aldeia vai precisar, não ao acaso.
import type { CourseArea, EducationState, Resident, Service, ServiceType, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { skillOf } from '../agents/skills'
import { nextBusinessAvailable } from './evolution'
import { detectVillageProblems } from './problems'

export interface CourseDef {
  area: CourseArea
  courseName: string
  /** Tipos de serviço onde esta formação coloca gente */
  serviceTypes: ServiceType[]
  /** Título profissional ao concluir [masc, fem] */
  title: [string, string]
}

export const COURSES: CourseDef[] = [
  { area: 'saude', courseName: 'Curso de Saúde e Cuidados', serviceTypes: ['centro_saude'], title: ['Enfermeiro', 'Enfermeira'] },
  { area: 'educacao', courseName: 'Curso de Educação e Infância', serviceTypes: ['escola'], title: ['Professor', 'Professora'] },
  { area: 'comercio', courseName: 'Curso de Comércio e Restauração', serviceTypes: ['cafe', 'padaria', 'mercado'], title: ['Comerciante', 'Comerciante'] },
  { area: 'artes_graficas', courseName: 'Curso de Artes Gráficas e Design', serviceTypes: ['oficina_grafica'], title: ['Tipógrafo', 'Tipógrafa'] },
  { area: 'mar_pesca', courseName: 'Curso do Mar e da Pesca', serviceTypes: ['pesca'], title: ['Pescador', 'Pescadora'] },
  { area: 'transportes', courseName: 'Curso de Transportes e Mecânica', serviceTypes: ['autocarro'], title: ['Motorista', 'Motorista'] },
  { area: 'agricultura', courseName: 'Curso de Agricultura e Alimentação', serviceTypes: ['quinta', 'mercado', 'padaria'], title: ['Agricultor', 'Agricultora'] },
  { area: 'pecuaria', courseName: 'Curso de Pecuária e Produção Animal', serviceTypes: ['pecuaria'], title: ['Criador de animais', 'Criadora de animais'] },
  { area: 'tecnologia', courseName: 'Curso de Tecnologia e Reparações', serviceTypes: ['oficina_grafica'], title: ['Técnico', 'Técnica'] },
  { area: 'construcao', courseName: 'Curso de Construção e Carpintaria', serviceTypes: ['mercado'], title: ['Carpinteiro', 'Carpinteira'] },
  { area: 'turismo', courseName: 'Curso de Turismo e Hotelaria', serviceTypes: ['cafe'], title: ['Guia de Turismo', 'Guia de Turismo'] },
]

export const courseOf = (area: CourseArea): CourseDef => COURSES.find((c) => c.area === area)!
export const areasForServiceType = (type: ServiceType): CourseArea[] =>
  COURSES.filter((c) => c.serviceTypes.includes(type)).map((c) => c.area)
/** A escola existe mesmo? (aldeia de colonos pode ainda não a ter) */
export const hasSchool = (state: WorldState): boolean =>
  state.services.some((sv) => sv.id === 'srv_escola' && !sv.permanentlyClosed)
  && state.locations.some((l) => l.id === 'escola')

export const isStudent = (r: Resident): boolean =>
  r.education?.stage === 'basico' || r.education?.stage === 'secundario' || r.education?.stage === 'profissional'
export const isQualifiedFor = (r: Resident, type: ServiceType): boolean =>
  (r.education?.completedAreas ?? []).some((a) => courseOf(a).serviceTypes.includes(type))

function g(r: Resident, masc: string, fem: string): string {
  return r.gender === 'F' ? fem : masc
}

/** Área inferida do trabalho/profissão atual (adultos de saves antigos). */
function inferredArea(state: WorldState, r: Resident): CourseArea | null {
  const srv = state.services.find((s) => s.id === r.workplaceServiceId)
  if (srv) {
    const areas = areasForServiceType(srv.type)
    if (areas.length) return areas[0]
  }
  const p = r.profession.toLowerCase()
  if (/professor|educador/.test(p)) return 'educacao'
  if (/médic|enfermeir|farmac|herbalist|ervan|saúde/.test(p)) return 'saude'
  if (/pescador|marinheiro/.test(p)) return 'mar_pesca'
  if (/tipógraf|gráfic|design/.test(p)) return 'artes_graficas'
  if (/motorista|comercial/.test(p)) return 'transportes'
  if (/agricultor|quinta/.test(p)) return 'agricultura'
  if (/criador|pecuár|gado|pastor/.test(p)) return 'pecuaria'
  if (/construtor|pedreir|carpinteir|serrador|canteir|mineir|serralheir|obra/.test(p)) return 'construcao'
  if (/padeir|merceeir|café|comerciante|tecel|tear|dono|dona|gestor|colaborador|ajudante|responsável/.test(p)) return 'comercio'
  return null
}

/** Necessidade da aldeia por área: vagas, reformas a caminho, ofícios por abrir. */
export function areaNeed(state: WorldState, area: CourseArea): number {
  const def = courseOf(area)
  let need = 0
  for (const srv of state.services) {
    if (srv.permanentlyClosed || !def.serviceTypes.includes(srv.type)) continue
    if (!srv.ownerId) need += 40
    else {
      const owner = state.residents.find((r) => r.id === srv.ownerId)
      if (owner && owner.age >= 58) need += 30 // reforma a caminho: formar substituto
      else if (owner && owner.age >= 50) need += 12
    }
    if (srv.employeeIds.length < 2) need += 8
  }
  if (nextBusinessAvailable(state, area)) need += 18 // ofício novo à espera de fundador formado
  const problems = state.villageProblems?.length ? state.villageProblems : detectVillageProblems(state)
  if (area === 'turismo' && problems.some((p) => p.kind === 'alojamento')) need += 25
  if (area === 'saude' && problems.some((p) => p.id === 'prob_servico_em_falta_farmacia')) need += 30
  if (area === 'educacao' && problems.some((p) => p.id === 'prob_servico_em_falta_creche')) need += 25
  if (area === 'construcao' && problems.some((p) => p.kind === 'habitacao')) need += 20
  if ((area === 'comercio' || area === 'agricultura' || area === 'pecuaria') && problems.some((p) => p.kind === 'desemprego' && p.severity >= 2)) need += 15
  const alreadyTraining = state.residents.filter(
    (r) => r.alive && isStudent(r) && r.education?.courseArea === area,
  ).length
  need -= alreadyTraining * 14 // não formar cinco para a mesma vaga
  return need
}

/** Escolhe o curso de um jovem: necessidade da aldeia + personalidade + família. */
export function chooseCourse(state: WorldState, r: Resident): CourseArea {
  const p = r.personality
  const affinity: Record<CourseArea, number> = {
    saude: p.amabilidade * 0.35,
    educacao: p.amabilidade * 0.25 + p.conscienciosidade * 0.2,
    comercio: p.extroversao * 0.35,
    artes_graficas: p.abertura * 0.4,
    mar_pesca: r.likes.some((l) => /mar|praia|pesca/i.test(l)) ? 30 : p.abertura * 0.15,
    transportes: p.abertura * 0.2 + (100 - p.neuroticismo) * 0.1,
    agricultura: p.conscienciosidade * 0.25,
    pecuaria: p.amabilidade * 0.25 + p.conscienciosidade * 0.2,
    tecnologia: p.abertura * 0.3 + p.conscienciosidade * 0.15,
    construcao: p.conscienciosidade * 0.3,
    turismo: p.extroversao * 0.3 + p.abertura * 0.2,
  }
  const parentAreas = new Set<CourseArea>()
  for (const pid of r.parentIds) {
    const parent = state.residents.find((x) => x.id === pid)
    const a = parent && inferredArea(state, parent)
    if (a) parentAreas.add(a)
  }
  let best: CourseArea = 'comercio'
  let bestScore = -Infinity
  for (const def of COURSES) {
    // Variação determinística por pessoa: nem todos escolhem o mesmo.
    let h = 0
    const seed = `${r.id}|${def.area}`
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
    const jitter = (Math.abs(h) % 100) / 100 * 22
    const score = areaNeed(state, def.area) + affinity[def.area] + (parentAreas.has(def.area) ? 16 : 0) + jitter
    if (score > bestScore) { bestScore = score; best = def.area }
  }
  return best
}

function detachFromWork(state: WorldState, r: Resident): void {
  for (const srv of state.services) {
    srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
    if (srv.ownerId === r.id && r.age < 18) srv.ownerId = null
  }
}

/** Matricula um jovem (13-18) no secundário/profissional. */
export function enrolInCourse(state: WorldState, r: Resident, announce = true): void {
  const area = r.education?.courseArea ?? chooseCourse(state, r)
  const def = courseOf(area)
  const professional = area !== 'educacao' && area !== 'saude' && r.personality.conscienciosidade >= 45
  detachFromWork(state, r)
  r.education = {
    stage: professional ? 'profissional' : 'secundario',
    courseArea: area,
    courseName: def.courseName,
    progress: r.education?.progress ?? Math.max(0, Math.min(85, (r.age - 13) * 17)),
    startedAge: r.education?.startedAge ?? r.age,
    completedAreas: r.education?.completedAreas ?? [],
  }
  // Sem escola na aldeia, o percurso continua em casa — ninguém
  // «frequenta» um edifício que ainda não nasceu.
  const school = hasSchool(state)
  r.workplaceServiceId = school ? 'srv_escola' : null
  r.profession = `${g(r, 'Estudante', 'Estudante')} (${def.courseName.replace(/^Curso de /, '')})`
  if (announce) {
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${r.firstName} entrou no ${def.courseName}`,
      text: school
        ? `${r.name} terminou o ensino básico e segue agora o percurso académico: ${def.courseName}, com aulas na escola e estágio na aldeia. Só trabalha a tempo inteiro depois de se formar.`
        : `${r.name} terminou o ensino básico e segue agora o percurso académico: ${def.courseName}, a estudar em casa enquanto a aldeia não tem escola. Só trabalha a tempo inteiro depois de se formar.`,
      residentIds: [r.id],
      locationId: school ? 'escola' : r.homeId,
      isMilestone: true,
    })
    addMemory(state, r, {
      type: 'trabalho',
      summary: `Comecei o ${def.courseName}. É o meu caminho para um ofício na aldeia.`,
      importance: 7, valence: 6, locationId: school ? 'escola' : r.homeId,
    })
  }
}

/**
 * Garante o percurso académico de todos (migração de saves + mundo novo):
 * crianças no básico, jovens 13-18 em curso (nunca a trabalhar tempo
 * inteiro), adultos com qualificação inferida do ofício que já exercem.
 * Idempotente e sem apagar progresso.
 */
export function ensureEducation(state: WorldState): void {
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    const edu = r.education
    if (r.age < 6) {
      r.education = { stage: 'pre_escolar', progress: 0, completedAreas: edu?.completedAreas ?? [] }
    } else if (r.age <= 12) {
      detachFromWork(state, r)
      r.education = {
        stage: 'basico',
        progress: Math.round(((r.age - 6) / 7) * 100),
        completedAreas: edu?.completedAreas ?? [],
      }
      r.workplaceServiceId = hasSchool(state) ? 'srv_escola' : null
      if (!/estudante/i.test(r.profession)) r.profession = 'Estudante'
    } else if (r.age <= 18) {
      if (!edu || (edu.stage !== 'secundario' && edu.stage !== 'profissional')) {
        enrolInCourse(state, r, false)
      } else {
        // Mesmo já matriculado, garante que não ficou empregado tempo inteiro.
        const workingElsewhere = r.workplaceServiceId && r.workplaceServiceId !== 'srv_escola'
        if (workingElsewhere) detachFromWork(state, r)
        r.workplaceServiceId = hasSchool(state) ? 'srv_escola' : null
      }
    } else if (!edu || edu.stage === 'basico' || edu.stage === 'secundario' || edu.stage === 'profissional') {
      // Adulto: concluiu o percurso; qualificação do ofício que exerce.
      const area = edu?.courseArea ?? inferredArea(state, r)
      const completed = new Set<CourseArea>(edu?.completedAreas ?? [])
      if (area) completed.add(area)
      r.education = {
        stage: 'concluido',
        courseArea: area ?? undefined,
        courseName: area ? courseOf(area).courseName : undefined,
        progress: 100,
        completedAreas: [...completed],
        qualification: area ? g(r, courseOf(area).title[0], courseOf(area).title[1]) : undefined,
      }
      if (r.workplaceServiceId === 'srv_escola' && !isQualifiedFor(r, 'escola')) {
        r.workplaceServiceId = null
        if (/estudante/i.test(r.profession)) r.profession = 'A procurar trabalho'
      }
      r.educationLevel = Math.max(r.educationLevel ?? 0, 65)
    }
  }
}

/**
 * Melhor substituto formado para um serviço (reforma/morte do dono):
 * qualificado na área, funcionário da casa, desempregado, competente.
 */
export function findSuccessor(state: WorldState, srv: Service, excludeId?: string): Resident | null {
  const candidates = state.residents.filter((r) =>
    r.alive && !r.emigrated && r.id !== excludeId && r.age >= 18 && r.age < 66 &&
    !r.isClergy && !isStudent(r) &&
    !state.services.some((s) => s.ownerId === r.id && s.id !== srv.id),
  )
  let best: Resident | null = null
  let bestScore = 0
  for (const r of candidates) {
    let score = 0
    if (isQualifiedFor(r, srv.type)) score += 50
    if (srv.employeeIds.includes(r.id)) score += 30
    if (!r.workplaceServiceId) score += 20
    if (r.workplaceServiceId === srv.id) score += 10
    score += skillOf(r) / 5
    if (score > bestScore) { bestScore = score; best = r }
  }
  // Só substitui quem tem ligação real à área/casa; senão fica a vaga
  // aberta para um formando concluir o curso.
  return bestScore >= 40 ? best : null
}

/** Coloca um recém-formado: vaga de dono na área > funcionário > espera por ofício novo. */
export function assignGraduateCareer(state: WorldState, r: Resident): string {
  const areas = r.education?.completedAreas ?? []
  const types = new Set(areas.flatMap((a) => courseOf(a).serviceTypes))
  detachFromWork(state, r)

  const ownerVacancy = state.services.find((s) =>
    !s.permanentlyClosed && !s.ownerId && s.type !== 'igreja' && types.has(s.type))
  if (ownerVacancy) {
    ownerVacancy.ownerId = r.id
    r.workplaceServiceId = ownerVacancy.id
    r.profession = `Responsável (${ownerVacancy.name})`
    return `assumiu a responsabilidade de ${ownerVacancy.name}, substituindo quem saiu`
  }
  const hiring = state.services
    .filter((s) => !s.permanentlyClosed && s.type !== 'igreja' && types.has(s.type) && s.employeeIds.length < 3)
    .sort((a, b) => a.employeeIds.length - b.employeeIds.length)[0]
  if (hiring) {
    hiring.employeeIds.push(r.id)
    r.workplaceServiceId = hiring.id
    const area = areas.find((a) => courseOf(a).serviceTypes.includes(hiring.type)) ?? areas[0]
    r.profession = area ? `${g(r, courseOf(area).title[0], courseOf(area).title[1])} (${hiring.name})` : `Colaborador (${hiring.name})`
    return `começou a trabalhar em ${hiring.name}, na área em que se formou`
  }
  r.workplaceServiceId = null
  const area = areas[0]
  r.profession = area
    ? `${g(r, courseOf(area).title[0], courseOf(area).title[1])} (à procura de colocação)`
    : 'A procurar trabalho'
  return 'ficou à espera de colocação — pode propor um ofício novo à Junta'
}

/** Conclui o curso de um jovem que fez 18 e atingiu o progresso total. */
function completeCourse(state: WorldState, r: Resident): void {
  const edu = r.education!
  const area = edu.courseArea ?? chooseCourse(state, r)
  const def = courseOf(area)
  const completed = new Set(edu.completedAreas)
  completed.add(area)
  r.education = {
    ...edu,
    stage: 'concluido',
    progress: 100,
    completedAreas: [...completed],
    qualification: g(r, def.title[0], def.title[1]),
  }
  r.educationLevel = Math.max(r.educationLevel, 88)
  r.skillLevel = Math.max(skillOf(r), 55 + Math.round((r.personality.conscienciosidade - 50) / 5))
  shiftMood(r, 14)
  const placement = assignGraduateCareer(state, r)
  addDiaryEntry(state, {
    category: 'evolucao',
    title: `${r.firstName} concluiu o ${def.courseName} 🎓`,
    text: `${r.name} terminou o percurso académico e está ${g(r, 'formado', 'formada')} como ${r.education.qualification}. Para já, ${placement}.`,
    residentIds: [r.id],
    locationId: hasSchool(state) ? 'escola' : 'praca',
    isMilestone: true,
  })
  addMemory(state, r, {
    type: 'trabalho',
    summary: `Concluí o ${def.courseName}. Agora sou ${r.education.qualification?.toLowerCase()} a sério.`,
    importance: 9, valence: 9, locationId: hasSchool(state) ? 'escola' : r.homeId,
  })
}

/** Preenche vagas de dono com formados e coloca formados desempregados. */
export function fillVacancies(state: WorldState): void {
  for (const srv of state.services) {
    if (srv.permanentlyClosed || srv.ownerId || srv.type === 'igreja') continue
    const successor = findSuccessor(state, srv)
    if (!successor) continue
    detachFromWork(state, successor)
    srv.ownerId = successor.id
    successor.workplaceServiceId = srv.id
    successor.profession = `Responsável (${srv.name})`
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${successor.firstName} assumiu ${srv.name}`,
      text: `${successor.name}, com formação na área, passou a ser responsável por ${srv.name} — a aldeia forma os seus próprios substitutos.`,
      residentIds: [successor.id],
      locationId: srv.locationId,
      isMilestone: true,
    })
  }
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.age < 18 || r.workplaceServiceId || isStudent(r)) continue
    if ((r.education?.completedAreas.length ?? 0) === 0) continue
    if (/reformad/i.test(r.profession)) continue
    assignGraduateCareer(state, r)
  }
}

/** Passo diário: progresso escolar, conclusões e vagas. */
export function stepEducation(state: WorldState, newDay: boolean): void {
  if (!newDay) return
  ensureEducation(state)
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || !r.education) continue
    const edu = r.education
    if (edu.stage === 'basico') {
      edu.progress = Math.min(100, edu.progress + 100 / (7 * 365))
      r.educationLevel = Math.min(60, (r.educationLevel ?? 0) + 0.05)
    } else if (edu.stage === 'secundario' || edu.stage === 'profissional') {
      const startedAge = edu.startedAge ?? 13
      const years = Math.max(1, 18.2 - startedAge)
      const diligence = 0.8 + (r.personality.conscienciosidade + r.personality.abertura) / 250
      edu.progress = Math.min(r.age >= 18 ? 100 : 99, edu.progress + (100 / (years * 365)) * diligence)
      r.educationLevel = Math.min(92, Math.max(r.educationLevel ?? 0, 55 + edu.progress * 0.4))
      // Competência cresce com a formação (aula + estágio), com tecto de formando.
      const cap = 30 + edu.progress * 0.4
      if (skillOf(r) < cap) r.skillLevel = Math.min(cap, skillOf(r) + 0.08 * diligence)
      if (r.age >= 18 && edu.progress >= 100) completeCourse(state, r)
    }
  }
  fillVacancies(state)
}

export type { EducationState }
