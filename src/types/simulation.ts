// Tipos centrais da simulação "Aldeia Viva" (v2)

/** Estações do ano em Portugal */
export type Season = 'primavera' | 'verao' | 'outono' | 'inverno'

/** Fases luminosas do dia */
export type DayPhase = 'madrugada' | 'amanhecer' | 'dia' | 'por_do_sol' | 'noite'

/** Condições meteorológicas suportadas */
export type WeatherCondition =
  | 'sol'
  | 'nublado'
  | 'chuva'
  | 'temporal'
  | 'nevoeiro'
  | 'onda_calor'
  | 'onda_frio'

/** Localização geográfica para a meteorologia real (Open-Meteo) */
export interface WeatherLocation {
  name: string
  lat: number
  lon: number
}

/** Estado do relógio e calendário simulado (1 tick = 1 hora) */
export interface SimClock {
  /** Total de horas desde o início da simulação */
  totalTicks: number
  /** Hora do dia (0-23) */
  hour: number
  /** Dia do mês (calendário real) */
  day: number
  /** Dia da semana (0 = Domingo, 6 = Sábado) */
  weekday: number
  /** Mês (1-12) */
  month: number
  /** Ano simulado (ex.: 2026) */
  year: number
  season: Season
  dayPhase: DayPhase
  /** Intensidade de luz natural entre 0 (noite fechada) e 1 (meio-dia) */
  ambientLight: number
  /** Progresso do sol no horizonte (0 a 1 durante o dia) */
  sunProgress: number
  /** Nome do feriado ou festa atual, se existir */
  activeHoliday: string | null
  /** Tipo de decoração associada ao feriado atual */
  holidayDecoration: HolidayDecoration | null
  /** Indica se a festa ao ar livre está adiada devido ao tempo */
  holidayPostponed: boolean
}

export type HolidayDecoration = 'sao_joao' | 'natal' | 'carnaval' | 'pascoa' | 'arraial' | 'ano_novo'

/** Estado meteorológico dinâmico (real via Open-Meteo ou simulado em fallback) */
export interface WeatherState {
  condition: WeatherCondition
  /** Temperatura atual em graus Celsius */
  temperature: number
  /** Velocidade do vento em km/h */
  windKmh: number
  /** Precipitação (0 a 1) */
  rainIntensity: number
  /** Densidade do nevoeiro (0 a 1) */
  fogIntensity: number
  /** Horas restantes para a condição atual tender a mudar (no modo simulado) */
  durationLeft: number
  /** Fonte atual da meteorologia */
  source: 'open-meteo' | 'simulado'
  /** Última vez que a API Open-Meteo respondeu (timestamp real ms) */
  lastFetchedMs: number | null
  /** Nascer do sol real (hora decimal ex: 7.8) */
  realSunriseHour: number | null
  /** Pôr do sol real (hora decimal ex: 17.3) */
  realSunsetHour: number | null
  /** Modificadores calculados para o motor de decisão e serviços */
  beachPenalty: number
  cafeBonus: number
  fishingMultiplier: number
  illnessRiskMultiplier: number
  moodDelta: number
  isSevereStorm: boolean
}

/** Tipos de locais existentes no mapa de Valadares */
export type LocationType =
  | 'casa'
  | 'cafe'
  | 'padaria'
  | 'mercado'
  | 'escola'
  | 'centro_saude'
  | 'igreja'
  | 'praca'
  | 'praia'
  | 'oficina_grafica'
  | 'paragem_autocarro'
  | 'estacao_comboio'
  | 'cais'
  | 'cemiterio'
  | 'pesca'
  | 'agua'
  | 'luz'
  | 'quinta'
  | 'pecuaria'
  | 'horta'
  | 'quinta'
  | 'pecuaria'
  | 'junta'

/** Ponto de coordenadas na grelha lógica do mapa */
export interface GridPoint {
  x: number
  y: number
}

/** Local interativo do mapa */
export interface Location {
  id: string
  name: string
  type: LocationType
  x: number
  y: number
  w: number
  h: number
  doorX: number
  doorY: number
  capacity: number
  serviceId?: string
  residentIds?: string[]
  facadeColor?: string
  accentColor?: string
  builtYear?: number
  /** Habitação: moradia unifamiliar ou prédio de apartamentos (vários agregados). */
  housingKind?: 'moradia' | 'apartamentos'
  /** Pisos/frações quando housingKind='apartamentos'. */
  floors?: number
  units?: number
  /** Ano em que a moradia antiga deu lugar ao prédio. */
  apartmentYear?: number
  /** Nome da casa demolida, preservado na história do lugar. */
  replacedHouseName?: string
  isOutdoor: boolean
  description: string
}

/** Ligação navegável entre dois locais */
export interface PathEdge {
  from: string
  to: string
  waypoints: GridPoint[]
  distance: number
}

/** Tipos de serviços comunitários */
export type ServiceType =
  | 'padaria'
  | 'cafe'
  | 'mercado'
  | 'centro_saude'
  | 'escola'
  | 'oficina_grafica'
  | 'pesca'
  | 'igreja'
  | 'autocarro'
  | 'agua'
  | 'luz'
  | 'quinta'
  | 'pecuaria'

/** Item em stock num serviço */
export interface ServiceStockItem {
  id: string
  name: string
  quantity: number
  maxQuantity: number
  unitPrice: number
  restockCost: number
}

/** Serviço local com dono, funcionários, horários e contabilidade */
export interface Service {
  id: string
  name: string
  type: ServiceType
  locationId: string
  ownerId: string | null
  employeeIds: string[]
  openHour: number
  closeHour: number
  openDays: number[]
  isOpen: boolean
  closedReason: string | null
  stock: Record<string, ServiceStockItem>
  cash: number
  hourlyWage: number
  serviceFee: number
  dailyRevenue: number
  dailyExpenses: number
  todayCustomerIds: string[]
  totalCustomers: number
  insolvencyDays: number
  permanentlyClosed: boolean
  /** Quartos de alojamento (pensão/hotel/alojamento local); ausente = sem hospedagem */
  lodgingRooms?: number
  /** Últimos 7 dias fechados (receita/despesas/clientes) p/ diagnóstico */
  recentDays?: { revenue: number; expenses: number; customers: number }[]
  /** Histórico de subsídios da Junta (limite/cooldown — não recorrente) */
  subsidyHistory?: { tick: number; outcome: 'aprovado' | 'recusado' | 'expirado'; amount: number }[]
  /** Encerrado e à venda: outro habitante pode propor à Junta adquiri-lo */
  forSale?: { sinceTick: number; price: number; reason: string; previousOwnerId: string | null; lastProposalTick: number } | null
  /** Ajuste de equipa à demanda (contrata/despede com histerese) */
  staffing?: { lastChangeTick?: number; excessDays?: number; lastDemand?: number; lastCapacity?: number }
  /** Contas mensais das redes de água/luz: receita das faturas e despesas
   *  de exploração do ciclo, para apurar o lucro e a parte da Junta. */
  /** Mês da última fatura emitida pela rede (água/luz); ausente = nunca faturou */
  utilityBilledMonthKey?: string
  utilityBilledDayKey?: string
  /** Mês do último financiamento da Junta (saúde/educação) */
  publicFundedMonthKey?: string
  publicFundedDayKey?: string
  /** Financiamento diário em atraso quando a Junta não tinha saldo. */
  publicFundingDue?: number
  /** Faturas de água/luz por cobrar, por casa/edifício — parcial não é perdão. */
  utilityArrears?: Record<string, number>
  /** Parte da Junta no lucro da rede ainda por transferir (teto/caixa). */
  utilityShareDue?: number
  /** Salários/levantamento acumulados por pagar no fim do dia. */
  payrollDue?: Record<string, number>
  utilityAccounts?: {
    monthKey: string
    dayKey?: string
    revenue: number
    expenses: number
    lastMonthKey?: string
    lastDayKey?: string
    lastProfit?: number
    lastShare?: number
  }
}

/** Traços Big Five simplificados (0 a 100) */
export interface BigFive {
  abertura: number
  conscienciosidade: number
  extroversao: number
  amabilidade: number
  neuroticismo: number
}

/** Temperamento dominante */
export type Temperament =
  | 'calmo'
  | 'impulsivo'
  | 'melancolico'
  | 'alegre'
  | 'reservado'
  | 'sociavel'

/** Necessidades do residente (0 = crítico/vazio, 100 = totalmente satisfeito) */
export interface Needs {
  fome: number
  sono: number
  energia: number
  saude: number
  dinheiro: number
  socializacao: number
  diversao: number
  proposito: number
}

/** Tipo de ícone de estado exibido acima do sprite */
export type StatusIcon =
  | 'none'
  | 'sleeping'
  | 'working'
  | 'sick'
  | 'in_love'
  | 'eating'
  | 'socializing'
  | 'grieving'
  | 'fishing'
  | 'studying'
  | 'praying'
  | 'traveling'

/** Fases de vida */
export type LifeStage = 'bebe' | 'crianca' | 'jovem' | 'adulto' | 'idoso'

/** Ligação interpessoal unilateral ou sincronizada */
export interface Relationship {
  targetId: string
  /** Amizade (-100 a 100) */
  friendship: number
  /** Amor/romance (0 a 100) */
  romance: number
  /** Rivalidade/ressentimento (0 a 100) */
  rivalry: number
  /** Grau familiar, se houver */
  familyRole?: 'conjuge' | 'pai' | 'mae' | 'filho' | 'filha' | 'irmao' | 'irma' | 'avo'
  /** Se já houve um convite/promessa pendente */
  pendingPromise?: string | null
  /** Tick em que a promessa foi feita (para verificar cumprimento/falha) */
  promiseTick?: number | null
  /** Local combinado na promessa */
  promiseLocationId?: string | null
  /** Último tick em que interagiram */
  lastInteractionTick: number
}

/** Categoria de memória episódica */
export type MemoryType =
  | 'social'
  | 'romance'
  | 'conflito'
  | 'servico'
  | 'doenca'
  | 'familia'
  | 'luto'
  | 'trabalho'
  | 'evento'
  | 'tempo'

/** Registo de memória episódica */
export interface Memory {
  id: string
  tick: number
  year: number
  day: number
  month: number
  type: MemoryType
  summary: string
  importance: number
  valence: number
  relatedResidentId?: string
  locationId?: string
}

export interface Reflection { tick:number; text:string; sentiment:number; aboutResidentId?:string }
/** Estado de gravidez */
export interface PregnancyState {
  partnerId: string
  monthsRemaining: number
  conceivedTick: number
}

/** Aparência pixel-art determinística */
export interface ResidentAppearance {
  skinTone: string
  hairColor: string
  shirtColor: string
  pantsColor: string
  hairStyle: 'curto' | 'comprido' | 'careca' | 'caracol' | 'lenco'
  hasHat?: boolean
}

/** Agente residente da aldeia */
export type ArrivalKind = 'fundador'|'colono'|'nascimento'|'visitante'|'migracao'|'mudanca'|'habitante_inicial'

/** Como um habitante cá chegou: quem/quando/de onde/como/porquê. */
export interface ResidentArrival {
  tick: number
  year: number
  month: number
  day: number
  hour: number
  kind: ArrivalKind
  origin: string
  transport: string
  reason: string
  companionNames?: string[]
  homeName?: string
}

export interface Resident {
  id: string
  name: string
  firstName: string
  lastName: string
  gender: 'F' | 'M'
  age: number
  birthMonth: number
  birthDay: number
  birthYear: number
  deathYear?: number
  deathCause?: string
  alive: boolean
  emigrated: boolean
  /** Indica membro do clero (ex.: Padre Joaquim) — evita casamentos sem sentido narrativo */
  isClergy?: boolean
  lifeStage: LifeStage
  profession: string
  homeId: string
  workplaceServiceId: string | null
  money: number
  mood: number
  personality: BigFive
  temperament: Temperament
  values: string[]
  likes: string[]
  fears: string[]
  lifeGoal: string
  needs: Needs
  isSick: boolean
  sicknessSeverity: number
  sicknessTicksLeft: number
  griefTicksLeft: number
  pregnancy: PregnancyState | null
  parentIds: string[]
  partnerId: string | null
  isMarried: boolean
  childIds: string[]
  locationId: string
  targetLocationId: string
  x: number
  y: number
  currentPath: GridPoint[]
  currentAction: string
  statusIcon: StatusIcon
  relationships: Record<string, Relationship>
  memories: Memory[]
  reflections?: Reflection[]
  knownRumorIds: string[]
  workStreak: number
  appearance: ResidentAppearance
  educationLevel: number
  skillLevel?: number
  /** Percurso académico (básico -> curso por área -> qualificação) */
  education?: EducationState
  /** Registo de chegada à aldeia (quem/quando/de onde/como). */
  arrival?: ResidentArrival
}

/** Áreas de formação / ofícios da aldeia */
export type CourseArea =
  | 'saude' | 'educacao' | 'comercio' | 'artes_graficas' | 'mar_pesca'
  | 'transportes' | 'agricultura' | 'pecuaria' | 'tecnologia' | 'construcao' | 'turismo'

export type EducationStage = 'pre_escolar' | 'basico' | 'secundario' | 'profissional' | 'concluido'

export interface EducationState {
  stage: EducationStage
  /** Curso atual (13-18) */
  courseArea?: CourseArea
  courseName?: string
  /** Progresso do curso atual 0-100 */
  progress: number
  startedAge?: number
  /** Áreas concluídas (qualificações) */
  completedAreas: CourseArea[]
  qualification?: string
}

/** Conversa ativa exibida em balões no mapa */
export interface ActiveDialogue {
  id: string
  tick: number
  ttlTicks: number
  locationId: string
  x: number
  y: number
  speakerId: string
  speakerName: string
  listenerId: string
  listenerName: string
  lines: { speakerId: string; text: string }[]
  topic: string
  consequence?: string
}

/** Rumor/notícia que circula pela aldeia e pode distorcer-se */
export interface Rumor {
  id: string
  originTick: number
  subjectResidentId?: string
  originalText: string
  currentText: string
  distortionLevel: number
  knownByIds: string[]
  importance: number
}

/** Tipos de eventos emergentes */
export type VillageEventType =
  | 'festa'
  | 'avaria'
  | 'surto_doenca'
  | 'greve_autocarro'
  | 'peixe_escasso'
  | 'turistas_verao'
  | 'eleicoes_junta'
  | 'temporal_maritimo'
  | 'novo_negocio'
  | 'nova_casa'
  | 'lotaria'

/** Evento emergente ativo na aldeia */
export interface VillageEvent {
  id: string
  type: VillageEventType
  title: string
  description: string
  startTick: number
  durationTicks: number
  remainingTicks: number
  affectedServiceId?: string
  electedPresidentId?: string
}

/** Categoria de entrada do Diário da Aldeia */
export type DiaryCategory =
  | 'conversa'
  | 'evento'
  | 'economia'
  | 'relacao'
  | 'nascimento'
  | 'gravidez'
  | 'morte'
  | 'casamento'
  | 'saude'
  | 'tempo'
  | 'evolucao'
  | 'destino'
  | 'governo'
  | 'visitante'

/** Registo da crónica automática */
export interface DiaryEntry {
  id: string
  tick: number
  year: number
  month: number
  day: number
  hour: number
  category: DiaryCategory
  title: string
  text: string
  residentIds: string[]
  locationId?: string
  isMilestone: boolean
}

/** Resumo automático diário ("Resumo de hoje/ontem") */
export interface DailySummary {
  id: string
  dateKey: string
  year: number
  month: number
  day: number
  headline: string
  narrative: string
  weatherSummary: string
  holiday: string | null
  births: number
  deaths: number
  marriages: number
  notableEvents: string[]
}

/** Edição semanal da Gazeta da aldeia */
export interface NewspaperEdition {
  id: string
  editionNumber: number
  year: number
  month: number
  day: number
  dateRange: string
  villageName: string
  leadHeadline: string
  leadBody: string
  highlights: string[]
  weatherNote: string
  economyNote: string
}

/** Snapshot visual do mapa guardado no álbum diário */
export interface PhotoSnapshot {
  id: string
  dateKey: string
  label: string
  year: number
  month: number
  day: number
  dataUrl: string
  caption: string
}

/** Legado: ações da antiga Mão do Destino (só para migração de saves) */
export type DestinyAction = 'temporal' | 'turistas' | 'lotaria' | 'avaria' | 'visita'

/** Tipos de visitante externo (v3) */
export type VisitorKind = 'parente'|'turista'|'circo'|'feirante'|'musico'|'emigrante'|'tecnico'|'noivo'
export type VisitorFrequency = 'raro'|'normal'|'frequente'
/** Visitante externo presente na aldeia */
export interface Visitor {
 id:string; name:string; firstName:string; lastName:string; gender:'F'|'M'; age:number;
 kind:VisitorKind; origin:string; reason:string; transport:'comboio'|'barco'|'carrinha';
 arrivalTick:number; departureTick:number; hostResidentId:string|null; lodgingLocationId:string;
 locationId:string; x:number; y:number; money:number; spent:number; temperament:Temperament;
 status:'a_chegar'|'presente'|'a_partir'; knownFace:boolean; promiseToReturn:boolean;
 /** Onde dorme: casa do anfitrião, serviço de alojamento pago, ou sem cama */
 lodgingStatus?:'anfitriao'|'hospedado'|'sem_cama'; lodgingServiceId?:string|null;
 /** Conforto da estadia 0-100; sem cama cai e encurta a visita */
 comfort?:number; lodgingPaid?:number; complainedLodging?:boolean;
}

/** Legado da Mão do Destino: pontos antigos convertem em orçamento da Junta */
export interface WallPost { id:string; tick:number; residentId:string; residentName:string; text:string; mood:number; likes:number; comments:{residentName:string;text:string}[] }
export type ProposalKind = 'nova_casa'|'apartamentos'|'novo_servico'|'obras'|'subsidio_servico'|'ajuda_residente'|'festa'|'alojamento'|'compra_servico'|'evento_inicial'
/** Consulta pública antes da deliberação (apoio/oposição com razões). */
export interface PublicOpinion { support:number; oppose:number; undecided:number; supportPct:number; reasons:{residentName:string;stance:'apoia'|'opoe-se';text:string}[] }
/** Pedido de um habitante ao Governo Local (Junta), para aprovar/rejeitar. */
export interface DecisionCard { id:string; tick:number; expiresTick:number; title:string; body:string; approveLabel:string; rejectLabel:string; kind:ProposalKind; targetId?:string; cost:number; requesterId?:string; requesterName?:string; budgetCost?:number; consequence?:string; businessId?:string; facts?:string[]; rejectConsequence?:string; publicOpinion?:PublicOpinion;
  /** Evento inicial A/B: aprovar = opção A, recusar = opção B (ambas válidas). */
  earlyEventId?:string; rejectBudgetCost?:number;
  /** Tick em que a Assembleia da Aldeia vota autonomamente esta proposta. */
  voteTick?:number }
/** Orientação política/económica de um candidato ou Presidente da Junta. */
export type PresidentPlatform = 'social' | 'empreendedor' | 'austeridade' | 'comunitario'
/** Veredito real após avaliar os efeitos de uma decisão coletiva. */
export type OutcomeVerdict = 'sucesso' | 'misto' | 'falha'
export interface OutcomeBaseline {
  budget: number
  avgHappiness: number
  avgHealth: number
  sickCount: number
  openServices: number
  housingOccupancyPct: number
  targetServiceCash?: number
  targetResidentMoney?: number
  gini: number
}
export interface OutcomeEvaluation {
  tick: number
  verdict: OutcomeVerdict
  summary: string
  approvalDelta: number
}
export interface AutonomousVoteRecord {
  id: string
  tick: number
  title: string
  kind: DecisionCard['kind'] | 'imposto'
  decision: 'aprovado' | 'recusado' | 'opcao_a' | 'opcao_b'
  cost: number
  votesFor: number
  votesAgainst: number
  abstentions: number
  turnoutPct: number
  presidentId: string | null
  presidentName: string
  presidentStance: 'sim' | 'nao'
  summary: string
  topVoices: { residentName: string; stance: 'sim' | 'nao'; reason: string }[]
  targetId?: string
  businessId?: string
  baseline: OutcomeBaseline
  evaluateAfterTick: number
  evaluation?: OutcomeEvaluation
}
export interface ElectionCandidateResult {
  residentId: string
  name: string
  platform: PresidentPlatform
  votes: number
  votePct: number
  promise?: string
}
export interface ElectionRecord {
  id: string
  tick: number
  year: number
  kind: 'eleicao' | 'eleicao_antecipada' | 'mocao_censura'
  winnerId: string | null
  winnerName: string
  winnerPlatform?: PresidentPlatform
  turnoutPct: number
  totalVoters: number
  candidates: ElectionCandidateResult[]
  summary: string
  impeachedPresidentName?: string
  votesToRemove?: number
  votesToKeep?: number
}
/** Governo Local: orçamento da Junta e registo de deliberações. */
export interface TaxReport { monthKey:string; dayKey?:string; rate:number; residentTax:number; serviceTax:number; total:number; taxpayers:number; servicesTaxed:number; exempt:number; budgetAfter:number; satisfaction:number }
export type GovernmentRequestStatus = 'por_aprovar'|'aprovado'|'aguardar'|'recusado'
/** Registo permanente de um pedido à Junta — nunca se perde:
 *  sem resposta ou sem orçamento fica «a aguardar», não desaparece. */
export interface GovernmentRequest { id:string; title:string; requesterName?:string; requesterId?:string; kind?:ProposalKind; businessId?:string; targetId?:string; cost:number; status:GovernmentRequestStatus; tick:number; updatedTick:number; note?:string; /** Cartão completo, para responder na lista mesmo depois de expirar. */ card?:DecisionCard; /** Tick em que o jogador tocou «Aguardar»: o aviso sai do ecrã
   *  principal e não é reapresentado, mas o pedido fica na lista. */ noticeSnoozedTick?:number }
export interface GovernmentState { budget:number; monthlyGrant:number; lastGrantMonthKey:string; totalApproved:number; totalRejected:number; totalExpired:number; history:{tick:number;title:string;outcome:'aprovada'|'rejeitada'|'expirada';cost:number}[]; taxRate?:number; lastTaxMonthKey?:string; lastGrantDayKey?:string; lastTaxDayKey?:string; totalTaxCollected?:number; taxSatisfaction?:number; lastTaxReport?:TaxReport|null; taxHistory?:TaxReport[];
  /** Presidente interino (adulto mais velho) — separado do eleito (WorldState.juntaPresidentId). */
  interimPresidentId?: string|null;
  /** Ano da última eleição ganha; null/ausente = ainda nunca houve eleição. */
  presidentElectedYear?: number|null;
  /** Ano da próxima eleição (12 de outubro): primeira no outubro seguinte à fundação. */
  nextElectionYear?: number;
  /** Cooldown por tipo de proposta rejeitada/expirada: chave -> tick até ao qual não volta. */
  proposalCooldowns?: Record<string, number>;
  /** Livro de caixa da Junta: entradas (+) e saídas (−), mais recente primeiro. */
  ledger?: { tick:number; label:string; amount:number }[];
  /** Mês da última cobrança de água/luz e financiamento de saúde/educação. */
  lastPublicServicesMonthKey?: string; lastPublicServicesDayKey?: string;
  /** Lista de pedidos com estado (por aprovar/aprovado/aguardar/recusado). */
  requests?: GovernmentRequest[];
  /** Empréstimos da Junta a negócios (reembolso mensal; essenciais são a fundo perdido). */
  loans?: JuntaLoan[];
  /** Subsídio do Governo (legislativo) para a Junta: instalação na
   *  fundação + transferência mensal + prémio do objetivo inicial.
   *  Cada entrada fica também no livro de caixa. */
  legislativeSubsidy?: { foundingGrant:number; totalReceived:number; lastMonthKey?:string; lastDayKey?:string; objectiveBonus?:number };
  /** Autonomia total dos habitantes: true por omissão. */
  autonomyMode?: boolean;
  /** Plataforma eleitoral do atual Presidente da Junta. */
  presidentPlatform?: PresidentPlatform;
  /** Aprovação popular do Presidente (0–100%). */
  presidentApproval?: number;
  /** Contagem de decisões avaliadas como sucesso/falha no mandato atual. */
  presidentGoodDecisions?: number;
  presidentBadDecisions?: number;
  /** IDs de presidentes destituídos (impedidos de recandidatura imediata). */
  impeachedIds?: string[];
  lastTaxReviewTick?: number;
  lastImpeachmentTick?: number;
  /** Registo das votações autónomas e respetiva avaliação real de resultados. */
  autonomousVotes?: AutonomousVoteRecord[];
  /** Histórico de eleições e moções de censura. */
  electionHistory?: ElectionRecord[];
}
/** Empréstimo da Junta a um negócio: sem juros, prestação mensal da caixa. */
export interface JuntaLoan { id:string; serviceId:string; serviceName:string; borrowerName:string; principal:number; outstanding:number; monthlyPayment:number; dailyPayment?:number; startTick:number; lastPaymentMonthKey:string; lastPaymentDayKey?:string; missedPayments:number; status:'ativo'|'liquidado'|'incumprimento' }
export interface Achievement { id:string; title:string; description:string; tick:number }
/** Campanha publicitária num painel (billboard) produzido pela Oficina Gráfica */
export interface BillboardCampaign {
  id:string; serviceId:string; serviceName:string; slogan:string; priceLabel:string
  color:string; panelId:string; startTick:number; endTick:number; cost:number
  special?:string
}
export interface DestinyState {
  points: number
  maxPoints: number
  lastRegenRealMs: number
  cooldownUntilRealMs: number
  totalInterventions: number
}

/** Relatório devolvido após catch-up offline ("Enquanto estiveste fora...") */
export interface AwaySummary {
  realElapsedMs: number
  simulatedHours: number
  simulatedDays: number
  births: string[]
  deaths: string[]
  marriages: string[]
  highlights: string[]
}

/** Ponto histórico diário para gráficos de evolução */
export interface StatsSnapshot {
  tick: number
  year: number
  month: number
  day: number
  label: string
  population: number
  avgWealth: number
  avgHappiness: number
  avgHealth: number
  openServices: number
  totalCashCirculation: number
  sickCount: number
  housesCount: number
}

/** Parâmetros configuráveis pelo utilizador */
export type BiomeId = 'costa' | 'montanha' | 'planicie' | 'floresta'

/** Identidade/recursos da aldeia — base para rede multi-aldeia e comércio futuro. */
export interface VillageProfile {
  id: string
  biome: BiomeId
  foundedAtRealMs: number
  /** Ano simulado da fundação — base do calendário por gerações (25 anos). */
  foundedYear?: number
  /** Stock inicial/especialidades (peixe, queijo, cereais, madeira…) p/ comércio entre aldeias. */
  resources: Record<string, number>
  specialties: string[]
  lacks: string[]
  /** IDs de aldeias parceiras (futuro: rede multi-aldeia). */
  tradePartners: string[]
  /** Seed do layout procedural — cada aldeia tem desenho único. */
  layoutSeed?: number
  layoutFingerprint?: string
  /** Gentílico dos habitantes, no plural (ex.: valadarenses). */
  demonym?: string
  /** Fundação por colonos: chegadas programadas (só aldeias novas).
   *  Arranque guiado: objetivo «serviços mínimos em 7 dias» e eventos
   *  de escolha A/B nos primeiros 14 dias. */
  founding?: {
    nextArrivalTick: number; arrivals: number; earlyEvents?: number
    startedTick?: number
    objectiveDeadlineTick?: number
    objectiveCompletedTick?: number
    objectiveBonusPaid?: boolean
    earlyChoiceIndex?: number
    lastEarlyChoiceTick?: number
    /** Horta comunitária semeada (evento inicial A): lote próprio
     *  afastado da aldeia, visível no mapa e a produzir comida. */
    communityGarden?: { sinceTick:number; lastHarvestTick?:number; harvests:number; foodKg:number }
  }
}

export interface ResidentSetupOverride {
  firstName?: string
  temperament?: Temperament
  /** Personalidade (Big Five) gerada/escolhida na fundação. */
  personality?: BigFive
}
export interface VillageSetup {
  villageName: string
  /** Gentílico dos habitantes (ex.: valadarenses); sugerido se omitido. */
  demonym?: string
  biome: BiomeId
  residentOverrides?: ResidentSetupOverride[]
  knownLayoutFingerprints?: string[]
}

export interface SimulationConfig {
  biome?: BiomeId
  /** Probabilidade horária base de adoecer */
  illnessProbability: number
  /** Probabilidade de um rumor se distorcer ao ser contado */
  rumorDistortionChance: number
  /** Taxa de deriva de personalidade em eventos marcantes */
  traitDriftRate: number
  /** Localização da meteorologia real (Open-Meteo) */
  weatherLocation: WeatherLocation
  /** Máximo de entradas não-marco no diário */
  maxDiaryEntries: number
  /** Máximo de memórias por residente */
  maxMemoriesPerResident: number
  visitorFrequency: VisitorFrequency
  maxVisitors: number
  circusEnabled: boolean
  touristsEnabled: boolean
}

/** Dados para adicionar um residente manualmente */
export interface NewResidentInput {
  firstName: string
  lastName: string
  gender: 'F' | 'M'
  age: number
  profession: string
  homeId: string
  workplaceServiceId: string | null
  temperament: Temperament
  lifeGoal: string
  /** Chegada registada (origem/transporte/motivo); sem isto, gera-se. */
  arrival?: { kind: ArrivalKind; origin: string; transport: string; reason: string; companionNames?: string[] }
  /** Família que chega junta: uma só entrada no diário, feita por quem chama. */
  suppressArrivalDiary?: boolean
}

/** Estado completo e serializável do mundo */
export interface WorldState {
  version: number
  /** Nome personalizável da aldeia */
  villageName: string
  seed: number
  rngState: number
  config: SimulationConfig
  /**
   * Âncora real (ms) do início da hora simulada atual. O ritmo é único
   * (1 hora real = 1 dia na aldeia); esta âncora alimenta o relógio vivo
   * e o catch-up enquanto a aldeia esteve fechada.
   */
  lastRealTimestampMs: number
  clock: SimClock
  weather: WeatherState
  mapWidth: number
  mapHeight: number
  locations: Location[]
  edges: PathEdge[]
  services: Service[]
  residents: Resident[]
  visitors: Visitor[]
  activeDialogues: ActiveDialogue[]
  /** Memória anti-repetição dos diálogos-template (fragmentos e temas recentes). */
  dialogueMemory?: { recentFragments: string[]; recentTopics: string[] }
  rumors: Rumor[]
  activeEvents: VillageEvent[]
  diary: DiaryEntry[]
  dailySummaries: DailySummary[]
  newspapers: NewspaperEdition[]
  photos: PhotoSnapshot[]
  destiny: DestinyState
  government?: GovernmentState
  statsHistory: StatsSnapshot[]
  juntaPresidentId: string | null
  counters: {
    diary: number
    memory: number
    dialogue: number
    rumor: number
    event: number
    house: number
    resident: number
    service: number
    summary: number
    newspaper: number
    photo: number
    visitor: number
  }
  todayCashCirculation: number
  lastStatsDayKey: string
  recentNews: string[]
  wallPosts?: WallPost[]
  pendingDecision?: DecisionCard|null
  lastDecisionTick?: number
  achievements?: Achievement[]
  campaign?: { year:number; candidateIds:string[]; promises:Record<string,string> }|null
  billboards?: BillboardCampaign[]
  /** Procura de alojamento não satisfeita (visitantes sem cama) */
  lodgingStats?: { unmetVisitors:number; unmetNights:number; lastUnmetTick:number; totalLodgingRevenue:number }
  /** Pressões/problemas detetados automaticamente a partir dos dados da aldeia */
  villageProblems?: VillageProblem[]
  villageProfile?: VillageProfile
  /** Interação com outras aldeias (comércio, migrações, ideias) */
  interVillage?: InterVillageState
  /** Registo diário dos fluxos da Roda Económica entre sectores */
  economicWheel?: EconomicWheelState
  /** Lotaria voluntária da aldeia (receita para a Junta + prémios acumulados) */
  lottery?: LotteryState
}

export interface LotteryTicket {
  residentId: string
  residentName: string
  numbers: number[]
}

export interface LotteryDraw {
  drawNumber: number
  tick: number
  day: number
  month: number
  year: number
  drawnNumbers: number[]
  ticketsSold: number
  revenue: number
  prizePaid: number
  winnerId: string | null
  winnerName: string | null
  jackpotAfter: number
}

export interface LotteryState {
  drawCount: number
  jackpot: number
  totalTicketsSold: number
  totalRevenue: number
  totalPrizesPaid: number
  totalCouncilNet: number
  currentTickets: LotteryTicket[]
  history: LotteryDraw[]
}

export type EconomicSector = 'primario' | 'transformacao' | 'comercio' | 'habitantes' | 'junta'

export interface EconomicWheelFlow {
  from: EconomicSector
  to: EconomicSector
  label: string
  amount: number
  quantity?: number
  unit?: string
}

export interface EconomicWheelState {
  dayKey: string
  todayFlows: EconomicWheelFlow[]
  lastDayFlows: EconomicWheelFlow[]
  todayVolume: number
  lastDayVolume: number
}

/** Tipos de troca entre aldeias reais (rede Neon) ou vizinhas procedurais. */
export type ExchangeKind = 'comercio' | 'migracao' | 'ideia'

/** Parceira conhecida (aldeia real da rede ou vizinha procedural). */
export interface PartnerVillage {
  id: string
  name: string
  biome: BiomeId
  specialties: string[]
  lacks: string[]
  population: number
  real: boolean
}

/** Troca proposta/recebida entre aldeias (validada no servidor). */
export interface VillageExchange {
  id: string
  kind: ExchangeKind
  fromVillageId: string
  fromVillageName: string
  fromBiome: BiomeId
  toVillageId: string
  toVillageName: string
  /** comercio: bem exportado, quantidade e preço total (€) */
  good?: string
  quantity?: number
  price?: number
  transport?: 'comboio' | 'barco' | 'autocarro' | 'carrinha'
  /** comercio: quem produziu (serviço e trabalhadores reais) */
  originName?: string
  /** migracao: retrato do habitante que se muda (com memória/família) */
  resident?: Resident
  /** ideia/rumor: texto partilhado */
  text?: string
  authorName?: string
  createdTick?: number
}

export interface InterVillageState {
  partners: PartnerVillage[]
  /** Habitante nomeado como gestor do entreposto / mercado inter-aldeias */
  managerResidentId?: string | null
  /** IDs de trocas recebidas já aplicadas (nunca aplicar duas vezes) */
  processedExchangeIds: string[]
  /** Último dia simulado (chave) com comércio/migração/ideia enviados */
  lastTradeDayKey: string
  lastMigrationDayKey: string
  lastIdeaDayKey: string
  /** Registo curto para jornal/mural */
  log: { tick: number; text: string }[]
  totalTradeRevenue: number
  totalTradeSpent: number
  migrantsIn: number
  migrantsOut: number
}

/** Problema estrutural detetado pelo sistema de monitorização da aldeia */
export type VillageProblemKind = 'alojamento'|'habitacao'|'vagas_profissionais'|'servico_em_falta'|'servico_sobrelotado'|'filas'|'desemprego'|'envelhecimento'
export interface VillageProblem {
  id:string; kind:VillageProblemKind; severity:1|2|3; title:string; detail:string;
  metric:string; value:number; threshold:number; sinceTick:number; lastSeenTick:number;
}
