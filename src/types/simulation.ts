// Tipos centrais da simulação "Aldeia Viva" (Valadares, Vila Nova de Gaia)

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

/** Estado do relógio e calendário simulado (1 tick = 1 hora) */
export interface SimClock {
  /** Total de horas desde o início da simulação */
  totalTicks: number
  /** Hora do dia (0-23) */
  hour: number
  /** Dia do mês (1-30 para calendário simplificado, ou real) */
  day: number
  /** Dia da semana (0 = Domingo, 6 = Sábado) */
  weekday: number
  /** Mês (1-12) */
  month: number
  /** Ano simulado (ex.: 2025) */
  year: number
  season: Season
  dayPhase: DayPhase
  /** Intensidade de luz natural entre 0 (noite fechada) e 1 (meio-dia) */
  ambientLight: number
  /** Progresso do sol no horizonte (0 a 1 durante o dia) */
  sunProgress: number
  /** Nome do feriado ou festa atual, se existir */
  activeHoliday: string | null
  /** Indica se a festa ao ar livre está adiada devido ao tempo */
  holidayPostponed: boolean
}

/** Estado meteorológico dinâmico */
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
  /** Horas restantes para a condição atual tender a mudar */
  durationLeft: number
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
  | 'cemiterio'
  | 'pesca'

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
  /** Largura/altura em tiles para desenho e hit-testing */
  w: number
  h: number
  /** Ponto de entrada/ligação ao grafo de caminhos */
  doorX: number
  doorY: number
  /** Capacidade máxima de residentes */
  capacity: number
  /** ID do serviço associado (se aplicável) */
  serviceId?: string
  /** Lista de moradores se for uma casa */
  residentIds?: string[]
  /** Cor da fachada (para variedade das casas portuguesas) */
  facadeColor?: string
  /** Cor do telhado/pormenores */
  accentColor?: string
  /** Ano de construção (para casas novas) */
  builtYear?: number
  /** Se é um espaço exterior (afetado diretamente pelo tempo) */
  isOutdoor: boolean
  description: string
}

/** Ligação navegável entre dois locais */
export interface PathEdge {
  from: string
  to: string
  /** Pontos intermédios na grelha para desenhar ruas curvas/direitas */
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
  /** Hora de abertura (0-23) */
  openHour: number
  /** Hora de fecho (0-23) */
  closeHour: number
  /** Dias de semana em que abre (0=Dom..6=Sáb) */
  openDays: number[]
  isOpen: boolean
  /** Motivo do fecho, se fechado */
  closedReason: string | null
  stock: Record<string, ServiceStockItem>
  /** Caixa acumulado do negócio (€) */
  cash: number
  /** Salário por hora de trabalho pago ao funcionário */
  hourlyWage: number
  /** Preço base de serviço/consulta/bilhete (€) */
  serviceFee: number
  /** Receita acumulada no dia atual */
  dailyRevenue: number
  /** Despesa acumulada no dia atual */
  dailyExpenses: number
  /** IDs dos residentes atendidos hoje */
  todayCustomerIds: string[]
  /** Total acumulado de clientes históricos */
  totalCustomers: number
  /** Número consecutivo de dias em dificuldades financeiras */
  insolvencyDays: number
  /** Se o serviço está temporariamente encerrado permanentemente */
  permanentlyClosed: boolean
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
  /** Bem-estar financeiro percebido (0-100) derivado de money */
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

/** Tipo de relação */
export type RelationshipKind = 'familia' | 'amigo' | 'amor' | 'rival' | 'conhecido'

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
  /** Importância entre 1 e 10 */
  importance: number
  /** Impacto emocional (-10 a +10) */
  valence: number
  /** ID do outro residente envolvido, se aplicável */
  relatedResidentId?: string
  /** ID do local onde ocorreu */
  locationId?: string
}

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
  /** Se emigrou para fora da aldeia */
  emigrated: boolean
  lifeStage: LifeStage
  profession: string
  homeId: string
  workplaceServiceId: string | null
  /** Saldo monetário em euros (€) */
  money: number
  /** Estado de humor geral (-100 a 100) */
  mood: number
  personality: BigFive
  temperament: Temperament
  values: string[]
  likes: string[]
  fears: string[]
  lifeGoal: string
  needs: Needs
  /** Saúde clínica: se está doente e ticks restantes */
  isSick: boolean
  sicknessSeverity: number
  sicknessTicksLeft: number
  /** Luto ativo (ticks restantes) */
  griefTicksLeft: number
  /** Gravidez atual, se existir */
  pregnancy: PregnancyState | null
  /** Árvore genealógica */
  parentIds: string[]
  partnerId: string | null
  isMarried: boolean
  childIds: string[]
  /** Posição lógica atual */
  locationId: string
  targetLocationId: string
  x: number
  y: number
  /** Caminho pendente na grelha para interpolação visual */
  currentPath: GridPoint[]
  currentAction: string
  statusIcon: StatusIcon
  /** Relações indexadas pelo ID do outro residente */
  relationships: Record<string, Relationship>
  /** Memórias episódicas */
  memories: Memory[]
  /** Rumores que o residente conhece */
  knownRumorIds: string[]
  /** Contador de dias trabalhados no mês / experiência */
  workStreak: number
  appearance: ResidentAppearance
  /** Educação acumulada (relevante para crianças/jovens) */
  educationLevel: number
}

/** Conversa ativa exibida em balões no mapa */
export interface ActiveDialogue {
  id: string
  tick: number
  /** Ticks de simulação restantes para desaparecer (ou duração no canvas) */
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

/** Evento emergente ativo na aldeia */
export interface VillageEvent {
  id: string
  type: VillageEventType
  title: string
  description: string
  startTick: number
  durationTicks: number
  remainingTicks: number
  /** Serviço afetado, se aplicável */
  affectedServiceId?: string
  /** Residente vencedor (ex.: eleições) */
  electedPresidentId?: string
}

/** Categoria de entrada do Diário da Aldeia */
export type DiaryCategory =
  | 'conversa'
  | 'evento'
  | 'economia'
  | 'relacao'
  | 'nascimento'
  | 'morte'
  | 'casamento'
  | 'saude'
  | 'tempo'
  | 'evolucao'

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
  /** Marcos históricos nunca são apagados na poda de histórico */
  isMilestone: boolean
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
export interface SimulationConfig {
  /** Número inicial de residentes ao reiniciar (12 a 16+) */
  initialResidentCount: number
  /** Intervalo base em ms para 1 tick a velocidade 1x */
  tickIntervalMs: number
  /** Multiplicador da probabilidade de nascimento */
  birthRateMultiplier: number
  /** Probabilidade horária base de adoecer */
  illnessProbability: number
  /** Probabilidade diária de iniciar evento emergente */
  eventProbability: number
  /** Probabilidade de um rumor se distorcer ao ser contado */
  rumorDistortionChance: number
  /** Taxa de deriva de personalidade em eventos marcantes */
  traitDriftRate: number
  /** Máximo de entradas não-marco no diário */
  maxDiaryEntries: number
  /** Máximo de memórias por residente */
  maxMemoriesPerResident: number
}

/** Velocidades suportadas */
export type SimSpeed = 0 | 1 | 4 | 16

/** Estado completo e serializável do mundo */
export interface WorldState {
  version: number
  seed: number
  rngState: number
  config: SimulationConfig
  clock: SimClock
  weather: WeatherState
  mapWidth: number
  mapHeight: number
  locations: Location[]
  edges: PathEdge[]
  services: Service[]
  residents: Resident[]
  activeDialogues: ActiveDialogue[]
  rumors: Rumor[]
  activeEvents: VillageEvent[]
  diary: DiaryEntry[]
  statsHistory: StatsSnapshot[]
  /** Presidente atual da Junta de Freguesia */
  juntaPresidentId: string | null
  /** Contadores sequenciais para IDs determinísticos */
  counters: {
    diary: number
    memory: number
    dialogue: number
    rumor: number
    event: number
    house: number
    resident: number
    service: number
  }
  /** Fluxo de caixa acumulado no dia atual */
  todayCashCirculation: number
  /** Último dia registado nas estatísticas */
  lastStatsDayKey: string
  /** Notícia/aviso curto para residentes comentarem */
  recentNews: string[]
}
