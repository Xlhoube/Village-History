// src/engine/config.ts
/** Nome por omissão da aldeia (editável nas Definições) */
var DEFAULT_VILLAGE_NAME = "Vila Serena";
var DEFAULT_CONFIG = {
	biome: "costa",
	/** Probabilidade horária base de um residente adoecer (ajustada por tempo/idade) */
	illnessProbability: 25e-5,
	/** Probabilidade de um rumor se distorcer ao passar de boca em boca */
	rumorDistortionChance: .28,
	/** Intensidade da deriva dos traços Big Five em eventos marcantes */
	traitDriftRate: 1,
	/** Localização da meteorologia real (Open-Meteo, grátis e sem chave API) */
	weatherLocation: {
		name: "Vila Serena",
		lat: 41.0958,
		lon: -8.6367
	},
	/** Limite de entradas recentes (não-marcos) guardadas no diário */
	maxDiaryEntries: 500,
	/** Limite de memórias episódicas guardadas por residente */
	maxMemoriesPerResident: 45,
	visitorFrequency: "normal",
	maxVisitors: 8,
	circusEnabled: true,
	touristsEnabled: true
};
/**
* Ritmo único e imutável da aldeia: 1 hora real = 1 dia simulado.
* Cada tick (1 hora simulada) dura 150 segundos reais; não há pausa,
* velocidades nem saltos de tempo na interface.
*/
var REAL_MS_PER_SIMULATED_HOUR = 15e4;
/**
* Normaliza uma config vinda de um save antigo ou das Definições,
* removendo os campos obsoletos de modo/velocidade de tempo sem tocar
* nos restantes parâmetros da aldeia.
*/
function normalizeSimulationConfig(config = {}) {
	const { timeMode: _timeMode, tickIntervalMs: _tickIntervalMs, difficulty: _difficulty, initialResidentCount: _initialResidentCount, birthRateMultiplier: _birthRateMultiplier, mortalityRateMultiplier: _mortalityRateMultiplier, eventProbability: _eventProbability, destinyCooldownDisabled: _destinyCooldownDisabled, ...rest } = config;
	return {
		...DEFAULT_CONFIG,
		...rest,
		weatherLocation: config.weatherLocation ? { ...config.weatherLocation } : { ...DEFAULT_CONFIG.weatherLocation }
	};
}
/**
* Retira pausa/velocidade de um save antigo sem perder progresso.
* Se a aldeia estava pausada, o relógio retoma dos minutos em que ficou
* (sem catch-up retroativo pelo tempo em pausa); se estava a correr, a
* âncora real mantém-se para o catch-up converter a ausência ao ritmo
* único de 1 hora real = 1 dia simulado.
*/
function normalizeLegacyTimeState(world, nowMs = Date.now()) {
	const legacy = world;
	if (legacy.isPaused === true || legacy.speed === 0) {
		const frozen = typeof legacy.clockProgressFrozen === "number" ? Math.min(.999, Math.max(0, legacy.clockProgressFrozen)) : 0;
		world.lastRealTimestampMs = nowMs - Math.round(frozen * REAL_MS_PER_SIMULATED_HOUR);
	} else if (!Number.isFinite(world.lastRealTimestampMs) || world.lastRealTimestampMs <= 0) world.lastRealTimestampMs = nowMs;
	delete legacy.isPaused;
	delete legacy.speed;
	delete legacy.clockProgressFrozen;
	return world;
}
// src/engine/prng.ts
/** Avança o estado do PRNG e devolve um número em [0, 1) */
function nextFloat(state) {
	let t = state.rngState + 0x6d2b79f5 | 0;
	state.rngState = t;
	t = Math.imul(t ^ t >>> 15, t | 1);
	t ^= t + Math.imul(t ^ t >>> 7, t | 61);
	return ((t ^ t >>> 14) >>> 0) / 4294967296;
}
/** Cria um estado de PRNG a partir de uma semente numérica */
function createSeed(seed) {
	return seed >>> 0 || 0x75bcd15;
}
/** Devolve inteiro inclusivo entre min e max */
function nextInt(state, min, max) {
	const lo = Math.ceil(min);
	const hi = Math.floor(max);
	if (hi <= lo) return lo;
	return lo + Math.floor(nextFloat(state) * (hi - lo + 1));
}
/** Avalia um acontecimento com probabilidade p em [0, 1] */
function chance(state, p) {
	if (p <= 0) return false;
	if (p >= 1) return true;
	return nextFloat(state) < p;
}
/** Escolhe um elemento aleatório de uma lista não vazia */
function pickOne(state, items) {
	const idx = Math.floor(nextFloat(state) * items.length);
	return items[Math.min(idx, items.length - 1)];
}
/** Sorteio ponderado: devolve o item escolhido com base nos pesos relativos */
function weightedPick(state, entries) {
	const valid = entries.filter((e) => e.weight > 0);
	if (valid.length === 0) return entries[0].item;
	const total = valid.reduce((acc, e) => acc + e.weight, 0);
	let roll = nextFloat(state) * total;
	for (const entry of valid) {
		roll -= entry.weight;
		if (roll <= 0) return entry.item;
	}
	return valid[valid.length - 1].item;
}
/** Limita um número ao intervalo [min, max] */
function clamp(value, min, max) {
	if (Number.isNaN(value)) return min;
	return Math.max(min, Math.min(max, value));
}
// src/agents/personality.ts
/** Recalcula o temperamento dominante com base no Big Five e estado atual */
function recomputeTemperament(resident) {
	const p = resident.personality;
	if (resident.griefTicksLeft > 0 || p.neuroticismo > 68 && p.extroversao < 45) return "melancolico";
	if (p.extroversao >= 72 && p.amabilidade >= 58) return "sociavel";
	if (p.neuroticismo >= 66 && p.conscienciosidade < 45) return "impulsivo";
	if (p.extroversao <= 35) return "reservado";
	if (resident.mood >= 30 && p.neuroticismo < 52 && p.extroversao >= 52) return "alegre";
	return "calmo";
}
/** Aplica deriva suave aos traços de personalidade após uma experiência marcante */
function driftPersonality(resident, deltas, rateMultiplier = 1) {
	for (const key of [
		"abertura",
		"conscienciosidade",
		"extroversao",
		"amabilidade",
		"neuroticismo"
	]) {
		const delta = deltas[key];
		if (delta !== void 0 && delta !== 0) resident.personality[key] = clamp(Math.round((resident.personality[key] + delta * rateMultiplier) * 10) / 10, 5, 98);
	}
	resident.temperament = recomputeTemperament(resident);
}
/** Efeito gradual do envelhecimento (anuário) */
function applyAgingPersonalityDrift(resident, rateMultiplier = 1) {
	if (resident.age >= 60) driftPersonality(resident, {
		conscienciosidade: .6,
		amabilidade: .4,
		abertura: -.4,
		extroversao: -.3
	}, rateMultiplier);
	else if (resident.age >= 18 && resident.age <= 28) driftPersonality(resident, {
		abertura: .5,
		extroversao: .3,
		conscienciosidade: .5
	}, rateMultiplier);
}
/** Ajusta humor com limites [-100, 100] */
function shiftMood(resident, delta) {
	resident.mood = clamp(Math.round((resident.mood + delta) * 10) / 10, -100, 100);
}
/** Recalcula o humor alvo a partir das necessidades, saúde, meteorologia e luto */
function updateMoodFromState(resident, weatherMoodDelta) {
	const n = resident.needs;
	let target = ((n.fome + n.sono + n.energia + n.saude + n.socializacao + n.diversao + n.proposito + n.dinheiro) / 8 - 52) * 1.45;
	if (resident.isSick) target -= 18 + resident.sicknessSeverity * 1.8;
	if (resident.griefTicksLeft > 0) target -= 28;
	if (resident.partnerId && resident.isMarried) target += 10;
	if (resident.personality.neuroticismo > 65) target -= 6;
	if (resident.personality.extroversao > 65 && n.socializacao > 60) target += 6;
	target += weatherMoodDelta * 2.5;
	resident.mood = clamp(Math.round((resident.mood * .8 + target * .2) * 10) / 10, -100, 100);
	resident.temperament = recomputeTemperament(resident);
}
// src/engine/diary.ts
/** Adiciona uma nova entrada ao diário e mantém o limite de histórico (preservando marcos) */
function addDiaryEntry(state, params) {
	state.counters.diary += 1;
	const entry = {
		id: `dia_${state.counters.diary}`,
		tick: state.clock.totalTicks,
		year: state.clock.year,
		month: state.clock.month,
		day: state.clock.day,
		hour: state.clock.hour,
		category: params.category,
		title: params.title,
		text: params.text,
		residentIds: params.residentIds ?? [],
		locationId: params.locationId,
		isMilestone: Boolean(params.isMilestone)
	};
	state.diary.unshift(entry);
	const maxRecent = state.config.maxDiaryEntries;
	if (state.diary.length > maxRecent + 80) {
		const milestones = state.diary.filter((d) => d.isMilestone);
		const regular = state.diary.filter((d) => !d.isMilestone).slice(0, maxRecent);
		state.diary = [...milestones, ...regular].sort((a, b) => b.tick - a.tick);
	}
	if (params.isMilestone || params.category === "evento" || params.category === "economia") {
		state.recentNews.unshift(params.title);
		if (state.recentNews.length > 8) state.recentNews.pop();
	}
	return entry;
}
var TAX_RATE_MIN = .05;
var TAX_RATE_MAX = .15;
var TAX_RATE_DEFAULT = .08;
var TAX_RESIDENT_CAP = 70;
var TAX_SERVICE_CAP = 90;
var TAX_RESIDENT_FLOOR = 350;
var TAX_SERVICE_FLOOR = 400;
var BUDGET_CAP = 5e3;
function legislativeSubsidyMonthly(population) {
	return 100 + Math.max(0, population) * 2;
}
var dailyAmount = (monthly) => Math.round(monthly / 30 * 100) / 100;
function legislativeSubsidyDaily(population) {
	return dailyAmount(legislativeSubsidyMonthly(population));
}
var financeDayKey = (state) => `${state.clock.year}-${state.clock.month}-${state.clock.day}`;
var financeMonthKey = (state) => `${state.clock.year}-${state.clock.month}`;
var EXEMPT_SERVICE_TYPES = /* @__PURE__ */ new Set([
	"escola",
	"centro_saude",
	"igreja",
	"agua",
	"luz"
]);
var round2$2 = (n) => Math.round(n * 100) / 100;
function clampTaxRate(rate) {
	if (!Number.isFinite(rate)) return TAX_RATE_DEFAULT;
	return Math.min(TAX_RATE_MAX, Math.max(TAX_RATE_MIN, Math.round(rate * 100) / 100));
}
/** Satisfação alvo com a taxa: 5% agrada, 15% pesa. */
function taxSatisfactionTarget(rate) {
	return Math.round(78 - (clampTaxRate(rate) - TAX_RATE_MIN) * 260);
}
/** Presidente da Junta; se ainda não houve eleição, preside interinamente
*  o adulto mais velho. Interino e eleito são registos SEPARADOS:
*  WorldState.juntaPresidentId só guarda quem ganhou uma eleição;
*  o interino vive em government.interimPresidentId. Carimbar o interino
*  como eleito (bug antigo) cancelava a primeira eleição para sempre. */
var PRESIDENT_LABEL = "Presidente da Junta";
var PRESIDENT_INTERIM_LABEL = "Presidente interino da Junta";
/** Ano do próximo 12 de outubro (eleições): este ano se ainda vem aí,
*  senão o seguinte. É a primeira eleição de uma aldeia nova. */
function nextOctoberElectionYear(clock) {
	return clock.month < 10 || clock.month === 10 && clock.day <= 12 ? clock.year : clock.year + 1;
}
/** Eleito válido (ganhou eleição, vivo e na aldeia), ou null. */
function electedPresidentIdOf(state) {
	return state.residents.find((r) => r.id === state.juntaPresidentId && r.alive && !r.emigrated)?.id ?? null;
}
/** Interino: adulto mais velho elegível, enquanto não há eleito válido. */
function interimPresidentIdOf(state) {
	if (electedPresidentIdOf(state)) return null;
	const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 25 && !r.isClergy);
	if (adults.length === 0) return null;
	return [...adults].sort((a, b) => b.age - a.age || a.id.localeCompare(b.id))[0].id;
}
/** Id de quem preside agora (eleito ou interino), sem mutar o estado.
*  Fonte única para lista, ficha, mapa e Governo mostrarem a mesma pessoa. */
function juntaPresidentIdOf(state) {
	return electedPresidentIdOf(state) ?? interimPresidentIdOf(state);
}
/** Verdadeiro se quem preside é interino (ainda sem eleição ganha). */
function isInterimPresident(state, residentId) {
	const interim = interimPresidentIdOf(state);
	return interim !== null && (residentId === void 0 || interim === residentId);
}
/** Etiqueta certa para quem preside: eleito vs interino. */
function presidentLabelOf(state) {
	return isInterimPresident(state) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL;
}
/** Quem preside agora. Regista o interino no sítio dele — nunca em
*  juntaPresidentId, que fica reservado ao eleito. */
function juntaPresident(state) {
	const id = juntaPresidentIdOf(state);
	if (state.government) state.government.interimPresidentId = interimPresidentIdOf(state);
	return id ? state.residents.find((r) => r.id === id) ?? null : null;
}
/** Eleição devida? 12 de outubro do ano marcado — ou qualquer dia
*  depois, se a data passou sem eleição (sucessão/atraso não se perde). */
function electionDue(state) {
	const gov = state.government;
	if (!gov?.nextElectionYear) return false;
	const { year, month, day } = state.clock;
	if (year > gov.nextElectionYear) return true;
	return year === gov.nextElectionYear && (month > 10 || month === 10 && day >= 12);
}
/** Regista o vencedor de uma eleição: eleito a sério, interino sai,
*  próxima eleição daqui a 4 anos (12 de outubro). */
function recordElectionWinner(state, winnerId) {
	const gov = ensureGovernment(state);
	state.juntaPresidentId = winnerId;
	gov.presidentElectedYear = state.clock.year;
	gov.interimPresidentId = null;
	gov.nextElectionYear = state.clock.year + 4;
}
/**
* Sucessão diária: se o eleito morreu/emigrou (ou o interino deixou de
* o ser), o adulto mais velho assume interinamente já hoje e marca-se
* eleição para o próximo outubro. Sem isto, um presidente emigrado
* ficava "eleito" para sempre e nunca havia nova eleição.
*/
function stepGovernmentSuccession(state, newDay) {
	if (!newDay) return;
	const gov = ensureGovernment(state);
	const electedId = state.juntaPresidentId;
	if (electedId && !electedPresidentIdOf(state)) {
		const former = state.residents.find((r) => r.id === electedId);
		state.juntaPresidentId = null;
		gov.presidentElectedYear = null;
		gov.nextElectionYear = nextOctoberElectionYear(state.clock);
		const interim = juntaPresident(state);
		addDiaryEntry(state, {
			category: "governo",
			title: interim ? `Sucessão na Junta: ${interim.firstName} preside interinamente` : "Junta sem presidente",
			text: `${former?.name ?? "O presidente eleito"} já não pode presidir (${former && !former.alive ? "faleceu" : "emigrou"}). ${interim ? `${interim.name}, o adulto mais velho, assume interinamente até às eleições de 12 de outubro de ${gov.nextElectionYear}.` : `Não há adulto elegível; eleições a 12 de outubro de ${gov.nextElectionYear}.`}`,
			residentIds: interim ? [interim.id] : [],
			locationId: "praca",
			isMilestone: true
		});
		return;
	}
	gov.interimPresidentId = interimPresidentIdOf(state);
}
/** Garante o estado do Governo Local, migrando saves antigos:
*  cada ponto antigo da Mão do Destino vale 250€ de orçamento inicial. */
function ensureGovernment(state) {
	if (!state.government) state.government = {
		budget: 600 + (state.destiny?.points ?? 2) * 250,
		monthlyGrant: 120,
		lastGrantMonthKey: `${state.clock.year}-${state.clock.month}`,
		totalApproved: state.destiny?.totalInterventions ?? 0,
		totalRejected: 0,
		totalExpired: 0,
		history: [],
		taxRate: TAX_RATE_DEFAULT,
		lastTaxMonthKey: `${state.clock.year}-${state.clock.month}`,
		totalTaxCollected: 0,
		taxSatisfaction: taxSatisfactionTarget(TAX_RATE_DEFAULT),
		lastTaxReport: null,
		taxHistory: []
	};
	const gov = state.government;
	gov.taxRate = clampTaxRate(gov.taxRate ?? .08);
	gov.lastTaxMonthKey ??= `${state.clock.year}-${state.clock.month}`;
	gov.totalTaxCollected ??= 0;
	gov.taxSatisfaction ??= taxSatisfactionTarget(gov.taxRate);
	gov.lastTaxReport ??= null;
	gov.taxHistory ??= [];
	if (gov.monthlyGrant === 300) gov.monthlyGrant = 120;
	if (gov.presidentElectedYear === void 0) {
		const stamped = state.juntaPresidentId;
		const electionEntry = stamped ? (state.diary ?? []).find((d) => d.title.startsWith("Eleições para a Junta:") && d.residentIds?.includes(stamped)) : void 0;
		const electionEvent = stamped ? (state.activeEvents ?? []).find((e) => e.type === "eleicoes_junta" && e.electedPresidentId === stamped) : void 0;
		if (stamped && (electionEntry || electionEvent)) {
			gov.presidentElectedYear = electionEntry?.year ?? state.clock.year;
			gov.nextElectionYear = gov.presidentElectedYear + 4;
			gov.interimPresidentId = null;
		} else {
			if (stamped) gov.interimPresidentId = stamped;
			state.juntaPresidentId = null;
			gov.presidentElectedYear = null;
			gov.nextElectionYear = nextOctoberElectionYear(state.clock);
		}
	}
	gov.nextElectionYear ??= nextOctoberElectionYear(state.clock);
	gov.proposalCooldowns ??= {};
	gov.ledger ??= [];
	gov.loans ??= [];
	gov.legislativeSubsidy ??= {
		foundingGrant: state.villageProfile?.founding ? 900 : 0,
		totalReceived: state.villageProfile?.founding ? 900 : 0,
		lastMonthKey: `${state.clock.year}-${state.clock.month}`
	};
	gov.lastPublicServicesMonthKey ??= `${state.clock.year}-${state.clock.month}`;
	const todayKey = financeDayKey(state);
	const monthKeyNow = financeMonthKey(state);
	gov.lastGrantDayKey ??= gov.lastGrantMonthKey === monthKeyNow ? todayKey : "";
	gov.lastTaxDayKey ??= gov.lastTaxMonthKey === monthKeyNow ? todayKey : "";
	gov.lastPublicServicesDayKey ??= gov.lastPublicServicesMonthKey === monthKeyNow ? todayKey : "";
	if (gov.legislativeSubsidy) gov.legislativeSubsidy.lastDayKey ??= gov.legislativeSubsidy.lastMonthKey === monthKeyNow ? todayKey : "";
	if (!gov.requests) gov.requests = (gov.history ?? []).map((h, i) => ({
		id: `req_old_${h.tick}_${i}`,
		title: h.title,
		cost: h.cost,
		status: h.outcome === "aprovada" ? "aprovado" : h.outcome === "rejeitada" ? "recusado" : "aguardar",
		tick: h.tick,
		updatedTick: h.tick,
		note: h.outcome === "expirada" ? "Sem resposta — a aguardar nova apresentação" : void 0
	}));
	for (const r of gov.requests ?? []) if ((r.status === "aguardar" || r.status === "por_aprovar") && !r.kind) {
		const inferred = inferGovernmentRequest(r.title);
		if (inferred) {
			r.kind = inferred.kind;
			if (!r.cost) r.cost = inferred.cost;
		}
	}
	if (state.pendingDecision) registerGovernmentRequest(state, state.pendingDecision);
	gov.autonomyMode ??= true;
	gov.presidentApproval ??= 60;
	gov.presidentGoodDecisions ??= 0;
	gov.presidentBadDecisions ??= 0;
	gov.impeachedIds ??= [];
	gov.autonomousVotes ??= [];
	gov.electionHistory ??= [];
	juntaPresident(state);
	return state.government;
}
/** Entrada de subsídio legislativo: respeita o teto do orçamento,
*  regista no livro de caixa e acumula no total recebido. */
function payLegislativeSubsidy(state, amount, label) {
	const gov = ensureGovernment(state);
	const paid = round2$2(Math.min(amount, Math.max(0, BUDGET_CAP - gov.budget)));
	if (paid <= 0) return 0;
	gov.budget = round2$2(gov.budget + paid);
	gov.legislativeSubsidy.totalReceived = round2$2(gov.legislativeSubsidy.totalReceived + paid);
	recordLedger(state, label, paid);
	return paid;
}
/** Instalação da fundação: os 900€ já estão dentro dos 2.400€ do
*  orçamento inicial — aqui só ficam registados no livro de caixa. */
function recordFoundingLegislativeSubsidy(state) {
	const gov = ensureGovernment(state);
	const label = "Subsídio legislativo de instalação (fundação)";
	if ((gov.ledger ?? []).some((l) => l.label === label)) return;
	gov.legislativeSubsidy.foundingGrant = 900;
	if (gov.legislativeSubsidy.totalReceived < 900) gov.legislativeSubsidy.totalReceived = 900;
	recordLedger(state, label, 900);
}
/** Dotação diária da Junta + subsídio legislativo diário do Governo,
*  com teto para não acumular sem fim. Devolve o total que entrou. */
function stepGovernmentBudget(state) {
	const gov = ensureGovernment(state);
	const key = financeDayKey(state);
	if (gov.lastGrantDayKey === key) return 0;
	gov.lastGrantDayKey = key;
	gov.lastGrantMonthKey = financeMonthKey(state);
	const pop = state.residents.filter((r) => r.alive && !r.emigrated).length;
	const grant = dailyAmount(gov.monthlyGrant + pop * 5);
	const before = gov.budget;
	gov.budget = round2$2(Math.min(BUDGET_CAP, gov.budget + grant));
	recordLedger(state, "Dotação diária", gov.budget - before);
	gov.legislativeSubsidy.lastDayKey = key;
	gov.legislativeSubsidy.lastMonthKey = financeMonthKey(state);
	payLegislativeSubsidy(state, legislativeSubsidyDaily(pop), "Subsídio legislativo diário do Governo");
	return round2$2(gov.budget - before);
}
/** Regista uma entrada (+) ou saída (−) no livro de caixa da Junta. */
function recordLedger(state, label, amount) {
	if (!amount) return;
	const gov = ensureGovernment(state);
	gov.ledger = [{
		tick: state.clock.totalTicks,
		label,
		amount: round2$2(amount)
	}, ...gov.ledger ?? []].slice(0, 240);
}
function trimRequests(gov) {
	const all = gov.requests ?? [];
	const active = all.filter((r) => r.status === "por_aprovar" || r.status === "aguardar");
	const done = all.filter((r) => r.status === "aprovado" || r.status === "recusado").sort((a, b) => b.updatedTick - a.updatedTick).slice(0, 30);
	gov.requests = [...active, ...done].sort((a, b) => b.updatedTick - a.updatedTick);
}
/** Tipo e custo típicos de um pedido antigo, inferidos do título. */
function inferGovernmentRequest(title) {
	const t = title.toLowerCase();
	if (t.includes("nova casa") || t.includes("nova moradia")) return {
		kind: "nova_casa",
		cost: 900
	};
	if (t.includes("apartamento")) return {
		kind: "apartamentos",
		cost: 1800
	};
	if (t.includes("alojamento") || t.includes("pensão") || t.includes("pensao")) return {
		kind: "alojamento",
		cost: 800
	};
	if (t.includes("festa")) return {
		kind: "festa",
		cost: 180
	};
	if (t.includes("obras")) return {
		kind: "obras",
		cost: 350
	};
	if (t.includes("construir") || t.includes("abrir")) return {
		kind: "novo_servico",
		cost: 400
	};
	return null;
}
/** Regista (ou reativa) um pedido na lista do Governo: «por aprovar».
*  Um pedido igual que estava «a aguardar» volta a «por aprovar»
*  na mesma linha — não se duplica nem se perde. */
function registerGovernmentRequest(state, card) {
	const gov = state.government;
	gov.requests ??= [];
	const same = gov.requests.find((r) => r.id === card.id) ?? gov.requests.find((r) => r.status === "aguardar" && r.kind === card.kind && (r.businessId ?? "") === (card.businessId ?? "") && (r.targetId ?? "") === (card.targetId ?? "")) ?? gov.requests.find((r) => r.status === "aguardar" && !r.kind && r.title === card.title);
	if (same) {
		same.id = card.id;
		same.title = card.title;
		same.requesterName = card.requesterName;
		same.requesterId = card.requesterId;
		same.card = { ...card };
		same.kind = card.kind;
		same.businessId = card.businessId;
		same.targetId = card.targetId;
		same.cost = card.budgetCost ?? 0;
		same.status = "por_aprovar";
		same.note = void 0;
		same.noticeSnoozedTick = void 0;
		same.updatedTick = state.clock.totalTicks;
		trimRequests(gov);
		return same;
	}
	const req = {
		id: card.id,
		title: card.title,
		requesterName: card.requesterName,
		requesterId: card.requesterId,
		kind: card.kind,
		card: { ...card },
		businessId: card.businessId,
		targetId: card.targetId,
		cost: card.budgetCost ?? 0,
		status: "por_aprovar",
		tick: card.tick,
		updatedTick: state.clock.totalTicks
	};
	gov.requests.unshift(req);
	trimRequests(gov);
	return req;
}
/** Muda o estado de um pedido na lista (aprovado/aguardar/recusado). */
function setGovernmentRequestStatus(state, card, status, note) {
	const req = registerGovernmentRequest(state, card);
	req.status = status;
	req.note = note;
	req.updatedTick = state.clock.totalTicks;
	trimRequests(state.government);
}
function recordGovernmentOutcome(state, title, outcome, cost, card) {
	const gov = ensureGovernment(state);
	gov.history.unshift({
		tick: state.clock.totalTicks,
		title,
		outcome,
		cost
	});
	gov.history = gov.history.slice(0, 20);
	if (outcome === "aprovada") gov.totalApproved += 1;
	else if (outcome === "rejeitada") gov.totalRejected += 1;
	else gov.totalExpired += 1;
	if (card) setGovernmentRequestStatus(state, card, outcome === "aprovada" ? "aprovado" : outcome === "rejeitada" ? "recusado" : "aguardar", outcome === "expirada" ? "Sem resposta — a aguardar nova apresentação" : void 0);
}
/** Quem está isento: crianças/jovens, reformados (65+) e baixos rendimentos. */
function isResidentTaxExempt(r) {
	return !r.alive || r.emigrated || r.age < 18 || r.age >= 65 || r.lifeStage === "idoso" || r.money <= 900;
}
function taxLines(state, rateOverride) {
	const rate = clampTaxRate(rateOverride ?? ensureGovernment(state).taxRate ?? .08);
	const residents = [];
	let exempt = 0;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		if (isResidentTaxExempt(r)) {
			exempt += 1;
			continue;
		}
		const amount = round2$2(Math.min(TAX_RESIDENT_CAP / 30, (r.money - 900) * rate / 30, Math.max(0, r.money - TAX_RESIDENT_FLOOR)));
		if (amount > 0) residents.push({
			amount,
			apply: (f) => {
				const paid = round2$2(amount * f);
				r.money = round2$2(r.money - paid);
				return paid;
			}
		});
		else exempt += 1;
	}
	const services = [];
	for (const sv of state.services) {
		if (sv.permanentlyClosed || EXEMPT_SERVICE_TYPES.has(sv.type) || sv.cash <= 900) continue;
		const amount = round2$2(Math.min(TAX_SERVICE_CAP / 30, (sv.cash - 900) * rate / 30, Math.max(0, sv.cash - TAX_SERVICE_FLOOR)));
		if (amount > 0) services.push({
			amount,
			apply: (f) => {
				const paid = round2$2(amount * f);
				sv.cash = round2$2(sv.cash - paid);
				sv.dailyExpenses = round2$2(sv.dailyExpenses + paid);
				return paid;
			}
		});
	}
	return {
		residents,
		services,
		exempt
	};
}
/** Altera a taxa (5–15%). Subir custa popularidade; descer ganha-a. */
function setTaxRate(state, rate) {
	const gov = ensureGovernment(state);
	const next = clampTaxRate(rate);
	const prev = gov.taxRate ?? .08;
	if (next === prev) return {
		ok: true,
		message: `Taxa de imposto local mantida nos ${Math.round(next * 100)}%.`
	};
	gov.taxRate = next;
	const deltaPoints = Math.round((next - prev) * 100);
	gov.taxSatisfaction = Math.min(95, Math.max(5, Math.round((gov.taxSatisfaction ?? 70) - deltaPoints * 3)));
	for (const r of state.residents) if (r.alive && !r.emigrated && !isResidentTaxExempt(r)) shiftMood(r, deltaPoints > 0 ? -Math.min(6, deltaPoints * 1.5) : Math.min(4, -deltaPoints));
	return {
		ok: true,
		message: deltaPoints > 0 ? `Imposto local sobe para ${Math.round(next * 100)}% — mais orçamento para obras e pedidos, mas a aldeia resmunga.` : `Imposto local desce para ${Math.round(next * 100)}% — a aldeia agradece, o orçamento aperta.`
	};
}
/** Cobrança mensal do imposto local. Devolve o relatório, ou null se já cobrado este mês. */
function collectLocalTaxes(state) {
	const gov = ensureGovernment(state);
	const key = financeMonthKey(state);
	const dayKey = financeDayKey(state);
	if (gov.lastTaxDayKey === dayKey) return null;
	gov.lastTaxDayKey = dayKey;
	gov.lastTaxMonthKey = key;
	const rate = gov.taxRate ?? .08;
	const { residents, services, exempt } = taxLines(state);
	const gross = residents.reduce((a, l) => a + l.amount, 0) + services.reduce((a, l) => a + l.amount, 0);
	const headroom = Math.max(0, BUDGET_CAP - gov.budget);
	const factor = gross > 0 ? Math.min(1, headroom / gross) : 0;
	const residentTax = round2$2(residents.reduce((a, l) => a + l.apply(factor), 0));
	const serviceTax = round2$2(services.reduce((a, l) => a + l.apply(factor), 0));
	const total = round2$2(residentTax + serviceTax);
	gov.budget = round2$2(Math.min(BUDGET_CAP, gov.budget + total));
	gov.totalTaxCollected = round2$2((gov.totalTaxCollected ?? 0) + total);
	const target = taxSatisfactionTarget(rate);
	gov.taxSatisfaction = Math.min(95, Math.max(5, Math.round((gov.taxSatisfaction ?? target) * .98 + target * .02)));
	const moodDelta = state.clock.day === 1 ? rate <= .08 ? 1 : rate <= .1 ? 0 : rate <= .12 ? -2 : -4 : 0;
	if (moodDelta !== 0) {
		for (const r of state.residents) if (r.alive && !r.emigrated && !isResidentTaxExempt(r)) shiftMood(r, moodDelta);
	}
	const report = {
		monthKey: key,
		dayKey,
		rate,
		residentTax,
		serviceTax,
		total,
		taxpayers: factor > 0 ? residents.length : 0,
		servicesTaxed: factor > 0 ? services.length : 0,
		exempt,
		budgetAfter: gov.budget,
		satisfaction: gov.taxSatisfaction
	};
	recordLedger(state, `Imposto local (${Math.round(rate * 100)}%)`, total);
	gov.lastTaxReport = report;
	gov.taxHistory = [report, ...gov.taxHistory ?? []].slice(0, 90);
	return report;
}
var PUBLIC_MONTHLY_FUNDING = {
	srv_saude: 260,
	srv_escola: 220
};
var UTILITY_DAILY_TARIFF = {
	agua: dailyAmount(20),
	luz: dailyAmount(28)
};
var UTILITY_BUILDING_DAILY_TARIFF = {
	agua: dailyAmount(30),
	luz: dailyAmount(42)
};
var PUBLIC_DAILY_FUNDING = {
	srv_saude: dailyAmount(260),
	srv_escola: dailyAmount(220)
};
/** 25% do lucro diário de cada rede reverte para a Junta (nasceu com
*  subsídio). Sem lucro, sem transferência; o que o teto/caixa impedir
*  fica em dívida para o dia seguinte, não desaparece. */
var UTILITY_PROFIT_SHARE_RATE = .25;
function recordUtilityExpense(state, service, amount) {
	const isUtility = service.type === "agua" || service.type === "luz";
	const isPublic = service.id in PUBLIC_MONTHLY_FUNDING;
	if (!isUtility && !isPublic || amount <= 0) return;
	const dayKey = financeDayKey(state);
	const monthKey = financeMonthKey(state);
	service.utilityAccounts ??= {
		monthKey,
		dayKey,
		revenue: 0,
		expenses: 0
	};
	if (isPublic && service.utilityAccounts.dayKey !== dayKey) service.utilityAccounts = {
		monthKey,
		dayKey,
		revenue: 0,
		expenses: 0
	};
	service.utilityAccounts.expenses = round2$2(service.utilityAccounts.expenses + amount);
}
function settleUtilityProfitShare(state, service, currentDayKey) {
	const accounts = service.utilityAccounts;
	if (!accounts || accounts.dayKey === currentDayKey) return {
		profit: 0,
		share: 0
	};
	const profit = round2$2(accounts.revenue - accounts.expenses);
	const gov = ensureGovernment(state);
	const due = round2$2((service.utilityShareDue ?? 0) + Math.max(0, profit) * UTILITY_PROFIT_SHARE_RATE);
	const share = round2$2(Math.min(due, Math.max(0, service.cash), Math.max(0, BUDGET_CAP - gov.budget)));
	service.utilityShareDue = round2$2(due - share);
	if (share > 0) {
		service.cash = round2$2(service.cash - share);
		gov.budget = round2$2(gov.budget + share);
		recordLedger(state, service.type === "agua" ? `Parte da Junta no lucro diário da água (${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}%)` : `Parte da Junta no lucro diário da luz (${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}%)`, share);
	}
	service.utilityAccounts = {
		monthKey: financeMonthKey(state),
		dayKey: currentDayKey,
		revenue: 0,
		expenses: 0,
		lastMonthKey: accounts.monthKey,
		lastDayKey: accounts.dayKey,
		lastProfit: profit,
		lastShare: share
	};
	return {
		profit,
		share
	};
}
function stepPublicServicesEconomy(state) {
	const gov = ensureGovernment(state);
	const monthKey = financeMonthKey(state);
	const dayKey = financeDayKey(state);
	gov.lastPublicServicesDayKey = dayKey;
	gov.lastPublicServicesMonthKey = monthKey;
	const report = {
		monthKey,
		dayKey,
		waterBilled: 0,
		powerBilled: 0,
		households: 0,
		buildings: 0,
		waterFromBuildings: 0,
		powerFromBuildings: 0,
		healthFunded: 0,
		educationFunded: 0,
		waterProfit: 0,
		powerProfit: 0,
		waterProfitShare: 0,
		powerProfitShare: 0,
		arrears: 0
	};
	let didSomething = false;
	for (const service of state.services) {
		const funding = PUBLIC_DAILY_FUNDING[service.id];
		if (!funding || service.permanentlyClosed) continue;
		if (!service.publicFundedDayKey && service.publicFundedMonthKey === monthKey) {
			service.publicFundedDayKey = dayKey;
			continue;
		}
		if (service.publicFundedDayKey === dayKey) continue;
		service.publicFundedDayKey = dayKey;
		service.publicFundedMonthKey = monthKey;
		service.serviceFee = 0;
		const due = round2$2((service.publicFundingDue ?? 0) + funding);
		const paid = round2$2(Math.min(due, Math.max(0, gov.budget)));
		service.publicFundingDue = round2$2(due - paid);
		didSomething = true;
		if (paid > 0) {
			const label = service.id === "srv_saude" ? "Saúde gratuita diária (impostos)" : "Educação gratuita diária (impostos)";
			gov.budget = round2$2(gov.budget - paid);
			service.cash = round2$2(service.cash + paid);
			recordLedger(state, label, -paid);
			if (!service.utilityAccounts || service.utilityAccounts.dayKey !== dayKey) service.utilityAccounts = {
				monthKey,
				dayKey,
				revenue: 0,
				expenses: 0
			};
			service.utilityAccounts.revenue = round2$2(service.utilityAccounts.revenue + paid);
		}
		if (service.id === "srv_saude") report.healthFunded = paid;
		else report.educationFunded = paid;
	}
	const payerByHome = /* @__PURE__ */ new Map();
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.age < 18 || !r.homeId) continue;
		const cur = payerByHome.get(r.homeId);
		if (!cur || r.money > cur.money) payerByHome.set(r.homeId, r);
	}
	report.households = payerByHome.size;
	report.buildings = state.services.filter((x) => !x.permanentlyClosed).length;
	const dueUtilities = state.services.filter((service) => {
		if (!UTILITY_DAILY_TARIFF[service.type] || service.permanentlyClosed) return false;
		if (!service.utilityBilledDayKey && service.utilityBilledMonthKey === monthKey) {
			service.utilityBilledDayKey = dayKey;
			return false;
		}
		return service.utilityBilledDayKey !== dayKey;
	});
	for (const service of dueUtilities) {
		const settled = settleUtilityProfitShare(state, service, dayKey);
		if (service.type === "agua") {
			report.waterProfit = settled.profit;
			report.waterProfitShare = settled.share;
		} else {
			report.powerProfit = settled.profit;
			report.powerProfitShare = settled.share;
		}
	}
	for (const service of dueUtilities) {
		const tariff = UTILITY_DAILY_TARIFF[service.type];
		service.utilityBilledDayKey = dayKey;
		service.utilityBilledMonthKey = monthKey;
		service.serviceFee = tariff;
		didSomething = true;
		service.utilityArrears ??= {};
		let billed = 0;
		let fromBuildings = 0;
		let connectionsPaid = 0;
		for (const [homeId, payer] of payerByHome) {
			const due = round2$2((service.utilityArrears[homeId] ?? 0) + tariff);
			const paid = round2$2(Math.min(due, Math.max(0, payer.money - 40)));
			payer.money = round2$2(payer.money - paid);
			service.utilityArrears[homeId] = round2$2(due - paid);
			billed = round2$2(billed + paid);
			if (paid > 0) connectionsPaid += 1;
		}
		const buildingTariff = UTILITY_BUILDING_DAILY_TARIFF[service.type] ?? tariff;
		for (const building of state.services) {
			if (building.id === service.id || building.permanentlyClosed) continue;
			const due = round2$2((service.utilityArrears[building.id] ?? 0) + buildingTariff);
			const paid = round2$2(Math.min(due, Math.max(0, building.cash - 50)));
			service.utilityArrears[building.id] = round2$2(due - paid);
			if (paid > 0) {
				building.cash = round2$2(building.cash - paid);
				building.dailyExpenses = round2$2(building.dailyExpenses + paid);
				recordUtilityExpense(state, building, paid);
				billed = round2$2(billed + paid);
				fromBuildings = round2$2(fromBuildings + paid);
				connectionsPaid += 1;
			}
		}
		service.cash = round2$2(service.cash + billed);
		service.dailyRevenue = round2$2(service.dailyRevenue + billed);
		service.totalCustomers += connectionsPaid;
		service.utilityAccounts ??= {
			monthKey,
			dayKey,
			revenue: 0,
			expenses: 0
		};
		if (service.utilityAccounts.dayKey !== dayKey) service.utilityAccounts = {
			...service.utilityAccounts,
			monthKey,
			dayKey,
			revenue: 0,
			expenses: 0
		};
		service.utilityAccounts.revenue = round2$2(service.utilityAccounts.revenue + billed);
		report.arrears = round2$2(report.arrears + Object.values(service.utilityArrears).reduce((a, b) => a + b, 0));
		if (service.type === "agua") {
			report.waterBilled = billed;
			report.waterFromBuildings = fromBuildings;
		} else {
			report.powerBilled = billed;
			report.powerFromBuildings = fromBuildings;
		}
	}
	return didSomething ? report : null;
}
// src/agents/memory.ts
/** Regista uma nova memória episódica no residente e poda se ultrapassar o limite */
function addMemory(state, resident, params) {
	state.counters.memory += 1;
	const memory = {
		id: `mem_${state.counters.memory}`,
		tick: state.clock.totalTicks,
		year: state.clock.year,
		day: state.clock.day,
		month: state.clock.month,
		type: params.type,
		summary: params.summary,
		importance: Math.max(1, Math.min(10, Math.round(params.importance))),
		valence: Math.max(-10, Math.min(10, Math.round(params.valence))),
		relatedResidentId: params.relatedResidentId,
		locationId: params.locationId
	};
	resident.memories.unshift(memory);
	pruneMemories(resident, state.config.maxMemoriesPerResident);
	return memory;
}
/** Mantém o limite de memórias preservando as mais importantes e mais recentes */
function pruneMemories(resident, maxCount) {
	if (resident.memories.length <= maxCount) return;
	const scored = resident.memories.map((m, idx) => ({
		m,
		score: m.importance * 12 - Math.min(idx, 60) * .6
	}));
	scored.sort((a, b) => b.score - a.score);
	resident.memories = scored.slice(0, maxCount).map((s) => s.m).sort((a, b) => b.tick - a.tick);
}
/** Recupera memórias relevantes envolvendo outro residente ou local */
function recallMemories(resident, filter) {
	const limit = filter.limit ?? 5;
	return resident.memories.filter((m) => {
		if (filter.relatedResidentId && m.relatedResidentId !== filter.relatedResidentId) return false;
		if (filter.locationId && m.locationId !== filter.locationId) return false;
		if (filter.type && m.type !== filter.type) return false;
		return true;
	}).sort((a, b) => b.importance * 2 + b.tick / 1e4 - (a.importance * 2 + a.tick / 1e4)).slice(0, limit);
}
/** Bias emocional por local, calculado numa só passagem pelas memórias */
function locationMemoryBiasMap(resident) {
	const map = /* @__PURE__ */ new Map();
	for (const m of resident.memories) {
		if (!m.locationId) continue;
		map.set(m.locationId, (map.get(m.locationId) ?? 0) + m.valence * (m.importance / 6));
	}
	for (const [k, v] of map) map.set(k, Math.max(-18, Math.min(18, v)));
	return map;
}
function reflectionText(state, r, memories) {
	if (memories.length === 0) {
		const sentiment = r.mood >= 25 ? 3 : r.mood <= -25 ? -3 : 0;
		return {
			text: sentiment > 0 ? `Tenho andado bem em ${state.villageName}. Quero continuar atrás do meu objetivo: ${r.lifeGoal.toLowerCase()}.` : sentiment < 0 ? `Nem todos os dias têm sido fáceis. Preciso de abrandar e cuidar de mim, sem perder de vista ${r.lifeGoal.toLowerCase()}.` : `A vida em ${state.villageName} segue o seu ritmo. ${r.currentAction} — e penso no que quero a seguir: ${r.lifeGoal.toLowerCase()}.`,
			sentiment
		};
	}
	const sentiment = Math.round(memories.reduce((a, m) => a + m.valence * m.importance, 0) / Math.max(1, memories.reduce((a, m) => a + m.importance, 0)) * 10) / 10;
	const byPerson = /* @__PURE__ */ new Map();
	for (const m of memories) if (m.relatedResidentId) byPerson.set(m.relatedResidentId, (byPerson.get(m.relatedResidentId) ?? 0) + m.valence * m.importance);
	const top = [...byPerson.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
	const other = top ? state.residents.find((x) => x.id === top[0]) : void 0;
	const strongest = [...memories].sort((a, b) => b.importance - a.importance || b.tick - a.tick)[0];
	let text;
	if (other && top && top[1] >= 8) text = `${other.firstName} tem sido uma presença boa na minha vida. Quero retribuir.`;
	else if (other && top && top[1] <= -8) text = `Ainda me custa o que se passou com ${other.firstName}. Preciso de distância — ou de uma conversa a sério.`;
	else if (sentiment >= 3) text = `Foi uma semana boa. ${strongest.summary} Fica-me na cabeça pelas melhores razões.`;
	else if (sentiment <= -3) text = `Semana pesada. ${strongest.summary} Tenho de cuidar melhor de mim.`;
	else text = `Semana tranquila em ${state.villageName}. ${strongest.summary}`;
	return {
		text,
		sentiment,
		aboutResidentId: other?.id
	};
}
/** Reflexão semanal (Smallville). Pode ser chamada diariamente: só reflete quem não reflete há 7 dias. */
function reflectWeekly(state) {
	let made = 0;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.lifeStage === "bebe") continue;
		const last = r.reflections?.[0]?.tick;
		if (last !== void 0 && state.clock.totalTicks - last < 168) continue;
		let recent = r.memories.filter((m) => state.clock.totalTicks - m.tick <= 168);
		if (recent.length < 2) recent = [...r.memories].sort((a, b) => b.importance - a.importance || b.tick - a.tick).slice(0, 8);
		const refl = reflectionText(state, r, recent);
		r.reflections = [{
			tick: state.clock.totalTicks,
			...refl
		}, ...r.reflections ?? []].slice(0, 12);
		made++;
	}
	return made;
}
/** Backfill para saves anteriores às reflexões: todos passam a ter uma visível. */
function ensureReflections(state, ageTicks = 0) {
	let made = 0;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.lifeStage === "bebe") continue;
		if ((r.reflections?.length ?? 0) > 0) continue;
		const memories = [...r.memories].sort((a, b) => b.importance - a.importance || b.tick - a.tick).slice(0, 8);
		r.reflections = [{
			tick: state.clock.totalTicks - ageTicks,
			...reflectionText(state, r, memories)
		}];
		made++;
	}
	return made;
}
// src/agents/skills.ts
function hashText$1(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0) / 0xffffffff;
}
/**
* Competência inicial individual: anos de experiência têm retorno decrescente
* (não saturam todos no mesmo teto), educação e traços contam, e uma variação
* determinística por pessoa/profissão evita fichas clonadas.
*/
function baselineSkill(r) {
	const years = Math.max(0, Math.min(r.age, 72) - 16);
	const experience = 58 * (1 - Math.exp(-years / 24));
	const education = Math.min(100, Math.max(0, r.educationLevel ?? 0)) / 100 * 18;
	const traits = ((r.personality?.conscienciosidade ?? 50) - 50) * .16 + ((r.personality?.abertura ?? 50) - 50) * .07;
	const individual = (hashText$1(`${r.id}|${r.name}|${r.profession}`) - .5) * 24;
	const childCap = r.age < 12 ? 18 : r.age < 16 ? 32 : r.age < 18 ? 45 : 92;
	const retirement = r.age > 72 ? Math.min(10, (r.age - 72) * .35) : 0;
	return Math.round(Math.max(3, Math.min(childCap, 8 + experience + education + traits + individual - retirement)) * 10) / 10;
}
function skillOf(r) {
	return typeof r.skillLevel === "number" && Number.isFinite(r.skillLevel) ? r.skillLevel : baselineSkill(r);
}
function skillTitle(r) {
	const s = skillOf(r);
	return s >= 90 ? "Mestre" : s >= 75 ? "Especialista" : s >= 50 ? "Experiente" : s >= 25 ? "Competente" : "Aprendiz";
}
function wageMultiplier(r) {
	return .85 + skillOf(r) / 200;
}
function practiceSkill(state, r) {
	const before = skillOf(r);
	const gain = .03 * ((r.education?.completedAreas.length ?? 0) > 0 ? 1.35 : 1) * (.55 + (r.personality.abertura + r.personality.conscienciosidade) / 180) * (1 - before / 130);
	r.skillLevel = Math.min(100, Math.round((before + gain) * 100) / 100);
	for (const mark of [
		50,
		75,
		90
	]) if (before < mark && r.skillLevel >= mark) addMemory(state, r, {
		type: "trabalho",
		summary: `Tornei-me ${skillTitle(r).toLowerCase()} em ${r.profession}. Anos de prática a dar frutos.`,
		importance: 8,
		valence: 8,
		locationId: r.locationId
	});
}
// src/world/locations.ts
/** Locais iniciais de Valadares distribuídos pela costa (oeste) até ao interior (este) */
function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = a + 0x6d2b79f5 | 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
/** Impressão digital do desenho da aldeia (posições+ cores). */
function layoutFingerprint(locations) {
	const raw = locations.map((l) => `${l.id}:${l.x},${l.y},${l.facadeColor ?? ""}`).join("|");
	let h1 = 0x811c9dc5, h2 = 16777619;
	for (let i = 0; i < raw.length; i++) {
		h1 = Math.imul(h1 ^ raw.charCodeAt(i), 16777619);
		h2 = Math.imul(h2 + raw.charCodeAt(i), 0x85ebca6b);
	}
	return `lay_${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}
var FACADE_PALETTES = {
	costa: [
		"#f6ead2",
		"#ffffff",
		"#e8dec8",
		"#f3e2c7",
		"#eaf2f5"
	],
	montanha: [
		"#e8e0d0",
		"#d9cfc0",
		"#f0e6d6",
		"#e2d5c3",
		"#efe9dc"
	],
	planicie: [
		"#fdf6e0",
		"#f7ead0",
		"#fffaf0",
		"#f3e5c8",
		"#fbf3df"
	],
	floresta: [
		"#eef0e2",
		"#e4ead8",
		"#f2efe4",
		"#e9e4d2",
		"#f5f0e6"
	]
};
var FIXED = /* @__PURE__ */ new Set([
	"praia",
	"pesca",
	"cais",
	"praca"
]);
/** Corredor reservado da avenida central: faixa horizontal pelo meio
*  da aldeia, do passeio oeste (x 12,5) à saída este (estação, x 56),
*  com a praça a atravessá-la como espaço aberto e a Junta a fechar
*  a ponta este. Nenhum edifício pode sobrepor esta faixa — lotes,
*  reorganização e terrenos livres contornam-na sempre. */
var AVENUE_CORRIDOR = {
	x: 12.5,
	y: 20,
	w: 43.5,
	h: 2
};
var LOT = (id, zone, x, y, w, h, doorX, doorY) => ({
	id,
	zone,
	x,
	y,
	w,
	h,
	doorX,
	doorY
});
/** Lotes-base (desenho 0). Casas 4×4 em lotes de fileira; serviços nos
*  lotes da zona. Portas viradas para a rua mais próxima. */
var BASE_LOTS = [
	LOT("praca", "centro", 27, 17, 9, 7, 31, 20),
	LOT("padaria", "comercio", 25, 10, 5, 4, 27, 14),
	LOT("mercado", "comercio", 32, 10, 6, 4, 35, 14),
	LOT("cafe", "comercio", 25, 26, 5, 4, 27, 26),
	LOT("igreja", "igreja-cemiterio", 32, 26, 6, 6, 35, 26),
	LOT("cemiterio", "igreja-cemiterio", 39, 26, 6, 6, 39, 29),
	LOT("centro_saude", "servicos-publicos", 41, 9, 6, 5, 44, 14),
	LOT("escola", "servicos-publicos", 48, 9, 7, 5, 51, 14),
	LOT("junta", "junta", 47, 15, 7, 5, 50, 20),
	LOT("oficina_grafica", "trabalho", 47, 26, 7, 5, 50, 26),
	LOT("deposito_agua", "utilidades", 56, 8, 5, 4, 56, 10),
	LOT("posto_luz", "utilidades", 56, 14, 5, 4, 56, 16),
	LOT("estacao_comboio", "transportes", 56, 23, 6, 4, 56, 24),
	LOT("paragem_autocarro", "transportes", 56, 29, 5, 3, 56, 30),
	LOT("horta_comunitaria", "horta", 42, 33, 6, 4, 42, 35),
	LOT("lote_apartamentos_norte", "apartamentos", 56, 1, 6, 5, 56, 3),
	LOT("lote_apartamentos_sul", "apartamentos", 56, 35, 6, 5, 56, 37),
	LOT("lote_casa_1", "habitacao", 14, 2, 4, 4, 16, 6),
	LOT("lote_casa_2", "habitacao", 20, 2, 4, 4, 22, 6),
	LOT("lote_casa_3", "habitacao", 27, 2, 4, 4, 29, 6),
	LOT("lote_casa_4", "habitacao", 34, 2, 4, 4, 36, 6),
	LOT("lote_casa_5", "habitacao", 41, 2, 4, 4, 43, 6),
	LOT("lote_casa_6", "habitacao", 48, 2, 4, 4, 50, 6),
	LOT("lote_casa_7", "habitacao", 15, 9, 4, 4, 19, 11),
	LOT("lote_casa_8", "habitacao", 15, 27, 4, 4, 19, 29),
	LOT("lote_casa_9", "habitacao", 42, 16, 4, 4, 42, 18),
	LOT("lote_casa_10", "habitacao", 15, 15, 4, 4, 19, 17),
	LOT("lote_casa_11", "habitacao", 14, 36, 4, 4, 16, 36),
	LOT("lote_casa_12", "habitacao", 20, 36, 4, 4, 22, 36),
	LOT("lote_casa_13", "habitacao", 27, 36, 4, 4, 29, 36),
	LOT("lote_casa_14", "habitacao", 34, 36, 4, 4, 36, 36)
];
/** Lotes das 2 casas fundadoras (oeste, perto da praça e do mar/bioma). */
var FOUNDING_HOUSE_LOTS = ["lote_casa_7", "lote_casa_8"];
var CENTRO_LOTS = /* @__PURE__ */ new Set([
	"praca",
	"padaria",
	"mercado",
	"cafe",
	"igreja",
	"cemiterio"
]);
/** Desenho das ruas escolhido pela semente: 0 base, 1 espelho
*  norte-sul, 2 centro deslocado a oeste. */
function lotPlanVariant(layoutSeed) {
	if (layoutSeed === void 0) return 0;
	const r = mulberry32(layoutSeed ^ 0x4c4f5453)();
	return r < .34 ? 0 : r < .67 ? 1 : 2;
}
/** Catálogo completo de lotes da aldeia (semente = desenho próprio). */
function villageLotPlan(layoutSeed) {
	const variant = lotPlanVariant(layoutSeed);
	return BASE_LOTS.map((lot) => {
		if (variant === 1) return {
			...lot,
			y: 42 - lot.y - lot.h,
			doorY: 42 - lot.doorY
		};
		if (variant === 2 && CENTRO_LOTS.has(lot.id)) return {
			...lot,
			x: lot.x - 2,
			doorX: lot.doorX - 2
		};
		return { ...lot };
	});
}
var rectsOverlap = (a, b, margin = 0) => a.x - margin < b.x + b.w && a.x + a.w + margin > b.x && a.y - margin < b.y + b.h && a.y + a.h + margin > b.y;
/** Lote de apartamentos livre numa das pontas (norte primeiro), ou null
*  se as duas pontas já tiverem prédio/edifício. */
function findFreeApartmentTip(locations, layoutSeed) {
	for (const lot of villageLotPlan(layoutSeed).filter((l) => l.zone === "apartamentos")) if (!locations.some((l) => rectsOverlap(lot, l))) return lot;
	return null;
}
/** O retângulo invade a faixa reservada da avenida central? A praça
*  é a única exceção (espaço aberto atravessado pela avenida). */
function overlapsAvenue(rect) {
	return rectsOverlap(rect, AVENUE_CORRIDOR);
}
var JUNTA_ID = "junta";
/** Edifício da Junta: existe sempre (também na fundação — é a sede
*  do Governo Local, não um serviço), a fechar a ponta este da
*  avenida central, com a praça na outra ponta. Saves antigos sem
*  ele ganham-no no lote; quem o tiver fora do sítio é levado para
*  lá pela reorganização da migração. */
function ensureJuntaLocation(locations, layoutSeed) {
	if (locations.some((l) => l.id === "junta")) return false;
	const lot = villageLotPlan(layoutSeed).find((l) => l.id === JUNTA_ID);
	locations.push({
		id: JUNTA_ID,
		name: "Edifício da Junta",
		type: "junta",
		x: lot.x,
		y: lot.y,
		w: lot.w,
		h: lot.h,
		doorX: lot.doorX,
		doorY: lot.doorY,
		capacity: 20,
		facadeColor: "#f3ead6",
		accentColor: "#2e5e4e",
		isOutdoor: false,
		description: "Sede do Governo Local, a fechar a avenida central com a praça na outra ponta: é aqui que os pedidos dos habitantes são apresentados e deliberados."
	});
	return true;
}
/** Locais de paisagem que nunca se mexem (oeste: mar/bioma). */
var LANDSCAPE_IDS = /* @__PURE__ */ new Set([
	"praia",
	"pesca",
	"cais"
]);
/**
* Reorganiza uma aldeia JÁ EXISTENTE para o plano de lotes (Silvio,
* 2026-12-24: «Sim em todas»): cada edifício vai para o lote da sua
* zona — comércio à volta da praça, cemitério ao lado da igreja,
* estação+paragem na saída este, casas nas fileiras de habitação,
* apartamentos nas pontas. Só mudam x/y/w/h/porta: ids, nomes,
* moradores (residentIds/homeId), serviços, cores, capacidade e
* história ficam intactos — ninguém perde casa nem emprego.
* Casas fundadoras (casa_1/casa_2) vão para os lotes fundadores;
* as restantes para o lote livre mais perto de onde já estavam.
* Edifícios a mais para os lotes (aldeia antiga com casas/prédios
* além do plano) ficam num terreno livre fora dos lotes reservados,
* sem sobrepor nada — nunca são apagados. Idempotente: correr outra
* vez sobre uma aldeia já organizada move 0 edifícios.
*/
function reorganizeLocationsToLotPlan(locations, layoutSeed) {
	const plan = villageLotPlan(layoutSeed);
	const lotById = new Map(plan.map((l) => [l.id, l]));
	const placed = [];
	const movedIds = [];
	const applyRect = (loc, rect) => {
		if (loc.x !== rect.x || loc.y !== rect.y || loc.w !== rect.w || loc.h !== rect.h || loc.doorX !== rect.doorX || loc.doorY !== rect.doorY) {
			loc.x = rect.x;
			loc.y = rect.y;
			loc.w = rect.w;
			loc.h = rect.h;
			loc.doorX = rect.doorX;
			loc.doorY = rect.doorY;
			movedIds.push(loc.id);
		}
		placed.push({
			x: loc.x,
			y: loc.y,
			w: loc.w,
			h: loc.h
		});
	};
	const freePlotFor = (loc) => {
		const praca = locations.find((l) => l.id === "praca");
		const pcx = praca ? praca.x + praca.w / 2 : 31;
		for (const margin of [
			1,
			.5,
			0
		]) {
			let best = null;
			for (let x = 13; x + loc.w <= 63; x++) for (let y = 1; y + loc.h <= 41; y++) {
				const rect = {
					x,
					y,
					w: loc.w,
					h: loc.h
				};
				if (placed.some((p) => rectsOverlap(rect, p, margin))) continue;
				if (plan.some((l) => rectsOverlap(rect, l))) continue;
				if (overlapsAvenue(rect)) continue;
				const score = Math.hypot(x - loc.x, y - loc.y);
				if (!best || score < best.score) best = {
					x,
					y,
					score
				};
			}
			if (best) return {
				x: best.x,
				y: best.y,
				w: loc.w,
				h: loc.h,
				doorX: pcx < best.x + loc.w / 2 ? best.x : best.x + loc.w,
				doorY: best.y + Math.floor(loc.h / 2)
			};
		}
		return {
			x: loc.x,
			y: loc.y,
			w: loc.w,
			h: loc.h,
			doorX: loc.doorX,
			doorY: loc.doorY
		};
	};
	for (const loc of locations) if (LANDSCAPE_IDS.has(loc.id)) placed.push({
		x: loc.x,
		y: loc.y,
		w: loc.w,
		h: loc.h
	});
	const handled = new Set(LANDSCAPE_IDS);
	for (const loc of locations) {
		if (handled.has(loc.id) || loc.type === "casa") continue;
		const lot = lotById.get(loc.id);
		if (!lot) continue;
		applyRect(loc, lot);
		handled.add(loc.id);
	}
	const tips = plan.filter((l) => l.zone === "apartamentos");
	const apartments = locations.filter((l) => !handled.has(l.id) && l.type === "casa" && l.housingKind === "apartamentos").sort((a, b) => a.id.localeCompare(b.id, void 0, { numeric: true }));
	for (const loc of apartments) {
		const free = tips.filter((t) => !placed.some((p) => rectsOverlap(t, p)));
		if (free.length > 0) applyRect(loc, free.sort((a, b) => Math.hypot(a.x - loc.x, a.y - loc.y) - Math.hypot(b.x - loc.x, b.y - loc.y))[0]);
		else applyRect(loc, freePlotFor({
			...loc,
			w: 6,
			h: 5
		}));
		handled.add(loc.id);
	}
	const houseLots = plan.filter((l) => l.zone === "habitacao");
	const houses = locations.filter((l) => !handled.has(l.id) && l.type === "casa").sort((a, b) => {
		const rank = (id) => id === "casa_1" ? 0 : id === "casa_2" ? 1 : 2;
		return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id, void 0, { numeric: true });
	});
	for (const loc of houses) {
		const free = houseLots.filter((t) => !placed.some((p) => rectsOverlap(t, p)));
		let lot;
		if (loc.id === "casa_1" || loc.id === "casa_2") lot = free.find((t) => t.id === FOUNDING_HOUSE_LOTS[loc.id === "casa_1" ? 0 : 1]);
		lot ??= free.sort((a, b) => Math.hypot(a.x - loc.x, a.y - loc.y) - Math.hypot(b.x - loc.x, b.y - loc.y))[0];
		if (lot) applyRect(loc, lot);
		else applyRect(loc, freePlotFor({
			...loc,
			w: 4,
			h: 4
		}));
		handled.add(loc.id);
	}
	for (const loc of locations) {
		if (handled.has(loc.id)) continue;
		applyRect(loc, placed.some((p) => rectsOverlap(loc, p)) || plan.some((l) => rectsOverlap(loc, l)) || overlapsAvenue(loc) ? freePlotFor(loc) : {
			x: loc.x,
			y: loc.y,
			w: loc.w,
			h: loc.h,
			doorX: loc.doorX,
			doorY: loc.doorY
		});
		handled.add(loc.id);
	}
	return {
		moved: movedIds.length,
		movedIds
	};
}
/** Depois de reorganizar, quem estava num edifício movido passa para
*  a porta nova desse edifício (sem caminho antigo a atravessar a
*  aldeia nova). Só toca em quem estava num local movido. */
function snapPeopleToMovedLocations(locations, movedIds, people) {
	if (movedIds.length === 0) return;
	const moved = new Set(movedIds);
	const byId = new Map(locations.map((l) => [l.id, l]));
	for (const person of people) {
		if (!moved.has(person.locationId)) continue;
		const loc = byId.get(person.locationId);
		if (!loc) continue;
		person.x = loc.doorX;
		person.y = loc.doorY;
		if (person.currentPath) person.currentPath = [];
	}
}
/**
* Layout procedural único por aldeia: mesma estrutura funcional (ids,
* serviços, caminhos), desenho diferente — posições e cores geradas da
* seed+bioma. Sem seed, o desenho clássico de Valadares (saves/testes).
*/
function createInitialLocations(layoutSeed, biome = "costa") {
	const locations = [
		{
			id: "praia",
			name: "Praia da Aldeia",
			type: "praia",
			x: 4,
			y: 13,
			w: 8,
			h: 18,
			doorX: 12,
			doorY: 22,
			capacity: 30,
			isOutdoor: true,
			description: "Areal extenso e passeio marítimo batido pela brisa atlântica."
		},
		{
			id: "pesca",
			name: "Cais do Zé Manel",
			type: "pesca",
			x: 7,
			y: 33,
			w: 6,
			h: 5,
			doorX: 13,
			doorY: 34,
			capacity: 6,
			serviceId: "srv_pesca",
			isOutdoor: true,
			description: "Pequeno abrigo de barcos e redes onde chega o peixe fresco."
		},
		{
			id: "praca",
			name: "Praça da Aldeia",
			type: "praca",
			x: 26,
			y: 18,
			w: 9,
			h: 7,
			doorX: 30,
			doorY: 21,
			capacity: 35,
			isOutdoor: true,
			description: "Jardim central com coreto, bancos de madeira e candeeiros antigos."
		},
		{
			id: "cafe",
			name: "Café Atlântico",
			type: "cafe",
			x: 25,
			y: 26,
			w: 5,
			h: 4,
			doorX: 27,
			doorY: 26,
			capacity: 16,
			serviceId: "srv_cafe",
			facadeColor: "#e8dec8",
			accentColor: "#2563a6",
			isOutdoor: false,
			description: "Esplanada soalheira, café de balcão e o ponto quente das notícias da aldeia."
		},
		{
			id: "padaria",
			name: "Padaria do Largo",
			type: "padaria",
			x: 25,
			y: 10,
			w: 5,
			h: 4,
			doorX: 27,
			doorY: 14,
			capacity: 10,
			serviceId: "srv_padaria",
			facadeColor: "#f6efe2",
			accentColor: "#c96f3a",
			isOutdoor: false,
			description: "Pão quente ao raiar do dia, broa de milho e pastéis de nata."
		},
		{
			id: "mercado",
			name: "Mercado da Maré",
			type: "mercado",
			x: 33,
			y: 10,
			w: 6,
			h: 4,
			doorX: 36,
			doorY: 14,
			capacity: 14,
			serviceId: "srv_mercado",
			facadeColor: "#efe7d6",
			accentColor: "#2f6f55",
			isOutdoor: false,
			description: "Mercearia e bancas de frescos abastecidas pela terra e pelo mar."
		},
		{
			id: "igreja",
			name: "Igreja Matriz",
			type: "igreja",
			x: 32,
			y: 26,
			w: 6,
			h: 6,
			doorX: 35,
			doorY: 26,
			capacity: 30,
			serviceId: "srv_igreja",
			facadeColor: "#faf7f2",
			accentColor: "#22558f",
			isOutdoor: false,
			description: "Igreja branca com azulejos azuis e sino que marca as festas e despedidas."
		},
		{
			id: "cemiterio",
			name: "Cemitério Paroquial",
			type: "cemiterio",
			x: 39,
			y: 26,
			w: 6,
			h: 6,
			doorX: 39,
			doorY: 29,
			capacity: 18,
			isOutdoor: true,
			description: "Espaço sereno de ciprestes onde a aldeia recorda os seus antepassados."
		},
		{
			id: "escola",
			name: "Escola Básica",
			type: "escola",
			x: 48,
			y: 9,
			w: 7,
			h: 5,
			doorX: 51,
			doorY: 14,
			capacity: 18,
			serviceId: "srv_escola",
			facadeColor: "#f5efe6",
			accentColor: "#b54c3b",
			isOutdoor: false,
			description: "Salas cheias de luz onde crescem as novas gerações da aldeia."
		},
		{
			id: "centro_saude",
			name: "Centro de Saúde",
			type: "centro_saude",
			x: 41,
			y: 9,
			w: 6,
			h: 5,
			doorX: 44,
			doorY: 14,
			capacity: 12,
			serviceId: "srv_saude",
			facadeColor: "#f7fafc",
			accentColor: "#2b7a78",
			isOutdoor: false,
			description: "Posto médico comunitário para consultas, receitas e emergências."
		},
		{
			id: "oficina_grafica",
			name: "Oficina Gráfica",
			type: "oficina_grafica",
			x: 47,
			y: 26,
			w: 7,
			h: 5,
			doorX: 50,
			doorY: 26,
			capacity: 12,
			serviceId: "srv_grafica",
			facadeColor: "#dfd8cd",
			accentColor: "#3f536e",
			isOutdoor: false,
			description: "Tipografia e impressão tradicional com encomendas de todo o concelho."
		},
		{
			id: "paragem_autocarro",
			name: "Paragem de Autocarro",
			type: "paragem_autocarro",
			x: 56,
			y: 29,
			w: 5,
			h: 3,
			doorX: 56,
			doorY: 30,
			capacity: 12,
			serviceId: "srv_autocarro",
			isOutdoor: true,
			description: "Ligação horária de autocarro à cidade vizinha."
		},
		{
			id: "estacao_comboio",
			name: "Estação Ferroviária",
			type: "estacao_comboio",
			x: 56,
			y: 23,
			w: 6,
			h: 4,
			doorX: 56,
			doorY: 24,
			capacity: 20,
			isOutdoor: false,
			facadeColor: "#e9e2d4",
			accentColor: "#7a4a21",
			description: "Comboios para a cidade vizinha; chegadas às 09:00 e 15:00."
		},
		{
			id: "cais",
			name: "Cais / Embarcadouro",
			type: "cais",
			x: 5,
			y: 5,
			w: 6,
			h: 4,
			doorX: 11,
			doorY: 7,
			capacity: 16,
			isOutdoor: true,
			description: "Barcos de passageiros; chegadas às 11:00 e 17:00, suspensos com temporal."
		},
		{
			id: "junta",
			name: "Edifício da Junta",
			type: "junta",
			x: 47,
			y: 15,
			w: 7,
			h: 5,
			doorX: 50,
			doorY: 20,
			capacity: 20,
			facadeColor: "#f3ead6",
			accentColor: "#2e5e4e",
			isOutdoor: false,
			description: "Sede do Governo Local, a fechar a avenida central com a praça na outra ponta: é aqui que os pedidos dos habitantes são apresentados e deliberados."
		},
		{
			id: "casa_1",
			name: "Casa do Pescador",
			type: "casa",
			x: 16,
			y: 28,
			w: 4,
			h: 4,
			doorX: 18,
			doorY: 28,
			capacity: 4,
			residentIds: [],
			facadeColor: "#f3eee4",
			accentColor: "#2b6cb0",
			builtYear: 1968,
			isOutdoor: false,
			description: "Moradia junto ao caminho do mar com cheiro a sal e redes na varanda."
		},
		{
			id: "casa_2",
			name: "Casa das Camélias",
			type: "casa",
			x: 17,
			y: 9,
			w: 4,
			h: 4,
			doorX: 19,
			doorY: 13,
			capacity: 5,
			residentIds: [],
			facadeColor: "#faf3e0",
			accentColor: "#c05621",
			builtYear: 1974,
			isOutdoor: false,
			description: "Casa acolhedora rodeada de camélias cor-de-rosa e quintal de horta."
		},
		{
			id: "casa_3",
			name: "Casa do Moinho",
			type: "casa",
			x: 24,
			y: 3,
			w: 4,
			h: 4,
			doorX: 26,
			doorY: 7,
			capacity: 5,
			residentIds: [],
			facadeColor: "#f7f2ea",
			accentColor: "#2f855a",
			builtYear: 1982,
			isOutdoor: false,
			description: "Vivenda familiar próxima da padaria."
		},
		{
			id: "casa_4",
			name: "Casa da Azinheira",
			type: "casa",
			x: 33,
			y: 3,
			w: 4,
			h: 4,
			doorX: 35,
			doorY: 7,
			capacity: 5,
			residentIds: [],
			facadeColor: "#f2e8dc",
			accentColor: "#b83227",
			builtYear: 1988,
			isOutdoor: false,
			description: "Casa de varandim pintada em tom ocre claro."
		},
		{
			id: "casa_5",
			name: "Casa dos Azulejos",
			type: "casa",
			x: 21,
			y: 34,
			w: 4,
			h: 4,
			doorX: 23,
			doorY: 34,
			capacity: 5,
			residentIds: [],
			facadeColor: "#eef4f8",
			accentColor: "#1e4e8c",
			builtYear: 1962,
			isOutdoor: false,
			description: "Fachada forrada a azulejos azuis e brancos tradicionais."
		},
		{
			id: "casa_6",
			name: "Casa do Pinhal",
			type: "casa",
			x: 41,
			y: 36,
			w: 4,
			h: 4,
			doorX: 43,
			doorY: 36,
			capacity: 5,
			residentIds: [],
			facadeColor: "#f5f0e6",
			accentColor: "#8c5a32",
			builtYear: 1996,
			isOutdoor: false,
			description: "Moradia tranquila perto da saída para a estrada principal."
		},
		{
			id: "casa_7",
			name: "Casa da Fonte",
			type: "casa",
			x: 48,
			y: 2,
			w: 4,
			h: 4,
			doorX: 50,
			doorY: 6,
			capacity: 4,
			residentIds: [],
			facadeColor: "#f9f3e7",
			accentColor: "#3b6ea5",
			builtYear: 2004,
			isOutdoor: false,
			description: "Casa moderna de traça tradicional junto à escola e à gráfica."
		}
	];
	if (biome !== "costa") {
		const byId = (id) => locations.find((l) => l.id === id);
		const variants = {
			floresta: {
				praia: ["Clareira do Bosque", "Clareira de relva entre pinheiros, com bancos e sombra fresca."],
				pesca: ["Serraria do Pinhal", "Madeira cortada, cogumelos e mel do bosque."],
				cais: ["Paragem da Floresta", "Autocarros e boleias pela estrada do bosque."],
				cafe: "Café da Clareira",
				mercado: "Mercado do Bosque",
				casa_1: "Casa do Lenhador"
			},
			montanha: {
				praia: ["Miradouro da Serra", "Terraço de pedra sobre os pastos e as vacas."],
				pesca: ["Queijaria da Serra", "Leite das vacas e queijo curado nas prateleiras."],
				cais: ["Paragem da Serra", "Autocarros pela estrada da montanha."],
				cafe: "Café da Serra",
				mercado: "Mercado da Serra",
				casa_1: "Casa do Pastor"
			},
			planicie: {
				praia: ["Largo da Feira", "Terreiro amplo para feiras, jogos e convívio."],
				pesca: ["Celeiro da Terra Boa", "Cereais, hortícolas e azeite da planície."],
				cais: ["Paragem do Campo", "Autocarros pela estrada da planície."],
				cafe: "Café da Terra Boa",
				mercado: "Mercado do Campo",
				casa_1: "Casa do Agricultor"
			}
		}[biome];
		const praia = byId("praia");
		praia.name = variants.praia[0];
		praia.description = variants.praia[1];
		praia.type = "praca";
		const pesca = byId("pesca");
		pesca.name = variants.pesca[0];
		pesca.description = variants.pesca[1];
		const cais = byId("cais");
		cais.name = variants.cais[0];
		cais.description = variants.cais[1];
		cais.type = "paragem_autocarro";
		byId("cafe").name = variants.cafe;
		byId("mercado").name = variants.mercado;
		byId("casa_1").name = variants.casa_1;
	}
	if (layoutSeed !== void 0) {
		const rand = mulberry32(layoutSeed);
		const palette = FACADE_PALETTES[biome] ?? FACADE_PALETTES.costa;
		const plan = villageLotPlan(layoutSeed);
		const lotById = new Map(plan.map((l) => [l.id, l]));
		const houseLots = plan.filter((l) => l.zone === "habitacao");
		const foundingLots = FOUNDING_HOUSE_LOTS.map((id) => lotById.get(id));
		const otherHouseLots = houseLots.filter((l) => !FOUNDING_HOUSE_LOTS.includes(l.id));
		for (let i = otherHouseLots.length - 1; i > 0; i--) {
			const j = Math.floor(rand() * (i + 1));
			[otherHouseLots[i], otherHouseLots[j]] = [otherHouseLots[j], otherHouseLots[i]];
		}
		let nextHouseLot = 0;
		for (const loc of locations) {
			if (FIXED.has(loc.id) && loc.id !== "praca") continue;
			let lot;
			if (loc.id === "casa_1" || loc.id === "casa_2") lot = foundingLots[loc.id === "casa_1" ? 0 : 1];
			else if (loc.type === "casa") lot = otherHouseLots[nextHouseLot++];
			else lot = lotById.get(loc.id);
			if (!lot) continue;
			loc.x = lot.x;
			loc.y = lot.y;
			loc.w = lot.w;
			loc.h = lot.h;
			loc.doorX = lot.doorX;
			loc.doorY = lot.doorY;
			if (loc.facadeColor) loc.facadeColor = palette[Math.floor(rand() * palette.length)];
		}
	}
	return {
		locations,
		edges: buildPathNetwork(locations, biome)
	};
}
/**
* Linhas das ruas do plano de lotes, derivadas da praça (valem para os
* três desenhos: base, espelho norte-sul e centro deslocado): ruas
* horizontais entre as fileiras de lotes e verticais no passeio oeste,
* a oeste da praça e na saída este (estação/paragem/utilidades).
* A avenida central (y 21, faixa reservada y 20–22) é a linha
* principal: da praça à Junta/estação, direita e larga.
*/
function streetGridLines(locations) {
	const praca = locations.find((l) => l.id === "praca");
	const px = praca?.x ?? 27, py = praca?.y ?? 17;
	const ph = praca?.h ?? 7;
	return {
		x: [
			12.5,
			px - 3.5,
			54.5
		],
		y: [
			py - 10,
			py - 1.5,
			21,
			py + ph + 1,
			py + ph + 8.5
		]
	};
}
function roadClassOfSegment(a, b, locations) {
	const horizontal = Math.abs(a.y - b.y) <= .01;
	const vertical = Math.abs(a.x - b.x) <= .01;
	if (horizontal && Math.abs(a.y - 21) <= .76 && Math.max(a.x, b.x) > AVENUE_CORRIDOR.x && Math.min(a.x, b.x) < AVENUE_CORRIDOR.x + AVENUE_CORRIDOR.w) return "avenida";
	const streets = streetGridLines(locations);
	if (horizontal && streets.y.some((sy) => Math.abs(a.y - sy) <= .76)) return "principal";
	if (vertical && streets.x.some((sx) => Math.abs(a.x - sx) <= .76)) return "principal";
	return "viela";
}
var ROAD_HALF_WIDTH = {
	avenida: 1,
	principal: .65,
	viela: .45
};
/** Verifica se um ponto (x, y) em coordenadas de grelha cai em cima de um caminho/estrada (ou da estrada do autocarro). */
function isPointOnRoad(x, y, edges, locations, margin = .9) {
	const stop = locations.find((l) => l.type === "paragem_autocarro");
	if (stop) {
		const busRoadY = stop.y + stop.h + 1.55;
		if (Math.abs(y - busRoadY) < 1.35 + margin) return true;
	}
	for (const edge of edges) {
		const pts = edge.waypoints;
		for (let i = 0; i + 1 < pts.length; i++) {
			const a = pts[i], b = pts[i + 1];
			const dx = b.x - a.x, dy = b.y - a.y;
			const len2 = dx * dx + dy * dy;
			const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
			if (Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)) < ROAD_HALF_WIDTH[roadClassOfSegment(a, b, locations)] + margin) return true;
		}
	}
	return false;
}
/** A rede ainda tem troços diagonais longos (traçado antigo, anterior
*  às ruas direitas)? Serve para o servidor regenerar a rede uma vez. */
function hasDiagonalStreets(edges) {
	return edges.some((e) => e.waypoints.some((p, i) => {
		if (i === 0) return false;
		const a = e.waypoints[i - 1];
		return Math.abs(p.x - a.x) > .01 && Math.abs(p.y - a.y) > .01 && Math.hypot(p.x - a.x, p.y - a.y) > 1.5;
	}));
}
/**
* Rede de estradas e caminhos da aldeia, gerada das posições REAIS dos
* edifícios (cada aldeia tem layout próprio): cada local liga à praça e
* ao vizinho mais próximo, com o traçado calculado por A* ortogonal
* (só horizontal/vertical, penalização por virar) numa grelha de meio
* tile que contorna edifícios fechados, a fonte da praça e o mar
* (costa). Desde o plano de lotes (Silvio, 2026-12-24: «estradas e
* caminhos mais direitos») as ruas são direitas e alinhadas aos lotes:
* cantos a 90°, corredores de rua entre fileiras com desconto forte de
* custo e troços já abertos reutilizados — ruas-tronco partilhadas em
* vez de uma teia de atalhos diagonais. Os colonos andam por estes
* waypoints (findPath), logo nunca atravessam telhados nem o mar.
*/
function buildPathNetwork(locations, biome = "costa", existing = []) {
	if (locations.length < 2) return [];
	const praca = locations.find((l) => l.id === "praca") ?? locations[0];
	const STEP = .5;
	const GW = Math.round(64 / STEP) + 1;
	const GH = Math.round(42 / STEP) + 1;
	const obstacles = locations.filter((l) => !l.isOutdoor || l.type === "cemiterio" || l.type === "estacao_comboio" || l.type === "pesca" || l.type === "cais");
	const fountain = praca.type === "praca" ? {
		cx: praca.x + praca.w / 2,
		cy: praca.y + praca.h / 2
	} : null;
	const blocked = (x, y) => {
		if (x < .4 || y < .4 || x > 63.6 || y > 41.6) return true;
		if (biome === "costa" && x < 10.3) return true;
		if (fountain && ((x - fountain.cx) / 2.7) ** 2 + ((y - fountain.cy) / 2) ** 2 < 1) return true;
		return obstacles.some((l) => x > l.x - .55 && x < l.x + l.w + .55 && y > l.y - .55 && y < l.y + l.h + .55);
	};
	const nearWall = (x, y) => obstacles.some((l) => x > l.x - 1.35 && x < l.x + l.w + 1.35 && y > l.y - 1.35 && y < l.y + l.h + 1.35);
	const streets = streetGridLines(locations);
	const onStreet = (x, y) => streets.y.some((sy) => Math.abs(y - sy) <= .75) || streets.x.some((sx) => Math.abs(x - sx) <= .75);
	const onAvenue = (x, y) => Math.abs(y - 21) <= .75 && x >= AVENUE_CORRIDOR.x && x <= AVENUE_CORRIDOR.x + AVENUE_CORRIDOR.w;
	const blockedGrid = /* @__PURE__ */ new Uint8Array(10965);
	const nearGrid = /* @__PURE__ */ new Uint8Array(10965);
	const streetGrid = /* @__PURE__ */ new Uint8Array(10965);
	const avenueGrid = /* @__PURE__ */ new Uint8Array(10965);
	for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
		if (blocked(gx * STEP, gy * STEP)) blockedGrid[gy * GW + gx] = 1;
		else if (nearWall(gx * STEP, gy * STEP)) nearGrid[gy * GW + gx] = 1;
		if (onStreet(gx * STEP, gy * STEP)) streetGrid[gy * GW + gx] = 1;
		if (onAvenue(gx * STEP, gy * STEP)) avenueGrid[gy * GW + gx] = 1;
	}
	/** Pontos de chegada ao caminho: fora do edifício, junto à porta,
	*  ordenados por preferência. Vários candidatos porque o melhor pode
	*  cair numa bolsa fechada entre edifícios vizinhos — aí tenta-se o
	*  seguinte até o A* encontrar saída. */
	const approachCandidates = (loc, toward) => {
		if (loc.type === "praca" && fountain) return [
			{
				x: fountain.cx,
				y: fountain.cy - 2.5
			},
			{
				x: fountain.cx,
				y: fountain.cy + 2.5
			},
			{
				x: fountain.cx - 3.5,
				y: fountain.cy
			},
			{
				x: fountain.cx + 3.5,
				y: fountain.cy
			}
		].filter((c) => !blocked(c.x, c.y)).sort((a, b) => Math.hypot(a.x - toward.x, a.y - toward.y) - Math.hypot(b.x - toward.x, b.y - toward.y));
		if (loc.isOutdoor && loc.type !== "cemiterio" && loc.type !== "pesca" && loc.type !== "cais") return [{
			x: loc.doorX,
			y: loc.doorY
		}];
		const x0 = loc.x - 1, x1 = loc.x + loc.w + 1;
		const y0 = loc.y - 1, y1 = loc.y + loc.h + 1;
		const candidates = [];
		for (let x = x0; x <= x1; x += .5) candidates.push({
			x,
			y: y0
		}, {
			x,
			y: y1
		});
		for (let y = y0; y <= y1; y += .5) candidates.push({
			x: x0,
			y
		}, {
			x: x1,
			y
		});
		const scored = candidates.filter((c) => !blocked(c.x, c.y)).map((c) => ({
			c,
			score: Math.hypot(c.x - loc.doorX, c.y - loc.doorY) + .3 * Math.hypot(c.x - toward.x, c.y - toward.y)
		})).sort((a, b) => a.score - b.score);
		const picked = [];
		for (const { c } of scored) {
			if (picked.every((q) => Math.hypot(q.x - c.x, q.y - c.y) > 2.2)) picked.push(c);
			if (picked.length >= 6) break;
		}
		return picked.length > 0 ? picked : [{
			x: loc.doorX,
			y: loc.doorY
		}];
	};
	const served = /* @__PURE__ */ new Set();
	const markServed = (pts) => {
		for (let i = 1; i < pts.length; i++) {
			const steps = Math.ceil(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / .25);
			for (let k = 0; k <= steps; k++) {
				const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / steps;
				const y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / steps;
				for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
					const gx = Math.round(x / STEP) + dx, gy = Math.round(y / STEP) + dy;
					if (gx >= 0 && gy >= 0 && gx < GW && gy < GH) served.add(gy * GW + gx);
				}
			}
		}
	};
	const DIRS = [
		[1, 0],
		[-1, 0],
		[0, 1],
		[0, -1]
	];
	const TURN_PENALTY = .45;
	const astar = (from, to) => {
		const sx = Math.round(from.x / STEP), sy = Math.round(from.y / STEP);
		const tx = Math.round(to.x / STEP), ty = Math.round(to.y / STEP);
		const goalCell = ty * GW + tx;
		const N = 43860;
		const gScore = new Float64Array(N).fill(1e400);
		const fScore = new Float64Array(N).fill(1e400);
		const prev = new Int32Array(N).fill(-1);
		const closed = new Uint8Array(N);
		const heap = [];
		const push = (n) => {
			heap.push(n);
			let i = heap.length - 1;
			while (i > 0) {
				const parent = i - 1 >> 1;
				if (fScore[heap[parent]] <= fScore[heap[i]]) break;
				[heap[parent], heap[i]] = [heap[i], heap[parent]];
				i = parent;
			}
		};
		const pop = () => {
			const top = heap[0];
			const last = heap.pop();
			if (heap.length > 0) {
				heap[0] = last;
				let i = 0;
				for (;;) {
					const l = i * 2 + 1, r = l + 1;
					let m = i;
					if (l < heap.length && fScore[heap[l]] < fScore[heap[m]]) m = l;
					if (r < heap.length && fScore[heap[r]] < fScore[heap[m]]) m = r;
					if (m === i) break;
					[heap[m], heap[i]] = [heap[i], heap[m]];
					i = m;
				}
			}
			return top;
		};
		const heuristic = (cx, cy) => (Math.abs(tx - cx) + Math.abs(ty - cy)) * STEP * .3;
		for (let d = 0; d < 4; d++) {
			const s0 = (sy * GW + sx) * 4 + d;
			gScore[s0] = 0;
			fScore[s0] = heuristic(sx, sy);
			push(s0);
		}
		let goalState = -1;
		while (heap.length > 0) {
			const cur = pop();
			if (closed[cur]) continue;
			closed[cur] = 1;
			const cell = Math.floor(cur / 4);
			const dir = cur % 4;
			if (cell === goalCell) {
				goalState = cur;
				break;
			}
			const cx = cell % GW, cy = Math.floor(cell / GW);
			for (let d = 0; d < 4; d++) {
				const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1];
				if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
				const nCell = ny * GW + nx;
				if (nCell !== goalCell && blockedGrid[nCell]) continue;
				const n = nCell * 4 + d;
				if (closed[n]) continue;
				let cost = STEP;
				if (avenueGrid[nCell]) cost *= .22;
				else if (served.has(nCell)) cost *= .3;
				else if (streetGrid[nCell]) cost *= .38;
				else if (nearGrid[nCell]) cost *= 1.6;
				if (d !== dir) cost += TURN_PENALTY;
				const g = gScore[cur] + cost;
				if (g < gScore[n]) {
					gScore[n] = g;
					prev[n] = cur;
					fScore[n] = g + heuristic(nx, ny);
					push(n);
				}
			}
		}
		if (goalState === -1) return null;
		const pts = [];
		for (let cur = goalState; cur !== -1; cur = prev[cur]) {
			const cell = Math.floor(cur / 4);
			const pt = {
				x: cell % GW * STEP,
				y: Math.floor(cell / GW) * STEP
			};
			if (!pts.length || pts[0].x !== pt.x || pts[0].y !== pt.y) pts.unshift(pt);
		}
		return pts;
	};
	const segmentFree = (a, b) => {
		const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / .25));
		for (let k = 1; k < steps; k++) {
			const x = a.x + (b.x - a.x) * k / steps;
			const y = a.y + (b.y - a.y) * k / steps;
			if (blocked(x, y)) return false;
		}
		return true;
	};
	/**
	* Simplifica a polilinha da grelha SEM criar diagonais: funde troços
	* colineares e substitui escadinhas por um único canto a 90° (L)
	* sempre que os dois troços do L estão livres e não alongam o
	* caminho. O resultado são ruas direitas: troços horizontais e
	* verticais longos, alinhados aos lotes.
	*/
	const simplify = (pts) => {
		let out = [];
		for (const pt of pts) {
			const last = out[out.length - 1];
			if (last && Math.abs(last.x - pt.x) < .001 && Math.abs(last.y - pt.y) < .001) continue;
			out.push(pt);
			while (out.length >= 3) {
				const a = out[out.length - 3], b = out[out.length - 2], c = out[out.length - 1];
				if (!(Math.abs(a.x - b.x) < .001 && Math.abs(b.x - c.x) < .001 || Math.abs(a.y - b.y) < .001 && Math.abs(b.y - c.y) < .001)) break;
				out.splice(out.length - 2, 1);
			}
		}
		const segLen = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
		let changed = true;
		while (changed && out.length > 2) {
			changed = false;
			outer: for (let i = 0; i < out.length - 2; i++) {
				let current = 0;
				for (let j = i + 2; j < out.length; j++) {
					current += segLen(out[j - 1], out[j]);
					const a = out[i], b = out[j];
					if (Math.abs(a.x - b.x) < .001 || Math.abs(a.y - b.y) < .001) {
						if (segmentFree(a, b)) {
							out.splice(i + 1, j - i - 1);
							changed = true;
							break outer;
						}
						continue;
					}
					if (segLen(a, b) > current + .001) continue;
					for (const corner of [{
						x: b.x,
						y: a.y
					}, {
						x: a.x,
						y: b.y
					}]) if (segmentFree(a, corner) && segmentFree(corner, b)) {
						out.splice(i + 1, j - i - 1, corner);
						changed = true;
						break outer;
					}
				}
			}
		}
		return out;
	};
	/**
	* Garante que nenhum troço final é diagonal: onde a porta/ponto de
	* chegada não está alinhado com a rua, insere o canto a 90° (o que
	* estiver livre). Só fica diagonal se os dois cantos estiverem
	* tapados (bolsa fechada) — aí o troço curto é o mal menor.
	*/
	const orthogonalize = (pts) => {
		const out = [];
		for (const pt of pts) {
			const last = out[out.length - 1];
			if (last && Math.abs(last.x - pt.x) > .001 && Math.abs(last.y - pt.y) > .001) {
				const corner = [{
					x: pt.x,
					y: last.y
				}, {
					x: last.x,
					y: pt.y
				}].find((c) => segmentFree(last, c) && segmentFree(c, pt));
				if (corner) out.push(corner);
			}
			if (!last || Math.abs(last.x - pt.x) > .001 || Math.abs(last.y - pt.y) > .001) out.push(pt);
		}
		return out;
	};
	const edges = [...existing];
	const seen = new Set(existing.map((e) => [e.from, e.to].sort().join("|")));
	const connected = /* @__PURE__ */ new Set();
	for (const e of existing) {
		connected.add(e.from);
		connected.add(e.to);
		markServed(e.waypoints);
	}
	const connect = (a, b) => {
		const key = [a.id, b.id].sort().join("|");
		if (a.id === b.id || seen.has(key)) return;
		seen.add(key);
		const starts = approachCandidates(a, {
			x: b.doorX,
			y: b.doorY
		});
		const ends = approachCandidates(b, {
			x: a.doorX,
			y: a.doorY
		});
		let start = starts[0], end = ends[0];
		let raw = null;
		outer: for (const st of starts) for (const en of ends) {
			raw = astar(st, en);
			if (raw) {
				start = st;
				end = en;
				break outer;
			}
		}
		if (!raw) raw = [start, end];
		const waypoints = orthogonalize(simplify([
			start,
			...raw.slice(1, -1),
			end
		])).map((p) => ({
			x: Math.round(p.x * 100) / 100,
			y: Math.round(p.y * 100) / 100
		}));
		let distance = 0;
		for (let i = 1; i < waypoints.length; i++) distance += Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].y - waypoints[i - 1].y);
		edges.push({
			from: a.id,
			to: b.id,
			waypoints,
			distance
		});
		markServed(waypoints);
	};
	const others = locations.filter((l) => l.id !== praca.id && !connected.has(l.id)).sort((a, b) => Math.hypot(a.doorX - praca.doorX, a.doorY - praca.doorY) - Math.hypot(b.doorX - praca.doorX, b.doorY - praca.doorY));
	for (const loc of others) connect(loc, praca);
	if (locations.length > 6) for (const loc of locations) {
		if (connected.size > 0 && connected.has(loc.id)) continue;
		let nearest = null;
		let best = 1e400;
		for (const other of locations) {
			if (other.id === loc.id || other.id === praca.id) continue;
			const d = Math.hypot(other.doorX - loc.doorX, other.doorY - loc.doorY);
			if (d < best) {
				best = d;
				nearest = other;
			}
		}
		if (nearest && best <= 16) connect(loc, nearest);
	}
	return edges;
}
/** Constrói lista de adjacência bidirecional */
function buildAdjacency(edges) {
	const adj = /* @__PURE__ */ new Map();
	for (const edge of edges) {
		if (!adj.has(edge.from)) adj.set(edge.from, []);
		if (!adj.has(edge.to)) adj.set(edge.to, []);
		adj.get(edge.from).push({
			to: edge.to,
			waypoints: edge.waypoints,
			distance: edge.distance
		});
		adj.get(edge.to).push({
			to: edge.from,
			waypoints: [...edge.waypoints].reverse(),
			distance: edge.distance
		});
	}
	return adj;
}
var adjacencyCache = /* @__PURE__ */ new WeakMap();
function cachedAdjacency(edges) {
	const hit = adjacencyCache.get(edges);
	if (hit && hit.len === edges.length) return hit.adj;
	const adj = buildAdjacency(edges);
	adjacencyCache.set(edges, {
		len: edges.length,
		adj
	});
	return adj;
}
var pathCache = /* @__PURE__ */ new WeakMap();
function cachedPath(edges, fromId, toId) {
	const hit = pathCache.get(edges);
	if (!hit || hit.len !== edges.length) return null;
	return hit.paths.get(`${fromId}>${toId}`) ?? null;
}
function storePath(edges, fromId, toId, path) {
	let hit = pathCache.get(edges);
	if (!hit || hit.len !== edges.length) {
		hit = {
			len: edges.length,
			paths: /* @__PURE__ */ new Map()
		};
		pathCache.set(edges, hit);
	}
	if (hit.paths.size < 4e3) hit.paths.set(`${fromId}>${toId}`, path);
}
/** Encontra o caminho mais curto entre dois locais pela rede de ruas e devolve waypoints */
function findPath(locations, edges, fromId, toId) {
	const dest = locations.find((l) => l.id === toId);
	if (!dest) return [];
	if (fromId === toId) return [{
		x: dest.doorX,
		y: dest.doorY
	}];
	const cached = cachedPath(edges, fromId, toId);
	if (cached) return cached;
	const adj = cachedAdjacency(edges);
	const dist = /* @__PURE__ */ new Map([[fromId, 0]]);
	const prev = /* @__PURE__ */ new Map();
	const done = /* @__PURE__ */ new Set();
	for (;;) {
		let cur = null;
		let best = 1e400;
		for (const [id, d] of dist) if (!done.has(id) && d < best) {
			best = d;
			cur = id;
		}
		if (cur === null || cur === toId) break;
		done.add(cur);
		for (const n of adj.get(cur) ?? []) {
			const d = best + n.distance;
			if (d < (dist.get(n.to) ?? 1e400)) {
				dist.set(n.to, d);
				prev.set(n.to, {
					from: cur,
					waypoints: n.waypoints
				});
			}
		}
	}
	if (!prev.has(toId)) return [{
		x: dest.doorX,
		y: dest.doorY
	}];
	const legs = [];
	for (let cur = toId; cur !== fromId;) {
		const step = prev.get(cur);
		legs.unshift(step.waypoints);
		cur = step.from;
	}
	const path = [];
	for (const leg of legs) for (const pt of leg) {
		const last = path[path.length - 1];
		if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > .01) path.push(pt);
	}
	storePath(edges, fromId, toId, path);
	return path;
}
/** Espaço reservado para novas casas construídas pela evolução da aldeia */
var NEW_HOUSE_SLOTS = [
	{
		x: 16,
		y: 3,
		doorX: 18,
		doorY: 7,
		connectTo: "casa_2"
	},
	{
		x: 40,
		y: 3,
		doorX: 42,
		doorY: 7,
		connectTo: "casa_4"
	},
	{
		x: 38,
		y: 24,
		doorX: 39,
		doorY: 24,
		connectTo: "praca"
	},
	{
		x: 56,
		y: 3,
		doorX: 56,
		doorY: 7,
		connectTo: "casa_7"
	},
	{
		x: 15,
		y: 36,
		doorX: 18,
		doorY: 36,
		connectTo: "casa_1"
	},
	{
		x: 56,
		y: 35,
		doorX: 56,
		doorY: 35,
		connectTo: "paragem_autocarro"
	},
	{
		x: 58,
		y: 11,
		doorX: 58,
		doorY: 14,
		connectTo: "casa_7"
	},
	{
		x: 28,
		y: 36,
		doorX: 30,
		doorY: 36,
		connectTo: "igreja"
	}
];
var CEMETERY_ID = "cemiterio";
/** Cemitério: existe sempre (também na fundação e em saves antigos),
*  num lote reservado afastado da praça, sem sobrepor edifícios.
*  É onde se consultam os mortos da aldeia. */
function ensureCemeteryLocation(locations, layoutSeed) {
	const existing = locations.find((l) => l.id === CEMETERY_ID);
	const praca = locations.find((l) => l.id === "praca");
	const pcx = praca ? praca.x + praca.w / 2 : 30;
	const pcy = praca ? praca.y + praca.h / 2 : 21;
	const clashing = existing && locations.some((l) => l.id !== "cemiterio" && existing.x < l.x + l.w && existing.x + existing.w > l.x && existing.y < l.y + l.h && existing.y + existing.h > l.y);
	const tooClose = existing && Math.hypot(existing.x + existing.w / 2 - pcx, existing.y + existing.h / 2 - pcy) < 11;
	if (existing && !clashing && !tooClose) return false;
	const igreja = locations.find((l) => l.id === "igreja");
	const planLot = villageLotPlan(layoutSeed).find((l) => l.id === CEMETERY_ID);
	const adjacentSpots = [...planLot ? [{
		x: planLot.x,
		y: planLot.y
	}] : [], ...igreja ? [
		{
			x: igreja.x + igreja.w + 1,
			y: igreja.y
		},
		{
			x: igreja.x - 6 - 1,
			y: igreja.y
		},
		{
			x: igreja.x,
			y: igreja.y + igreja.h + 1
		},
		{
			x: igreja.x,
			y: igreja.y - 6 - 1
		}
	] : []];
	for (const spot of adjacentSpots) {
		if (spot.x < 13 || spot.y < 1 || spot.x + 6 > 63 || spot.y + 6 > 41) continue;
		const rect = {
			...spot,
			w: 6,
			h: 6
		};
		if (locations.some((l) => l.id !== "cemiterio" && rectsOverlap(rect, l, .5))) continue;
		const cem = {
			id: CEMETERY_ID,
			name: "Cemitério",
			type: "cemiterio",
			x: spot.x,
			y: spot.y,
			w: 6,
			h: 6,
			doorX: igreja && igreja.x + igreja.w <= spot.x ? spot.x : spot.x + 6,
			doorY: spot.y + 3,
			capacity: 40,
			isOutdoor: true,
			description: "Espaço sereno de ciprestes ao lado da igreja, onde a aldeia recorda os seus mortos. Toca para consultar quem cá está sepultado e a sua história."
		};
		if (existing) Object.assign(existing, cem);
		else locations.push(cem);
		return true;
	}
	const rand = mulberry32((layoutSeed ?? 20250501) ^ 0x43454d49);
	const reserved = [{
		x: 42.5,
		y: 36.2,
		w: 10.5,
		h: 4.6
	}, {
		x: 54,
		y: 33.4,
		w: 9.2,
		h: 7.4
	}];
	const overlaps = (x, y, r, m) => x - m < r.x + r.w && x + 6 + m > r.x && y - m < r.y + r.h && y + 6 + m > r.y;
	let best = null;
	for (let x = 14; x + 6 <= 63; x++) for (let y = 1; y + 6 <= 41; y++) {
		const dist = Math.hypot(x + 3 - pcx, y + 3 - pcy);
		if (dist < 13) continue;
		const edge = Math.min(y - 1, 41 - (y + 6), 63 - (x + 6));
		if (edge > 6) continue;
		if (overlapsAvenue({
			x,
			y,
			w: 6,
			h: 6
		})) continue;
		if (locations.some((l) => l.id !== "cemiterio" && overlaps(x, y, l, 1.2))) continue;
		if (reserved.some((r) => overlaps(x, y, r, .5))) continue;
		const score = Math.min(dist, 26) * 2 - edge * 1.8 + rand() * 7;
		if (!best || score > best.score) best = {
			x,
			y,
			score
		};
	}
	if (!best) return false;
	const cem = {
		id: CEMETERY_ID,
		name: "Cemitério",
		type: "cemiterio",
		x: best.x,
		y: best.y,
		w: 6,
		h: 6,
		doorX: pcx < best.x + 3 ? best.x : best.x + 6,
		doorY: best.y + 3,
		capacity: 40,
		isOutdoor: true,
		description: "Espaço sereno de ciprestes onde a aldeia recorda os seus mortos. Toca para consultar quem cá está sepultado e a sua história."
	};
	if (existing) Object.assign(existing, cem);
	else locations.push(cem);
	return true;
}
var COMMUNITY_GARDEN_ID = "horta_comunitaria";
/** Lote próprio da horta comunitária: afastado da praça e do casario,
*  junto a uma margem do mapa (norte, sul ou este — nunca no mar/praia
*  nem em cima da praça), sem sobrepor locais existentes nem as zonas
*  decorativas fixas do sudeste (hortas clássicas/campo de jogos).
*  A semente da aldeia varia o sítio; uma vez criado, o local fica no
*  estado e reserva o lote — casas e serviços futuros contornam-no
*  como qualquer outro local. */
function findCommunityGardenPlot(locations, layoutSeed) {
	const praca = locations.find((l) => l.id === "praca");
	const pcx = praca ? praca.x + praca.w / 2 : 30;
	const pcy = praca ? praca.y + praca.h / 2 : 21;
	const planLot = villageLotPlan(layoutSeed).find((l) => l.id === COMMUNITY_GARDEN_ID);
	if (planLot && !locations.some((l) => l.id !== "horta_comunitaria" && rectsOverlap(planLot, l, .5))) return {
		x: planLot.x,
		y: planLot.y,
		doorX: planLot.doorX,
		doorY: planLot.doorY
	};
	const rand = mulberry32((layoutSeed ?? 20250501) ^ 0x484f5254);
	const reserved = [{
		x: 42.5,
		y: 36.2,
		w: 10.5,
		h: 4.6
	}, {
		x: 54,
		y: 33.4,
		w: 9.2,
		h: 7.4
	}];
	const overlaps = (x, y, r, margin) => x - margin < r.x + r.w && x + 6 + margin > r.x && y - margin < r.y + r.h && y + 4 + margin > r.y;
	let best = null;
	for (let x = 15; x + 6 <= 63; x++) for (let y = 1; y + 4 <= 41; y++) {
		const cx = x + 3;
		const cy = y + 2;
		const distPraca = Math.hypot(cx - pcx, cy - pcy);
		if (distPraca < 15) continue;
		const edge = Math.min(y - 1, 41 - (y + 4), 63 - (x + 6));
		if (edge > 5) continue;
		if (overlapsAvenue({
			x,
			y,
			w: 6,
			h: 4
		})) continue;
		if (locations.some((l) => l.id !== "horta_comunitaria" && overlaps(x, y, l, 1.5))) continue;
		if (reserved.some((r) => overlaps(x, y, r, .5))) continue;
		let clearance = 1e400;
		for (const l of locations) {
			if (l.id === "horta_comunitaria") continue;
			const dx = Math.max(l.x - (x + 6), x - (l.x + l.w), 0);
			const dy = Math.max(l.y - (y + 4), y - (l.y + l.h), 0);
			clearance = Math.min(clearance, Math.hypot(dx, dy));
		}
		if (clearance < 2) continue;
		const score = Math.min(distPraca, 26) * 2 + Math.min(clearance, 10) * 1.6 - edge * 1.8 + rand() * 7;
		if (!best || score > best.score) best = {
			x,
			y,
			score
		};
	}
	if (!best) return null;
	return {
		x: best.x,
		y: best.y,
		doorX: pcx < best.x + 3 ? best.x : best.x + 6,
		doorY: best.y + 2
	};
}
/** Garante o local da horta no estado (cria-o no lote afastado se ainda
*  não existir — saves de quem já a pagou recuperam-na fora da praça).
*  Devolve true se criou/repôs o local. Um lote já criado fica onde
*  está, mesmo que a aldeia cresça à volta: é o lote dela. */
function ensureCommunityGardenLocation(locations, layoutSeed) {
	const existing = locations.find((l) => l.id === COMMUNITY_GARDEN_ID);
	const praca = locations.find((l) => l.id === "praca");
	const tooClose = existing && praca && Math.hypot(existing.x + existing.w / 2 - (praca.x + praca.w / 2), existing.y + existing.h / 2 - (praca.y + praca.h / 2)) < 12;
	const clashing = existing && locations.some((l) => l.id !== "horta_comunitaria" && existing.x < l.x + l.w && existing.x + existing.w > l.x && existing.y < l.y + l.h && existing.y + existing.h > l.y);
	if (existing && !tooClose && !clashing) return false;
	const plot = findCommunityGardenPlot(locations, layoutSeed);
	if (!plot) return false;
	const garden = {
		id: COMMUNITY_GARDEN_ID,
		name: "Horta Comunitária",
		type: "horta",
		x: plot.x,
		y: plot.y,
		w: 6,
		h: 4,
		doorX: plot.doorX,
		doorY: plot.doorY,
		capacity: 12,
		isOutdoor: true,
		description: "Talhão comum afastado da aldeia, semeado pela Junta: leiras de legumes que retribuem em alimento todos os dias."
	};
	if (existing) Object.assign(existing, garden);
	else locations.push(garden);
	return true;
}
/** Terreno livre para um edifício w×h fora do plano (aldeia antiga com
*  o lote da zona já ocupado): procura perto da zona certa (`prefer` =
*  lote do plano desse edifício) e nunca rouba lotes reservados do
*  plano (habitação, apartamentos nas pontas, horta) — só relaxa essa
*  reserva se não houver mesmo outro terreno. Null = sem espaço. */
/** Verifica se um retângulo (edifício/quinta) sobrepõe a avenida, alguma rua principal da grelha, a estrada do autocarro ou qualquer caminho existente. */
function overlapsAnyRoad(rect, locations, edges) {
	if (overlapsAvenue(rect)) return true;
	const streets = streetGridLines(locations);
	if (streets.y.some((sy) => rect.y - .8 <= sy && sy <= rect.y + rect.h + .8)) return true;
	if (streets.x.some((sx) => rect.x - .8 <= sx && sx <= rect.x + rect.w + .8)) return true;
	const stop = locations.find((l) => l.type === "paragem_autocarro");
	if (stop) {
		const busRoadY = stop.y + stop.h + 1.55;
		if (rect.y - 1.5 <= busRoadY && busRoadY <= rect.y + rect.h + 1.5) return true;
	}
	const station = locations.find((l) => l.type === "estacao_comboio");
	const railX = station ? station.x + station.w + .2 : 60.2;
	if (rect.x + rect.w > railX) return true;
	if (edges && edges.length > 0) {
		const pts = [
			[rect.x, rect.y],
			[rect.x + rect.w, rect.y],
			[rect.x, rect.y + rect.h],
			[rect.x + rect.w, rect.y + rect.h],
			[rect.x + rect.w / 2, rect.y + rect.h / 2]
		];
		for (const [px, py] of pts) if (isPointOnRoad(px, py, edges, locations, .5)) return true;
	}
	return false;
}
function findFreePlot(locations, w, h, layoutSeed, prefer, edges) {
	const rand = mulberry32((layoutSeed ?? 20250501) ^ locations.length * 0x9e3779b1);
	const praca = locations.find((l) => l.id === "praca");
	const reserved = villageLotPlan(layoutSeed).filter((l) => l.zone === "habitacao" || l.zone === "apartamentos" || l.zone === "horta");
	const search = (step, respectReserved, checkEdges) => {
		const candidates = [];
		for (let x = 13; x + w < 64; x += step) for (let y = 1; y + h < 42; y += step) {
			const score = prefer ? Math.hypot(x - prefer.x, y - prefer.y) + rand() * 6 : rand() * 100;
			candidates.push({
				x,
				y,
				score
			});
		}
		candidates.sort((a, b) => a.score - b.score);
		for (const c of candidates) {
			const rect = {
				x: c.x,
				y: c.y,
				w,
				h
			};
			if (locations.some((l) => rectsOverlap(rect, l, 1))) continue;
			if (overlapsAnyRoad(rect, locations, checkEdges ? edges : void 0)) continue;
			if (respectReserved && reserved.some((l) => rectsOverlap(rect, l))) continue;
			return {
				x: c.x,
				y: c.y,
				doorX: praca && praca.doorX < c.x ? c.x : c.x + w,
				doorY: c.y + Math.floor(h / 2),
				connectTo: praca?.id ?? locations[0]?.id ?? "praca"
			};
		}
		return null;
	};
	return search(2, true, true) ?? search(1, true, true) ?? search(1, false, true) ?? search(1, false, false);
}
/** Encontra um lote livre destinado a habitação para uma nova moradia.
*  Com plano (semente): só os lotes de habitação do plano, ocupados por
*  ordem própria da aldeia (rua a rua, ordem sorteada da semente) —
*  casas nunca nascem fora de um lote de habitação. Aldeia clássica:
*  os lotes reservados NEW_HOUSE_SLOTS. Null só quando TODOS os lotes
*  de habitação estão esgotados (é aí que entram os apartamentos). */
function findAvailableHouseSlot(locations, layoutSeed) {
	if (layoutSeed !== void 0) {
		const rand = mulberry32(layoutSeed ^ 0x43415341);
		const lots = villageLotPlan(layoutSeed).filter((l) => l.zone === "habitacao");
		for (let i = lots.length - 1; i > 0; i--) {
			const j = Math.floor(rand() * (i + 1));
			[lots[i], lots[j]] = [lots[j], lots[i]];
		}
		for (const lot of lots) if (!locations.some((l) => rectsOverlap(lot, l))) return {
			x: lot.x,
			y: lot.y,
			doorX: lot.doorX,
			doorY: lot.doorY,
			connectTo: "praca"
		};
		return null;
	}
	for (const slot of NEW_HOUSE_SLOTS) if (!locations.some((l) => slot.x < l.x + l.w && slot.x + 4 > l.x && slot.y < l.y + l.h && slot.y + 4 > l.y)) return slot;
	return null;
}
/** Regra dos apartamentos (Silvio, 2026-12-22/24): apartamentos só
*  quando TODOS os lotes destinados a habitação estiverem esgotados, e
*  só nos lotes das pontas norte/sul. Esta é a única fonte de verdade
*  — proposta, aprovação e construção consultam-na. */
function housingLotsExhausted(locations, layoutSeed) {
	return findAvailableHouseSlot(locations, layoutSeed) === null;
}
/** Infraestrutura de serviços mínimos (água/luz): só nasce numa aldeia de
*  colonos quando a Junta aprova — nunca entra no mapa clássico nem é
*  reposta pela migração em aldeias existentes. */
function createInfrastructureLocations(layoutSeed) {
	const infra = [{
		id: "deposito_agua",
		name: "Depósito e Rede de Água",
		type: "agua",
		x: 50,
		y: 8,
		w: 5,
		h: 4,
		doorX: 50,
		doorY: 10,
		capacity: 6,
		serviceId: "srv_agua",
		facadeColor: "#eaf2f8",
		accentColor: "#2471a3",
		isOutdoor: false,
		description: "Depósito, captação e rede de água potável da aldeia."
	}, {
		id: "posto_luz",
		name: "Posto de Eletricidade",
		type: "luz",
		x: 44,
		y: 27,
		w: 5,
		h: 4,
		doorX: 44,
		doorY: 29,
		capacity: 6,
		serviceId: "srv_luz",
		facadeColor: "#fdf6e3",
		accentColor: "#b7950b",
		isOutdoor: false,
		description: "Posto de transformação e rede elétrica que ilumina casas e ruas."
	}];
	if (layoutSeed !== void 0) {
		const plan = villageLotPlan(layoutSeed);
		for (const loc of infra) {
			const lot = plan.find((l) => l.id === loc.id);
			if (!lot) continue;
			loc.x = lot.x;
			loc.y = lot.y;
			loc.w = lot.w;
			loc.h = lot.h;
			loc.doorX = lot.doorX;
			loc.doorY = lot.doorY;
		}
	}
	return infra;
}
// src/engine/lodging.ts
var LODGING_BUSINESS_ID = "srv_pensao";
function ensureLodgingStats(state) {
	state.lodgingStats ??= {
		unmetVisitors: 0,
		unmetNights: 0,
		lastUnmetTick: -99999,
		totalLodgingRevenue: 0
	};
	for (const s of state.services) if (s.id === "srv_pensao" && s.lodgingRooms === void 0) s.lodgingRooms = 6;
	return state.lodgingStats;
}
function lodgingServices(state) {
	ensureLodgingStats(state);
	return state.services.filter((s) => !s.permanentlyClosed && (s.lodgingRooms ?? 0) > 0);
}
function lodgingCapacity(state) {
	return lodgingServices(state).reduce((a, s) => a + (s.lodgingRooms ?? 0), 0);
}
function lodgingOccupied(state, serviceId) {
	return state.visitors.filter((v) => v.lodgingStatus === "hospedado" && (!serviceId || v.lodgingServiceId === serviceId)).length;
}
function visitorsWithoutBed(state) {
	return state.visitors.filter((v) => v.lodgingStatus === "sem_cama");
}
function nightlyRate(service, state) {
	const highSeason = state.clock.month >= 6 && state.clock.month <= 8;
	return Math.round(service.serviceFee * (highSeason ? 1.25 : 1) * 100) / 100;
}
function complainNoBed(state, v) {
	if (v.complainedLodging) return;
	v.complainedLodging = true;
	const stats = ensureLodgingStats(state);
	stats.unmetVisitors += 1;
	stats.lastUnmetTick = state.clock.totalTicks;
	const title = `${v.name} ficou sem alojamento`;
	addDiaryEntry(state, {
		category: "visitante",
		title,
		text: `${v.name}, ${v.kind} vindo de ${v.origin}, não encontrou cama em ${state.villageName}: não há quartos livres (capacidade ${lodgingCapacity(state)}). Vai encurtar a estadia e deixou queixa pública — a aldeia recebe visitantes mas não tem onde os hospedar.`,
		locationId: "praca"
	});
	state.recentNews.unshift(title);
	state.recentNews = state.recentNews.slice(0, 8);
	state.wallPosts ??= [];
	state.wallPosts.unshift({
		id: `wall_lodging_${state.clock.totalTicks}_${v.id}`,
		tick: state.clock.totalTicks,
		residentId: v.id,
		residentName: v.name,
		text: `Adoro ${state.villageName}, mas onde é que um visitante dorme aqui? Não há um quarto livre… 😞`,
		mood: -30,
		likes: 3,
		comments: [{
			residentName: "Junta",
			text: "Tem razão — fica registado para deliberação."
		}]
	});
	state.wallPosts = state.wallPosts.slice(0, 60);
}
/** Atribui cama a um visitante recém-chegado (ou migrado de save antigo). */
function assignLodging(state, v, opts = {}) {
	ensureLodgingStats(state);
	v.lodgingPaid ??= 0;
	if (v.hostResidentId) {
		const host = state.residents.find((r) => r.id === v.hostResidentId && r.alive && !r.emigrated);
		if (host) {
			v.lodgingStatus = "anfitriao";
			v.lodgingServiceId = null;
			v.lodgingLocationId = host.homeId;
			v.comfort = 80;
			return v;
		}
	}
	const free = lodgingServices(state).filter((s) => lodgingOccupied(state, s.id) < (s.lodgingRooms ?? 0)).sort((a, b) => nightlyRate(a, state) - nightlyRate(b, state))[0];
	if (free && v.money >= nightlyRate(free, state)) {
		v.lodgingStatus = "hospedado";
		v.lodgingServiceId = free.id;
		v.lodgingLocationId = free.locationId;
		v.comfort = 85;
		return v;
	}
	v.lodgingStatus = "sem_cama";
	v.lodgingServiceId = null;
	v.lodgingLocationId = "praca";
	v.comfort = 35;
	const maxStay = state.clock.totalTicks + 48;
	if (v.departureTick > maxStay) v.departureTick = maxStay;
	if (!opts.silent) complainNoBed(state, v);
	else {
		const stats = ensureLodgingStats(state);
		stats.unmetVisitors += 1;
		stats.lastUnmetTick = state.clock.totalTicks;
		v.complainedLodging = true;
	}
	return v;
}
/** Garante alojamento a visitantes de saves antigos, sem spam de queixas. */
function ensureVisitorLodging(state) {
	ensureLodgingStats(state);
	for (const v of state.visitors) if (!v.lodgingStatus) assignLodging(state, v, { silent: true });
}
/** Cobrança noturna (22h): hospedados pagam; quem não pode pagar fica sem cama. */
function stepLodgingNight(state) {
	if (state.clock.hour !== 22) return;
	const stats = ensureLodgingStats(state);
	for (const v of state.visitors) if (v.lodgingStatus === "hospedado") {
		const svc = state.services.find((s) => s.id === v.lodgingServiceId);
		if (!svc || svc.permanentlyClosed) {
			v.lodgingStatus = "sem_cama";
			v.lodgingServiceId = null;
			v.lodgingLocationId = "praca";
			v.comfort = 35;
			complainNoBed(state, v);
			continue;
		}
		const rate = nightlyRate(svc, state);
		if (v.money < rate) {
			v.lodgingStatus = "sem_cama";
			v.lodgingServiceId = null;
			v.lodgingLocationId = "praca";
			v.comfort = 30;
			const maxStay = state.clock.totalTicks + 24;
			if (v.departureTick > maxStay) v.departureTick = maxStay;
			complainNoBed(state, v);
			continue;
		}
		v.money -= rate;
		v.spent += rate;
		v.lodgingPaid = (v.lodgingPaid ?? 0) + rate;
		svc.cash += rate;
		svc.dailyRevenue += rate;
		svc.totalCustomers += 1;
		if (!svc.todayCustomerIds.includes(v.id)) svc.todayCustomerIds.push(v.id);
		state.todayCashCirculation += rate;
		stats.totalLodgingRevenue += rate;
		v.comfort = Math.min(95, (v.comfort ?? 85) + 5);
	} else if (v.lodgingStatus === "sem_cama") {
		stats.unmetNights += 1;
		stats.lastUnmetTick = state.clock.totalTicks;
		v.comfort = Math.max(5, (v.comfort ?? 35) - 15);
	} else if (v.lodgingStatus === "anfitriao") v.comfort = Math.min(90, (v.comfort ?? 80) + 3);
}
/** Pressão de alojamento: procura recente sem cama ou lotação esgotada. */
function lodgingPressure(state) {
	const stats = ensureLodgingStats(state);
	const capacity = lodgingCapacity(state);
	const occupied = lodgingOccupied(state);
	const withoutBed = visitorsWithoutBed(state).length;
	const recentUnmet = state.clock.totalTicks - stats.lastUnmetTick <= 336;
	const needsBed = state.visitors.filter((v) => !v.hostResidentId).length;
	return {
		pressured: withoutBed > 0 || recentUnmet && capacity === 0 || capacity > 0 && occupied >= capacity && needsBed > capacity,
		capacity,
		occupied,
		withoutBed,
		recentUnmet
	};
}
/** Constrói a pensão (se não existir) ou amplia os quartos. Devolve descrição. */
function buildOrExpandLodging(state, founder) {
	ensureLodgingStats(state);
	const existing = lodgingServices(state)[0];
	if (existing) {
		existing.lodgingRooms = (existing.lodgingRooms ?? 0) + 4;
		addDiaryEntry(state, {
			category: "evolucao",
			title: `${existing.name} ampliou o alojamento`,
			text: `Com o apoio da Junta, ${existing.name} passa a ter ${existing.lodgingRooms} quartos para visitantes e turistas.`,
			locationId: existing.locationId,
			isMilestone: true
		});
		for (const v of visitorsWithoutBed(state)) {
			if (lodgingOccupied(state, existing.id) >= (existing.lodgingRooms ?? 0)) break;
			if (v.money >= nightlyRate(existing, state)) {
				v.lodgingStatus = "hospedado";
				v.lodgingServiceId = existing.id;
				v.lodgingLocationId = existing.locationId;
				v.comfort = 80;
			}
		}
		return `${existing.name} ampliada para ${existing.lodgingRooms} quartos.`;
	}
	const service = openNextBusiness(state, founder, LODGING_BUSINESS_ID);
	if (!service) return null;
	service.lodgingRooms = 6;
	for (const v of visitorsWithoutBed(state)) {
		if (lodgingOccupied(state, service.id) >= 6) break;
		if (v.money >= nightlyRate(service, state)) {
			v.lodgingStatus = "hospedado";
			v.lodgingServiceId = service.id;
			v.lodgingLocationId = service.locationId;
			v.comfort = 80;
		}
	}
	return `Abriu ${service.name} com 6 quartos para visitantes.`;
}
// src/agents/initialResidents.ts
function getLifeStage(age) {
	if (age < 3) return "bebe";
	if (age < 13) return "crianca";
	if (age < 20) return "jovem";
	if (age < 65) return "adulto";
	return "idoso";
}
var INITIAL_SEEDS = [
	{
		id: "res_1",
		firstName: "Zé Manel",
		lastName: "Ferreira",
		gender: "M",
		age: 58,
		birthMonth: 6,
		birthDay: 14,
		profession: "Pescador",
		homeId: "casa_1",
		workplaceServiceId: "srv_pesca",
		money: 1650,
		personality: {
			abertura: 52,
			conscienciosidade: 76,
			extroversao: 64,
			amabilidade: 78,
			neuroticismo: 34
		},
		temperament: "calmo",
		values: [
			"Honestidade",
			"Respeito pelo mar",
			"Tradição"
		],
		likes: [
			"Madrugadas no cais",
			"Sardinha assada",
			"Café quente"
		],
		fears: ["Temporais de inverno", "Escassez de peixe"],
		lifeGoal: "Manter a pesca viva na aldeia até à reforma",
		partnerId: "res_2",
		isMarried: true,
		appearance: {
			skinTone: "#d9a47e",
			hairColor: "#6b7280",
			shirtColor: "#1e4e8c",
			pantsColor: "#374151",
			hairStyle: "curto",
			hasHat: true
		}
	},
	{
		id: "res_2",
		firstName: "Rosa",
		lastName: "Ferreira",
		gender: "F",
		age: 55,
		birthMonth: 3,
		birthDay: 19,
		profession: "Padeira",
		homeId: "casa_1",
		workplaceServiceId: "srv_padaria",
		money: 1850,
		personality: {
			abertura: 48,
			conscienciosidade: 88,
			extroversao: 74,
			amabilidade: 86,
			neuroticismo: 38
		},
		temperament: "alegre",
		values: [
			"Família",
			"Generosidade",
			"Trabalho duro"
		],
		likes: [
			"Cheiro a pão quente",
			"Conversa no balcão",
			"Camélias"
		],
		fears: ["Falta de farinha", "Ver o marido em alto mar com tempestade"],
		lifeGoal: "Que nunca falte pão fresco na mesa da aldeia",
		partnerId: "res_1",
		isMarried: true,
		appearance: {
			skinTone: "#e7be9c",
			hairColor: "#5c3d2e",
			shirtColor: "#c96f3a",
			pantsColor: "#4a5568",
			hairStyle: "lenco"
		}
	},
	{
		id: "res_3",
		firstName: "Tiago",
		lastName: "Ferreira",
		gender: "M",
		age: 26,
		birthMonth: 9,
		birthDay: 4,
		profession: "Tipógrafo",
		homeId: "casa_7",
		workplaceServiceId: "srv_grafica",
		money: 1280,
		personality: {
			abertura: 78,
			conscienciosidade: 66,
			extroversao: 60,
			amabilidade: 70,
			neuroticismo: 44
		},
		temperament: "calmo",
		values: [
			"Criatividade",
			"Independência",
			"Amizade"
		],
		likes: [
			"Livros antigos",
			"Passeio marítimo",
			"Música acústica"
		],
		fears: ["Ficar sem futuro profissional"],
		lifeGoal: "Modernizar a oficina gráfica e construir família",
		parentIds: ["res_1", "res_2"],
		appearance: {
			skinTone: "#e2b48f",
			hairColor: "#2d1f18",
			shirtColor: "#3f536e",
			pantsColor: "#2b3440",
			hairStyle: "caracol"
		}
	},
	{
		id: "res_4",
		firstName: "António",
		lastName: "Sousa",
		gender: "M",
		age: 49,
		birthMonth: 11,
		birthDay: 8,
		profession: "Dono do Café",
		homeId: "casa_2",
		workplaceServiceId: "srv_cafe",
		money: 2100,
		personality: {
			abertura: 62,
			conscienciosidade: 70,
			extroversao: 90,
			amabilidade: 80,
			neuroticismo: 36
		},
		temperament: "sociavel",
		values: [
			"Convívio",
			"Hospitalidade",
			"Lealdade"
		],
		likes: [
			"Futebol ao domingo",
			"Histórias antigas",
			"Esplanada cheia"
		],
		fears: ["Solidão", "Invernos vazios"],
		lifeGoal: "Fazer do Café Atlântico o coração da aldeia",
		partnerId: "res_5",
		isMarried: true,
		appearance: {
			skinTone: "#d9a47e",
			hairColor: "#3b2f2f",
			shirtColor: "#2563a6",
			pantsColor: "#2f3640",
			hairStyle: "curto"
		}
	},
	{
		id: "res_5",
		firstName: "Helena",
		lastName: "Sousa",
		gender: "F",
		age: 46,
		birthMonth: 4,
		birthDay: 22,
		profession: "Empregada de Café",
		homeId: "casa_2",
		workplaceServiceId: "srv_cafe",
		money: 1520,
		personality: {
			abertura: 58,
			conscienciosidade: 74,
			extroversao: 82,
			amabilidade: 84,
			neuroticismo: 46
		},
		temperament: "sociavel",
		values: [
			"Harmonia",
			"Cuidar da família",
			"Simpatia"
		],
		likes: [
			"Pastéis de nata",
			"Festa de S. João",
			"Passeios ao entardecer"
		],
		fears: ["Intriga maldosa", "Doença na família"],
		lifeGoal: "Ver os filhos felizes e bem encaminhados",
		partnerId: "res_4",
		isMarried: true,
		appearance: {
			skinTone: "#ebc4a5",
			hairColor: "#6d3f22",
			shirtColor: "#d47451",
			pantsColor: "#3a4a5e",
			hairStyle: "comprido"
		}
	},
	{
		id: "res_6",
		firstName: "Inês",
		lastName: "Sousa",
		gender: "F",
		age: 9,
		birthMonth: 7,
		birthDay: 12,
		profession: "Estudante",
		homeId: "casa_2",
		workplaceServiceId: "srv_escola",
		money: 45,
		personality: {
			abertura: 82,
			conscienciosidade: 62,
			extroversao: 78,
			amabilidade: 80,
			neuroticismo: 35
		},
		temperament: "alegre",
		values: ["Curiosidade", "Amizade"],
		likes: [
			"Conchas na praia",
			"Desenhar",
			"Gelados"
		],
		fears: ["Trovoadas", "Testes de matemática"],
		lifeGoal: "Descobrir o mundo inteiro",
		parentIds: ["res_4", "res_5"],
		appearance: {
			skinTone: "#f0cbb0",
			hairColor: "#543525",
			shirtColor: "#e0a938",
			pantsColor: "#2c5282",
			hairStyle: "comprido"
		}
	},
	{
		id: "res_7",
		firstName: "Maria",
		lastName: "Nunes",
		gender: "F",
		age: 52,
		birthMonth: 1,
		birthDay: 27,
		profession: "Merceeira",
		homeId: "casa_3",
		workplaceServiceId: "srv_mercado",
		money: 1940,
		personality: {
			abertura: 44,
			conscienciosidade: 85,
			extroversao: 68,
			amabilidade: 62,
			neuroticismo: 58
		},
		temperament: "reservado",
		values: [
			"Rigor",
			"Poupança",
			"Justiça"
		],
		likes: [
			"Contas certas",
			"Fruta da época",
			"Jardim"
		],
		fears: ["Desperdício", "Falta de abastecimento"],
		lifeGoal: "Ter sempre o mercado abastecido com qualidade",
		appearance: {
			skinTone: "#e5b895",
			hairColor: "#443228",
			shirtColor: "#2f6f55",
			pantsColor: "#374151",
			hairStyle: "caracol"
		}
	},
	{
		id: "res_8",
		firstName: "Dr.ª Sofia",
		lastName: "Mendes",
		gender: "F",
		age: 34,
		birthMonth: 8,
		birthDay: 18,
		profession: "Médica",
		homeId: "casa_4",
		workplaceServiceId: "srv_saude",
		money: 2450,
		personality: {
			abertura: 76,
			conscienciosidade: 90,
			extroversao: 58,
			amabilidade: 88,
			neuroticismo: 42
		},
		temperament: "calmo",
		values: [
			"Compaixão",
			"Ciência",
			"Dever"
		],
		likes: [
			"Caminhar na areia",
			"Leitura",
			"Chá de cidreira"
		],
		fears: ["Surtos de gripe no inverno", "Não chegar a tempo"],
		lifeGoal: "Melhorar a saúde pública da aldeia",
		appearance: {
			skinTone: "#ecc5a8",
			hairColor: "#281d17",
			shirtColor: "#e8f1f2",
			pantsColor: "#2b7a78",
			hairStyle: "comprido"
		}
	},
	{
		id: "res_9",
		firstName: "Prof. Carlos",
		lastName: "Almeida",
		gender: "M",
		age: 42,
		birthMonth: 2,
		birthDay: 11,
		profession: "Professor",
		homeId: "casa_4",
		workplaceServiceId: "srv_escola",
		money: 1750,
		personality: {
			abertura: 80,
			conscienciosidade: 79,
			extroversao: 54,
			amabilidade: 76,
			neuroticismo: 48
		},
		temperament: "calmo",
		values: [
			"Educação",
			"Cultura",
			"Empatia"
		],
		likes: [
			"História local",
			"Café expresso",
			"Aprender coisas novas"
		],
		fears: ["Falta de livros", "Ver a aldeia esvaziar-se"],
		lifeGoal: "Inspirar as crianças da aldeia a sonhar alto",
		appearance: {
			skinTone: "#dfa983",
			hairColor: "#3f3026",
			shirtColor: "#b54c3b",
			pantsColor: "#3e4c59",
			hairStyle: "curto"
		}
	},
	{
		id: "res_10",
		firstName: "Rui",
		lastName: "Oliveira",
		gender: "M",
		age: 37,
		birthMonth: 10,
		birthDay: 5,
		profession: "Dono da Gráfica",
		homeId: "casa_6",
		workplaceServiceId: "srv_grafica",
		money: 2680,
		personality: {
			abertura: 68,
			conscienciosidade: 82,
			extroversao: 62,
			amabilidade: 66,
			neuroticismo: 50
		},
		temperament: "calmo",
		values: [
			"Ambição",
			"Qualidade",
			"Progresso"
		],
		likes: [
			"Máquinas bem afinadas",
			"Negócios locais",
			"Mar bravo"
		],
		fears: ["Crise económica", "Avarias nas prensas"],
		lifeGoal: "Tornar a oficina gráfica referência no distrito do Porto",
		partnerId: "res_11",
		isMarried: true,
		appearance: {
			skinTone: "#d8a27a",
			hairColor: "#231c19",
			shirtColor: "#486581",
			pantsColor: "#243b53",
			hairStyle: "curto"
		}
	},
	{
		id: "res_11",
		firstName: "Beatriz",
		lastName: "Oliveira",
		gender: "F",
		age: 33,
		birthMonth: 5,
		birthDay: 14,
		profession: "Comercial na Cidade",
		homeId: "casa_6",
		workplaceServiceId: "srv_autocarro",
		money: 1620,
		personality: {
			abertura: 74,
			conscienciosidade: 72,
			extroversao: 76,
			amabilidade: 72,
			neuroticismo: 45
		},
		temperament: "sociavel",
		values: [
			"Equilíbrio",
			"Família",
			"Otimismo"
		],
		likes: [
			"Autocarro das oito",
			"Jantares de família",
			"Sol de verão"
		],
		fears: ["Greves de transportes", "Atrasos"],
		lifeGoal: "Conciliar trabalho na cidade com a paz da aldeia",
		partnerId: "res_10",
		isMarried: true,
		appearance: {
			skinTone: "#ebc09e",
			hairColor: "#7a4b2a",
			shirtColor: "#c26e75",
			pantsColor: "#374151",
			hairStyle: "comprido"
		}
	},
	{
		id: "res_12",
		firstName: "Padre Joaquim",
		lastName: "Costa",
		gender: "M",
		age: 66,
		birthMonth: 12,
		birthDay: 2,
		isClergy: true,
		profession: "Pároco",
		homeId: "casa_5",
		workplaceServiceId: "srv_igreja",
		money: 1420,
		personality: {
			abertura: 56,
			conscienciosidade: 84,
			extroversao: 60,
			amabilidade: 92,
			neuroticismo: 28
		},
		temperament: "calmo",
		values: [
			"Fé",
			"Solidariedade",
			"Perdão"
		],
		likes: [
			"Silêncio da igreja",
			"Visitar idosos",
			"Missa cantada"
		],
		fears: ["Desunião na aldeia"],
		lifeGoal: "Apoiar cada família nos momentos bons e difíceis",
		appearance: {
			skinTone: "#e0b391",
			hairColor: "#b5bbc2",
			shirtColor: "#222831",
			pantsColor: "#1a1e24",
			hairStyle: "careca"
		}
	},
	{
		id: "res_13",
		firstName: "Dona Lurdes",
		lastName: "Ribeiro",
		gender: "F",
		age: 74,
		birthMonth: 11,
		birthDay: 21,
		profession: "Reformada",
		homeId: "casa_5",
		workplaceServiceId: null,
		money: 1180,
		personality: {
			abertura: 40,
			conscienciosidade: 76,
			extroversao: 70,
			amabilidade: 72,
			neuroticismo: 62
		},
		temperament: "melancolico",
		values: [
			"Memória",
			"Fé",
			"Boa vizinhança"
		],
		likes: [
			"Missa matinal",
			"Novidades na praça",
			"Pão de ló"
		],
		fears: ["Frio de inverno", "Ser esquecida"],
		lifeGoal: "Guardar as histórias antigas da aldeia",
		appearance: {
			skinTone: "#e7c3a8",
			hairColor: "#d1d5db",
			shirtColor: "#5c6b73",
			pantsColor: "#3d405b",
			hairStyle: "lenco"
		}
	},
	{
		id: "res_14",
		firstName: "Duarte",
		lastName: "Martins",
		gender: "M",
		age: 29,
		birthMonth: 3,
		birthDay: 8,
		profession: "Motorista",
		homeId: "casa_3",
		workplaceServiceId: "srv_autocarro",
		money: 1340,
		personality: {
			abertura: 65,
			conscienciosidade: 60,
			extroversao: 74,
			amabilidade: 68,
			neuroticismo: 54
		},
		temperament: "impulsivo",
		values: [
			"Liberdade",
			"Companheirismo",
			"Verdade"
		],
		likes: [
			"Estrada vazia",
			"Café com cheirinho",
			"Surf na costa"
		],
		fears: ["Ficar preso numa rotina"],
		lifeGoal: "Poupar para abrir uma casa de férias junto à praia",
		appearance: {
			skinTone: "#d9a47e",
			hairColor: "#4a321f",
			shirtColor: "#2d6a4f",
			pantsColor: "#2b3440",
			hairStyle: "curto"
		}
	},
	{
		id: "res_15",
		firstName: "Mariana",
		lastName: "Pereira",
		gender: "F",
		age: 24,
		birthMonth: 6,
		birthDay: 29,
		profession: "Ajudante de Padaria",
		homeId: "casa_7",
		workplaceServiceId: "srv_padaria",
		money: 980,
		personality: {
			abertura: 75,
			conscienciosidade: 64,
			extroversao: 70,
			amabilidade: 82,
			neuroticismo: 42
		},
		temperament: "alegre",
		values: ["Criatividade", "Bondade"],
		likes: [
			"Fotografia do mar",
			"Doces conventuais",
			"Conversar ao sol"
		],
		fears: ["Ficar parada no tempo"],
		lifeGoal: "Aprender a fazer o melhor pão da região",
		appearance: {
			skinTone: "#edd0b7",
			hairColor: "#8d5524",
			shirtColor: "#d98a2b",
			pantsColor: "#374151",
			hairStyle: "comprido"
		}
	},
	{
		id: "res_16",
		firstName: "Lucas",
		lastName: "Oliveira",
		gender: "M",
		age: 7,
		birthMonth: 9,
		birthDay: 16,
		profession: "Estudante",
		homeId: "casa_6",
		workplaceServiceId: "srv_escola",
		money: 25,
		personality: {
			abertura: 70,
			conscienciosidade: 52,
			extroversao: 80,
			amabilidade: 74,
			neuroticismo: 40
		},
		temperament: "alegre",
		values: ["Brincadeira", "Coragem"],
		likes: [
			"Futebol",
			"Onda na praia",
			"Histórias de pescadores"
		],
		fears: ["Escuro"],
		lifeGoal: "Ser capitão de barco ou futebolista",
		parentIds: ["res_10", "res_11"],
		appearance: {
			skinTone: "#e3b896",
			hairColor: "#382519",
			shirtColor: "#3b82f6",
			pantsColor: "#1f2937",
			hairStyle: "curto"
		}
	}
];
function makeBaseRelationship(targetId, friendship, romance = 0, familyRole) {
	return {
		targetId,
		friendship,
		romance,
		rivalry: 0,
		familyRole,
		pendingPromise: null,
		lastInteractionTick: 0
	};
}
/** Constrói a população inicial de residentes (entre 12 e 16 por omissão) e liga às casas */
function createInitialResidents(locations, startYear, targetCount) {
	const count = Math.max(12, Math.min(INITIAL_SEEDS.length, targetCount));
	const chosen = INITIAL_SEEDS.slice(0, count);
	const locMap = new Map(locations.map((l) => [l.id, l]));
	for (const loc of locations) if (loc.type === "casa") loc.residentIds = [];
	const residents = chosen.map((s) => {
		const home = locMap.get(s.homeId) ?? locations.find((l) => l.type === "casa");
		if (!home.residentIds) home.residentIds = [];
		home.residentIds.push(s.id);
		return {
			id: s.id,
			name: `${s.firstName} ${s.lastName}`,
			firstName: s.firstName,
			lastName: s.lastName,
			gender: s.gender,
			age: s.age,
			birthMonth: s.birthMonth,
			birthDay: s.birthDay,
			birthYear: startYear - s.age,
			alive: true,
			emigrated: false,
			isClergy: Boolean(s.isClergy),
			lifeStage: getLifeStage(s.age),
			profession: s.profession,
			homeId: home.id,
			workplaceServiceId: s.workplaceServiceId,
			money: s.money,
			mood: 28,
			personality: { ...s.personality },
			temperament: s.temperament,
			values: [...s.values],
			likes: [...s.likes],
			fears: [...s.fears],
			lifeGoal: s.lifeGoal,
			needs: {
				fome: 72,
				sono: 78,
				energia: 76,
				saude: s.age >= 70 ? 74 : 92,
				dinheiro: Math.min(100, Math.round(s.money / 24)),
				socializacao: 62,
				diversao: 58,
				proposito: 68
			},
			isSick: false,
			sicknessSeverity: 0,
			sicknessTicksLeft: 0,
			griefTicksLeft: 0,
			pregnancy: null,
			parentIds: [...s.parentIds ?? []],
			partnerId: s.partnerId && chosen.some((c) => c.id === s.partnerId) ? s.partnerId : null,
			isMarried: Boolean(s.isMarried && s.partnerId && chosen.some((c) => c.id === s.partnerId)),
			childIds: [],
			locationId: home.id,
			targetLocationId: home.id,
			x: home.doorX,
			y: home.doorY,
			currentPath: [],
			currentAction: "Em casa a preparar o dia",
			statusIcon: "none",
			relationships: {},
			memories: [],
			knownRumorIds: [],
			workStreak: 4,
			appearance: { ...s.appearance },
			educationLevel: s.age >= 18 ? 75 : s.age * 6
		};
	});
	const resMap = new Map(residents.map((r) => [r.id, r]));
	for (const r of residents) {
		if (r.partnerId && resMap.has(r.partnerId)) r.relationships[r.partnerId] = makeBaseRelationship(r.partnerId, 82, 86, "conjuge");
		for (const pid of r.parentIds) {
			const parent = resMap.get(pid);
			if (!parent) continue;
			if (!parent.childIds.includes(r.id)) parent.childIds.push(r.id);
			r.relationships[pid] = makeBaseRelationship(pid, 78, 0, parent.gender === "F" ? "mae" : "pai");
			parent.relationships[r.id] = makeBaseRelationship(r.id, 85, 0, r.gender === "F" ? "filha" : "filho");
		}
	}
	for (let i = 0; i < residents.length; i++) for (let j = i + 1; j < residents.length; j++) {
		const a = residents[i];
		const b = residents[j];
		if (!a.relationships[b.id]) {
			const sameWork = a.workplaceServiceId && a.workplaceServiceId === b.workplaceServiceId;
			const sameHome = a.homeId === b.homeId;
			const baseFriend = sameWork ? 44 : sameHome ? 55 : 22;
			a.relationships[b.id] = makeBaseRelationship(b.id, baseFriend);
			b.relationships[a.id] = makeBaseRelationship(a.id, baseFriend);
		}
	}
	return residents;
}
INITIAL_SEEDS.slice(0, 8).map((s) => ({
	firstName: s.firstName,
	lastName: s.lastName,
	profession: s.profession,
	temperament: s.temperament,
	age: s.age,
	gender: s.gender,
	personality: { ...s.personality }
}));
[
	INITIAL_SEEDS[0],
	INITIAL_SEEDS[1],
	INITIAL_SEEDS[3],
	INITIAL_SEEDS[4]
].map((s) => ({
	firstName: s.firstName,
	lastName: s.lastName,
	profession: "Colono",
	temperament: s.temperament,
	age: s.id === "res_1" ? 31 : s.id === "res_2" ? 29 : s.id === "res_4" ? 34 : 32,
	gender: s.gender,
	personality: { ...s.personality }
}));
// src/agents/relationships.ts
/** Obtém ou inicializa a relação entre dois residentes */
function ensureRelationship(a, b) {
	if (!a.relationships[b.id]) a.relationships[b.id] = {
		targetId: b.id,
		friendship: 12,
		romance: 0,
		rivalry: 0,
		pendingPromise: null,
		promiseTick: null,
		promiseLocationId: null,
		lastInteractionTick: 0
	};
	return a.relationships[b.id];
}
/** Verifica se dois residentes são parentes próximos (impede romance entre familiares) */
function areCloseFamily(a, b) {
	if (a.parentIds.includes(b.id) || b.parentIds.includes(a.id)) return true;
	if (a.childIds.includes(b.id) || b.childIds.includes(a.id)) return true;
	const role = a.relationships[b.id]?.familyRole;
	if (role && [
		"pai",
		"mae",
		"filho",
		"filha",
		"irmao",
		"irma",
		"avo"
	].includes(role)) return true;
	return a.parentIds.length > 0 && a.parentIds.some((pid) => b.parentIds.includes(pid));
}
/** Aplica ajuste simétrico de amizade, romance e rivalidade */
function adjustRelationship(a, b, tick, deltas) {
	const ra = ensureRelationship(a, b);
	const rb = ensureRelationship(b, a);
	if (deltas.friendship) {
		const multA = deltas.friendship > 0 && ra.friendship >= 80 && !ra.familyRole ? .35 : 1;
		const multB = deltas.friendship > 0 && rb.friendship >= 80 && !rb.familyRole ? .35 : 1;
		ra.friendship = clamp(Math.round(ra.friendship + deltas.friendship * multA), -100, 100);
		rb.friendship = clamp(Math.round(rb.friendship + deltas.friendship * multB), -100, 100);
	}
	if (deltas.romance && !areCloseFamily(a, b)) {
		ra.romance = clamp(Math.round(ra.romance + deltas.romance), 0, 100);
		rb.romance = clamp(Math.round(rb.romance + deltas.romance), 0, 100);
	}
	if (deltas.rivalry) {
		ra.rivalry = clamp(Math.round(ra.rivalry + deltas.rivalry), 0, 100);
		rb.rivalry = clamp(Math.round(rb.rivalry + deltas.rivalry), 0, 100);
	}
	if (deltas.promise !== void 0) {
		ra.pendingPromise = deltas.promise;
		rb.pendingPromise = deltas.promise;
		ra.promiseTick = deltas.promise ? tick : null;
		rb.promiseTick = deltas.promise ? tick : null;
		ra.promiseLocationId = deltas.promiseLocationId ?? null;
		rb.promiseLocationId = deltas.promiseLocationId ?? null;
	}
	ra.lastInteractionTick = tick;
	rb.lastInteractionTick = tick;
}
/** Decaimento diário natural de amizades/rivalidades sem interação (evita saturação a 100 com todos) */
function decayRelationships(state) {
	const tick = state.clock.totalTicks;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		for (const rel of Object.values(r.relationships)) {
			const idleTicks = tick - rel.lastInteractionTick;
			if (idleTicks < 72) continue;
			if (!rel.familyRole && rel.friendship > 32) rel.friendship = Math.max(32, rel.friendship - 1);
			if (!rel.familyRole && rel.rivalry > 0 && idleTicks > 120) rel.rivalry = Math.max(0, rel.rivalry - 1);
			if (!rel.familyRole && rel.romance > 0 && idleTicks > 120) rel.romance = Math.max(0, rel.romance - 1);
		}
	}
}
/** Gera ciúmes e consequências reais quando alguém demonstra carinho por outra pessoa */
function handleJealousyIfApplicable(state, a, b, locId) {
	let triggered = false;
	for (const person of [a, b]) {
		const other = person.id === a.id ? b : a;
		for (const rel of Object.values(person.relationships)) {
			if (rel.targetId === other.id) continue;
			if (rel.romance < 42) continue;
			const rival = state.residents.find((r) => r.id === rel.targetId && r.alive && !r.emigrated);
			if (!rival) continue;
			adjustRelationship(rival, person, state.clock.totalTicks, {
				rivalry: 14,
				friendship: -10,
				romance: -12
			});
			adjustRelationship(rival, other, state.clock.totalTicks, {
				rivalry: 18,
				friendship: -12
			});
			shiftMood(rival, -14);
			addMemory(state, rival, {
				type: "conflito",
				summary: `Senti ciúmes ao saber do carinho entre ${person.firstName} e ${other.firstName}.`,
				importance: 7,
				valence: -7,
				relatedResidentId: person.id,
				locationId: locId
			});
			addDiaryEntry(state, {
				category: "relacao",
				title: `Ciúmes entre ${rival.firstName}, ${person.firstName} e ${other.firstName}`,
				text: `${rival.firstName} não gostou da proximidade crescente entre ${person.firstName} e ${other.firstName}, o que criou tensão na aldeia.`,
				residentIds: [
					rival.id,
					person.id,
					other.id
				],
				locationId: locId
			});
			triggered = true;
			break;
		}
	}
	return triggered;
}
/** Celebra um casamento na Igreja Matriz e junta a família na mesma casa */
function celebrateMarriage(state, a, b) {
	a.partnerId = b.id;
	b.partnerId = a.id;
	a.isMarried = true;
	b.isMarried = true;
	const ra = ensureRelationship(a, b);
	const rb = ensureRelationship(b, a);
	ra.familyRole = "conjuge";
	rb.familyRole = "conjuge";
	ra.romance = Math.max(ra.romance, 88);
	rb.romance = Math.max(rb.romance, 88);
	ra.friendship = Math.max(ra.friendship, 82);
	rb.friendship = Math.max(rb.friendship, 82);
	ra.rivalry = 0;
	rb.rivalry = 0;
	const homeA = state.locations.find((l) => l.id === a.homeId);
	const homeB = state.locations.find((l) => l.id === b.homeId);
	if (homeA && (homeA.residentIds?.length ?? 0) < homeA.capacity && a.homeId !== b.homeId) {
		if (homeB?.residentIds) homeB.residentIds = homeB.residentIds.filter((id) => id !== b.id);
		if (!homeA.residentIds) homeA.residentIds = [];
		homeA.residentIds.push(b.id);
		b.homeId = homeA.id;
	}
	shiftMood(a, 28);
	shiftMood(b, 28);
	driftPersonality(a, {
		amabilidade: 2,
		neuroticismo: -2.5,
		extroversao: 1.5
	}, state.config.traitDriftRate);
	driftPersonality(b, {
		amabilidade: 2,
		neuroticismo: -2.5,
		extroversao: 1.5
	}, state.config.traitDriftRate);
	const church = state.services.find((sv) => sv.id === "srv_igreja" && !sv.permanentlyClosed && state.locations.some((l) => l.id === sv.locationId));
	const place = church ? church.name : "praça da aldeia";
	const placeId = church ? church.locationId : "praca";
	addMemory(state, a, {
		type: "romance",
		summary: `Casei-me com ${b.firstName} na ${place}.`,
		importance: 10,
		valence: 10,
		relatedResidentId: b.id,
		locationId: placeId
	});
	addMemory(state, b, {
		type: "romance",
		summary: `Casei-me com ${a.firstName} na ${place}.`,
		importance: 10,
		valence: 10,
		relatedResidentId: a.id,
		locationId: placeId
	});
	addDiaryEntry(state, {
		category: "casamento",
		title: `Casamento de ${a.firstName} e ${b.firstName}`,
		text: church ? `Os sinos da ${church.name} tocaram em festa para celebrar o casamento de ${a.name} e ${b.name}.` : `Na praça da aldeia, entre os colonos, celebrou-se o casamento de ${a.name} e ${b.name} — a aldeia ainda não tem igreja.`,
		residentIds: [a.id, b.id],
		locationId: placeId,
		isMilestone: true
	});
}
/** Verifica compatibilidade amorosa entre dois residentes adultos solteiros (respeita clero e família) */
function canStartRomance(a, b) {
	if (!a.alive || !b.alive || a.emigrated || b.emigrated) return false;
	if (a.isClergy || b.isClergy) return false;
	if (a.age < 19 || b.age < 19) return false;
	if (a.isMarried || b.isMarried) return false;
	if (areCloseFamily(a, b)) return false;
	if (Math.abs(a.age - b.age) > 22) return false;
	return true;
}
// src/format.ts
/** Formatação pt-PT: decimais com vírgula, milhares agrupados.
*  Dinheiro nunca se mostra como float cru (1234.56€): passa sempre
*  por eur() — arredonda a cêntimos, -0 vira 0, inteiro sem decimais. */
function eur(n) {
	const cents = Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
	const value = cents === 0 ? 0 : cents;
	return `${value.toLocaleString("pt-PT", {
		minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
		maximumFractionDigits: 2
	})}€`;
}
/** Ordinal feminino em pt-PT: 1ª, 2ª, … */
function ordinalGeneration(generation) {
	return `${Math.max(1, Math.floor(generation))}ª`;
}
function infoFor(yearsSinceFounding, dayInYear) {
	const years = Math.max(1, Math.floor(yearsSinceFounding));
	const day = Math.min(365, Math.max(1, Math.floor(dayInYear)));
	const generation = Math.floor((years - 1) / 25) + 1;
	const yearInGeneration = (years - 1) % 25 + 1;
	const label = `${ordinalGeneration(generation)} Gen, dia ${day} ano ${yearInGeneration}`;
	return {
		generation,
		yearInGeneration,
		yearsSinceFounding: years,
		dayInYear: day,
		daysSinceFounding: (years - 1) * 365 + day,
		label,
		longLabel: `${label} (ano ${years} desde a fundação)`
	};
}
/**
* Tempo da aldeia a partir dos ticks vividos (1 tick = 1 hora simulada).
* Tick 0 é a fundação: «1ª Gen, dia 1 ano 1».
*/
function generationForTicks(totalTicks) {
	const days = Math.floor(Math.max(0, totalTicks) / 24);
	return infoFor(Math.floor(days / 365) + 1, days % 365 + 1);
}
/**
* Ano simulado da fundação. Aldeias novas guardam-no no perfil; saves
* antigos (sem esse campo) estimam-no a partir dos ticks já vividos
* (1 tick = 1 hora simulada), sem tocar em progresso nem residentes.
*/
function foundedYearOf(world) {
	const stored = world.villageProfile?.foundedYear;
	if (typeof stored === "number" && Number.isFinite(stored)) return Math.floor(stored);
	const yearsLived = Math.floor(Math.max(0, world.clock.totalTicks) / 8760);
	return world.clock.year - yearsLived;
}
/** Grava o ano de fundação no perfil se ainda não existir (migração). */
function ensureFoundedYear(world) {
	const year = foundedYearOf(world);
	if (world.villageProfile && world.villageProfile.foundedYear !== year) world.villageProfile.foundedYear = year;
	return year;
}
/**
* Tempo da aldeia numa data do calendário simulado, derivado da
* distância ao relógio atual (resumos/Gazeta antigos, sem tick guardado).
*/
function generationLabelForDate(world, year, month, day) {
	const diffDays = Math.round((Date.UTC(world.clock.year, world.clock.month - 1, world.clock.day) - Date.UTC(year, month - 1, day)) / 864e5);
	return generationForTicks(Math.max(0, world.clock.totalTicks - diffDays * 24)).label;
}
// src/engine/arrivals.ts
var ORIGINS$1 = [
	"Vale Verde",
	"Porto Claro",
	"Serra Branca",
	"Ribeira Alta",
	"Monte Azul",
	"Vila do Rio",
	"Pedra Clara",
	"Campos do Sul",
	"Baía Serena",
	"Pinhal Novo"
];
var COLONIST_REASONS = [
	"souberam que a aldeia nova precisava de mãos e quiseram ajudar a fundá-la",
	"procuravam uma vida mais calma, com casa e terra para recomeçar",
	"vieram pelo trabalho e pela promessa de uma aldeia a nascer",
	"quiseram criar os filhos longe da cidade e perto da comunidade"
];
function hash$1(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return Math.abs(h);
}
var normalize$1 = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Origem estável para uma chave (casal/família partilha a mesma). */
function originFor(state, key) {
	const pool = ORIGINS$1.filter((o) => normalize$1(o) !== normalize$1(state.villageName));
	return pool[hash$1(`${state.villageName}|${key}`) % pool.length];
}
function reasonFor(state, key) {
	return COLONIST_REASONS[hash$1(`razao|${state.villageName}|${key}`) % COLONIST_REASONS.length];
}
/**
* Como chegaram, só com meios que já existem na aldeia nesse momento.
* Sem estrada/autocarro, estação ou cais, chegam a pé ou de carroça pelo caminho de terra.
*/
function transportFor(state, key) {
	const options = state.services.some((s) => s.id === "srv_autocarro" && !s.permanentlyClosed) || state.locations.some((l) => l.id === "paragem_autocarro") ? ["de autocarro, com as malas da mudança", "de carrinha carregada de móveis e ferramentas, pela estrada da aldeia"] : ["a pé pelos trilhos, com as malas e ferramentas da mudança", "de carroça pelo caminho de terra, carregada de móveis e ferramentas"];
	if (state.locations.some((l) => l.id === "estacao_comboio")) options.push("de comboio, apeando-se na estação da aldeia com as malas");
	if (state.locations.some((l) => l.id === "cais" && l.type === "cais")) options.push("de barco de passageiros, desembarcando no cais com as malas");
	return options[hash$1(`transporte|${state.villageName}|${key}`) % options.length];
}
/** Data do calendário simulado correspondente a um tick. */
function calendarForTick(state, tick) {
	const diffHours = state.clock.totalTicks - tick;
	const d = /* @__PURE__ */ new Date(Date.UTC(state.clock.year, state.clock.month - 1, state.clock.day, state.clock.hour) - diffHours * 36e5);
	return {
		year: d.getUTCFullYear(),
		month: d.getUTCMonth() + 1,
		day: d.getUTCDate(),
		hour: d.getUTCHours()
	};
}
function makeArrival(state, input) {
	const tick = input.tick ?? state.clock.totalTicks;
	return {
		tick,
		...calendarForTick(state, tick),
		...input
	};
}
var FOUNDER_IDS = /* @__PURE__ */ new Set([
	"res_1",
	"res_2",
	"res_4",
	"res_5"
]);
function founderArrival(state, r) {
	const partner = r.partnerId ? state.residents.find((x) => x.id === r.partnerId) : void 0;
	const key = `fundadores|${r.homeId}`;
	const home = state.locations.find((l) => l.id === r.homeId);
	return makeArrival(state, {
		kind: "fundador",
		tick: 0,
		origin: originFor(state, key),
		transport: "de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra",
		reason: `vieram fundar ${state.villageName} do zero — praça, duas casas e nenhum serviço ainda`,
		companionNames: partner ? [partner.name] : [],
		homeName: home?.name
	});
}
/**
* Completa o registo de chegada de quem ainda não o tem (saves
* antigos), a partir do diário. Idempotente: quem já tem registo
* fica como está, e o diário só ganha a frase de origem uma vez.
*/
function ensureResidentArrivals(state) {
	let filled = 0;
	const founding = Boolean(state.villageProfile?.founding);
	const hasActiveSchool = state.services.some((s) => s.type === "escola" && !s.permanentlyClosed);
	const diaryAsc = [...state.diary ?? []].sort((a, b) => a.tick - b.tick);
	const byId = new Map(state.residents.map((r) => [r.id, r]));
	for (const r of state.residents) {
		if (r.arrival && r.arrival.kind === "colono" && !FOUNDER_IDS.has(r.id) && r.parentIds.length > 0 && r.birthYear >= r.arrival.year) {
			const birthParents = r.parentIds.map((id) => byId.get(id)).filter((p) => Boolean(p));
			r.arrival = makeArrival(state, {
				kind: "nascimento",
				tick: Math.max(0, state.clock.totalTicks - r.age * 365 * 24),
				origin: state.villageName,
				transport: "nasceu na aldeia",
				reason: "filho/a da terra, nascido/a cá",
				companionNames: birthParents.map((p) => p.name)
			});
			filled++;
		}
		if (!hasActiveSchool && r.alive && r.age < 13 && !r.workplaceServiceId && r.profession === "Estudante") r.profession = "Criança";
		if (r.arrival) continue;
		if (founding && FOUNDER_IDS.has(r.id)) {
			r.arrival = founderArrival(state, r);
			filled++;
			continue;
		}
		const entry = diaryAsc.find((d) => d.residentIds.includes(r.id) && (d.title.startsWith("Novos colonos") || d.title.startsWith("Nascimento de") || d.title.endsWith("ficou para sempre") || d.title.startsWith("Novo habitante:") || d.title.includes(" chegou a ")));
		if (entry) {
			const companions = entry.residentIds.filter((id) => id !== r.id).map((id) => byId.get(id)?.name).filter((n) => Boolean(n));
			const home = state.locations.find((l) => l.id === r.homeId);
			if (entry.title.startsWith("Novos colonos")) {
				const origin = originFor(state, entry.id);
				const transport = "de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra";
				r.arrival = makeArrival(state, {
					kind: "colono",
					tick: entry.tick,
					origin,
					transport,
					reason: reasonFor(state, entry.id),
					companionNames: companions,
					homeName: home?.name
				});
				if (!entry.text.includes("Vieram de ")) entry.text += ` Vieram de ${origin}, ${transport} — ${reasonFor(state, entry.id)}.`;
			} else if (entry.title.startsWith("Nascimento de")) r.arrival = makeArrival(state, {
				kind: "nascimento",
				tick: entry.tick,
				origin: state.villageName,
				transport: "nasceu na aldeia",
				reason: "filho/a da terra, nascido/a cá",
				companionNames: companions,
				homeName: home?.name
			});
			else if (entry.title.endsWith("ficou para sempre")) {
				const origin = /viera de ([^,]+)/.exec(entry.text)?.[1] ?? originFor(state, entry.id);
				r.arrival = makeArrival(state, {
					kind: "visitante",
					tick: entry.tick,
					origin,
					transport: "chegou como visitante e decidiu ficar",
					reason: "apaixonou-se pela aldeia e tornou-se residente",
					companionNames: companions,
					homeName: home?.name
				});
			} else if (entry.title.startsWith("Novo habitante:")) {
				const origin = /vindo de ([^ ]+(?: [^ ]+)*?) (?:de|no|na) /.exec(entry.text)?.[1] ?? /de ([^.]+)\./.exec(entry.text)?.[1] ?? originFor(state, entry.id);
				r.arrival = makeArrival(state, {
					kind: "migracao",
					tick: entry.tick,
					origin,
					transport: "veio de outra aldeia da rede",
					reason: "em busca de vida nova",
					companionNames: companions,
					homeName: home?.name
				});
			} else {
				const origin = originFor(state, entry.id);
				r.arrival = makeArrival(state, {
					kind: "mudanca",
					tick: entry.tick,
					origin,
					transport: transportFor(state, entry.id),
					reason: "mudou-se para a aldeia",
					companionNames: companions,
					homeName: home?.name
				});
				if (!entry.text.includes("Veio de ")) entry.text += ` Veio de ${origin}, ${r.arrival.transport}.`;
			}
			filled++;
			continue;
		}
		const parents = r.parentIds.map((id) => byId.get(id)).filter((p) => Boolean(p));
		const parentArrival = parents.find((p) => p.arrival?.kind === "colono")?.arrival;
		if (parentArrival && r.age < 18 && r.birthYear < parentArrival.year) {
			r.arrival = {
				...parentArrival,
				companionNames: parents.map((p) => p.name),
				reason: "veio com os pais, ainda criança"
			};
			filled++;
			continue;
		}
		if (parents.length && r.age < 18) {
			r.arrival = makeArrival(state, {
				kind: "nascimento",
				tick: Math.max(0, state.clock.totalTicks - r.age * 365 * 24),
				origin: state.villageName,
				transport: "nasceu na aldeia",
				reason: "filho/a da terra, nascido/a cá",
				companionNames: parents.map((p) => p.name)
			});
			filled++;
			continue;
		}
		r.arrival = makeArrival(state, {
			kind: "habitante_inicial",
			tick: 0,
			origin: state.villageName,
			transport: "já cá vivia quando a crónica começou",
			reason: "habitante da aldeia desde o início do registo"
		});
		filled++;
	}
	if (founding) {
		const start = diaryAsc.find((d) => d.title.startsWith("Início da crónica"));
		if (start && !start.text.includes("Chegaram de ")) {
			const couples = [...new Map(state.residents.filter((r) => FOUNDER_IDS.has(r.id) && r.arrival).map((r) => [r.homeId, r])).values()];
			if (couples.length) start.text += " Chegaram " + couples.map((r) => {
				const partner = r.partnerId ? byId.get(r.partnerId) : void 0;
				return `${r.firstName}${partner ? ` e ${partner.firstName}` : ""} de ${r.arrival.origin}`;
			}).join(" e ") + ", de carrinha própria pelo caminho de terra, com móveis e ferramentas.";
		}
	}
	return filled;
}
// src/engine/lifecycle.ts
var FEMALE_NAMES = [
	"Matilde",
	"Leonor",
	"Carolina",
	"Clara",
	"Margarida",
	"Alice",
	"Joana",
	"Marta",
	"Diana",
	"Catarina",
	"Laura",
	"Rita"
];
var MALE_NAMES = [
	"Francisco",
	"Afonso",
	"Tomás",
	"Miguel",
	"Guilherme",
	"Martim",
	"Pedro",
	"Rafael",
	"Gonçalo",
	"Diogo",
	"João",
	"Henrique"
];
var HAIR_COLORS = [
	"#2d1f18",
	"#4a321f",
	"#6d3f22",
	"#8d5524",
	"#3b2f2f",
	"#543525"
];
var SKIN_TONES = [
	"#f0cbb0",
	"#e7be9c",
	"#dfb08a",
	"#d9a47e"
];
var SHIRT_COLORS = [
	"#2563a6",
	"#c96f3a",
	"#2f6f55",
	"#b54c3b",
	"#e0a938",
	"#486581",
	"#c26e75"
];
/** Helper de concordância de género em português */
function g$1(r, masc, fem) {
	return r.gender === "F" ? fem : masc;
}
/** Maior número N entre ids res_N existentes (0 se nenhum). */
function maxResidentNumber(residents) {
	return residents.reduce((max, r) => {
		const m = /^res_(\d+)$/.exec(r.id);
		return m ? Math.max(max, Number(m[1])) : max;
	}, 0);
}
/**
* Próximo id de residente, sempre único: o contador nunca fica atrás
* do maior id existente. (Fundação: ids 1,2,4,5 com contador=len=4
* fazia o primeiro colono novo nascer res_5 duplicado.)
*/
function nextResidentId(state) {
	state.counters.resident = Math.max(state.counters.resident ?? 0, maxResidentNumber(state.residents)) + 1;
	return `res_${state.counters.resident}`;
}
/** Executa a lógica horária e diária de saúde, envelhecimento, natalidade e mortalidade */
function stepLifecycle(state, newDay, newMonth) {
	const { clock, weather } = state;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		if (r.isSick) {
			r.sicknessTicksLeft -= 1;
			if (r.sicknessTicksLeft <= 0) {
				r.isSick = false;
				r.sicknessSeverity = 0;
				shiftMood(r, 10);
				addMemory(state, r, {
					type: "doenca",
					summary: "Recuperei da doença e voltei à rotina normal.",
					importance: 5,
					valence: 5,
					locationId: r.homeId
				});
			} else if (r.age >= 68 && r.sicknessSeverity >= 3 && chance(state, .004)) {
				handleDeath(state, r, "complicações de saúde");
				continue;
			}
		} else {
			const ageRisk = r.age >= 68 ? 2.8 : r.age >= 55 ? 1.5 : r.lifeStage === "bebe" ? 1.3 : .85;
			if (chance(state, state.config.illnessProbability * weather.illnessRiskMultiplier * ageRisk)) {
				r.isSick = true;
				r.sicknessSeverity = nextInt(state, 1, r.age >= 66 ? 3 : 2);
				r.sicknessTicksLeft = nextInt(state, 18, 46);
				shiftMood(r, -12);
				addMemory(state, r, {
					type: "doenca",
					summary: "Fiquei doente e tive de abrandar o ritmo.",
					importance: 5,
					valence: -5,
					locationId: r.homeId
				});
				if (r.sicknessSeverity >= 2 || r.age >= 65 || r.lifeStage === "bebe") addDiaryEntry(state, {
					category: "saude",
					title: `${r.firstName} adoeceu`,
					text: `${r.name} não se sentiu bem e precisa de descanso ou visita ao Centro de Saúde.`,
					residentIds: [r.id],
					locationId: r.homeId
				});
			}
		}
	}
	if (newDay) {
		repairServiceOwners(state);
		for (const r of [...state.residents]) {
			if (!r.alive || r.emigrated) continue;
			if (r.birthMonth === clock.month && r.birthDay === clock.day) {
				handleBirthday(state, r);
				if (!r.alive) continue;
			}
			if (r.age >= 72) {
				if (chance(state, (r.age >= 87 ? .5 : r.age >= 80 ? .28 : .14) / 365)) handleDeath(state, r, "causas naturais");
			}
		}
		if (chance(state, .012)) {
			const youngAdult = state.residents.find((r) => r.alive && !r.emigrated && !r.isClergy && r.age >= 20 && r.age <= 35 && (!r.workplaceServiceId || r.money < 180) && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed));
			if (youngAdult) {
				const targetSrv = state.services.find((s) => !s.permanentlyClosed && s.id !== youngAdult.workplaceServiceId && s.type !== "igreja" && s.type !== "escola" && s.employeeIds.length < 3);
				if (targetSrv) {
					if (youngAdult.workplaceServiceId) {
						const old = state.services.find((s) => s.id === youngAdult.workplaceServiceId);
						if (old) old.employeeIds = old.employeeIds.filter((id) => id !== youngAdult.id);
					}
					if (!targetSrv.employeeIds.includes(youngAdult.id)) targetSrv.employeeIds.push(youngAdult.id);
					youngAdult.workplaceServiceId = targetSrv.id;
					youngAdult.profession = `${g$1(youngAdult, "Colaborador", "Colaboradora")} (${targetSrv.name})`;
					addDiaryEntry(state, {
						category: "evolucao",
						title: `${youngAdult.firstName} mudou de emprego`,
						text: `${youngAdult.name} aceitou um novo desafio em ${targetSrv.name}.`,
						residentIds: [youngAdult.id],
						locationId: targetSrv.locationId
					});
				}
			}
		}
	}
	if (newMonth) handlePregnanciesAndBirths(state);
}
/** Processa aniversário, mudanças de fase de vida, escolha de emprego e reforma */
function handleBirthday(state, r) {
	const prevStage = r.lifeStage;
	r.age += 1;
	r.lifeStage = getLifeStage(r.age);
	applyAgingPersonalityDrift(r, state.config.traitDriftRate);
	shiftMood(r, 12);
	if (r.age === 6 && !r.workplaceServiceId) {
		const school = hasSchool(state);
		r.workplaceServiceId = school ? "srv_escola" : null;
		r.profession = school ? "Estudante" : "Criança";
		r.education = {
			stage: "basico",
			progress: 0,
			completedAreas: r.education?.completedAreas ?? []
		};
		addDiaryEntry(state, {
			category: "evolucao",
			title: school ? `${r.firstName} entrou na Escola Básica` : `${r.firstName} começou o ensino básico em casa`,
			text: school ? `${r.name} começou a frequentar as aulas na escola da aldeia.` : `${r.name} fez 6 anos e começou o ensino básico em casa — a aldeia ainda não tem escola.`,
			residentIds: [r.id],
			locationId: school ? "escola" : r.homeId,
			isMilestone: true
		});
	}
	if (r.age === 13 && !isStudent(r)) enrolInCourse(state, r);
	if (r.age === 19 && isStudent(r) && r.education) r.education.progress = 100;
	if (prevStage !== "adulto" && r.lifeStage === "adulto" && !r.workplaceServiceId && !isStudent(r)) assignAdultCareer(state, r);
	if (r.age === 66 && r.workplaceServiceId && !r.isClergy) {
		const srv = state.services.find((s) => s.id === r.workplaceServiceId);
		if (srv) {
			srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id);
			if (srv.ownerId === r.id) {
				const heir = findSuccessor(state, srv, r.id) ?? findHeir(state, r);
				if (heir) {
					for (const other of state.services) other.employeeIds = other.employeeIds.filter((id) => id !== heir.id);
					srv.ownerId = heir.id;
					heir.workplaceServiceId = srv.id;
					heir.profession = `Responsável (${srv.name})`;
					addDiaryEntry(state, {
						category: "evolucao",
						title: `${r.firstName} reformou-se e passou ${srv.name} a ${heir.firstName}`,
						text: `Após uma vida de dedicação, ${r.name} passou o testemunho a ${heir.name}.`,
						residentIds: [r.id, heir.id],
						locationId: srv.locationId,
						isMilestone: true
					});
				} else srv.ownerId = null;
			}
		}
		r.workplaceServiceId = null;
		r.profession = g$1(r, "Reformado", "Reformada");
		addMemory(state, r, {
			type: "trabalho",
			summary: `Chegou o dia da minha reforma em ${state.villageName}.`,
			importance: 9,
			valence: 5,
			locationId: r.homeId
		});
	}
	if (r.age % 10 === 0 || r.age === 18) addDiaryEntry(state, {
		category: "evento",
		title: `Aniversário de ${r.firstName} (${r.age} anos)`,
		text: `A família e os amigos cantaram os parabéns a ${r.name}.`,
		residentIds: [r.id],
		locationId: r.homeId
	});
}
/** Atribui profissão a um jovem que chegou à idade adulta */
function assignAdultCareer(state, r) {
	if (r.age < 18) {
		enrolInCourse(state, r);
		return;
	}
	if ((r.education?.completedAreas.length ?? 0) > 0) {
		const placement = assignGraduateCareer(state, r);
		addDiaryEntry(state, {
			category: "evolucao",
			title: `${r.firstName} iniciou carreira profissional`,
			text: `${r.name} ${placement}.`,
			residentIds: [r.id],
			isMilestone: true
		});
		return;
	}
	for (const sv of state.services) sv.employeeIds = sv.employeeIds.filter((id) => id !== r.id);
	const needsOwner = state.services.find((s) => !s.permanentlyClosed && !s.ownerId && s.type !== "igreja" && s.type !== "escola");
	if (needsOwner) {
		needsOwner.ownerId = r.id;
		r.workplaceServiceId = needsOwner.id;
		r.profession = `${g$1(r, "Gestor", "Gestora")} (${needsOwner.name})`;
	} else {
		const hiring = state.services.filter((s) => !s.permanentlyClosed && s.type !== "igreja" && s.type !== "escola" && s.employeeIds.length < 3);
		const chosen = hiring.length > 0 ? pickOne(state, hiring) : state.services.find((s) => !s.permanentlyClosed && s.type !== "igreja" && s.type !== "escola");
		if (!chosen) {
			r.workplaceServiceId = null;
			r.profession = "A procurar trabalho";
			addDiaryEntry(state, {
				category: "evolucao",
				title: `${r.firstName} procura trabalho`,
				text: `${r.name} chegou à idade adulta, mas a aldeia ainda não tem serviços onde trabalhar — ajuda nas tarefas dos colonos enquanto espera que nasçam.`,
				residentIds: [r.id],
				locationId: r.homeId,
				isMilestone: true
			});
			return;
		}
		chosen.employeeIds.push(r.id);
		r.workplaceServiceId = chosen.id;
		r.profession = `${g$1(r, "Colaborador", "Colaboradora")} (${chosen.name})`;
	}
	driftPersonality(r, {
		conscienciosidade: 3,
		extroversao: 1
	}, state.config.traitDriftRate);
	addDiaryEntry(state, {
		category: "evolucao",
		title: `${r.firstName} iniciou carreira profissional`,
		text: `${r.name} começou a trabalhar como ${r.profession}.`,
		residentIds: [r.id],
		isMilestone: true
	});
}
/** Evolui gravidezes e gera conceções com probabilidade visível em 6–12 meses */
function handlePregnanciesAndBirths(state) {
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	for (const mother of [...living]) {
		if (!mother.pregnancy) continue;
		mother.pregnancy.monthsRemaining -= 1;
		if (mother.pregnancy.monthsRemaining <= 0) {
			const father = state.residents.find((r) => r.id === mother.pregnancy.partnerId);
			mother.pregnancy = null;
			spawnBaby(state, mother, father);
		}
	}
	if (living.length >= 42) return;
	const baseMonthlyChance = .085;
	for (const r of living) {
		if (r.gender !== "F" || !r.isMarried || !r.partnerId || r.pregnancy || r.isClergy) continue;
		if (r.age < 20 || r.age > 42) continue;
		if (r.childIds.length >= 3) continue;
		const partner = living.find((p) => p.id === r.partnerId && !p.isClergy);
		if (!partner) continue;
		if (chance(state, baseMonthlyChance)) {
			r.pregnancy = {
				partnerId: partner.id,
				monthsRemaining: 9,
				conceivedTick: state.clock.totalTicks
			};
			addDiaryEntry(state, {
				category: "gravidez",
				title: `${r.firstName} e ${partner.firstName} esperam um bebé`,
				text: `Boas notícias em ${state.villageName}: ${r.name} está grávida! O bebé ainda está a caminho e deve nascer daqui a cerca de 9 meses (tempo da aldeia); até lá aparece na árvore genealógica como «bebé a caminho».`,
				residentIds: [r.id, partner.id],
				locationId: r.homeId,
				isMilestone: true
			});
		}
	}
}
/** Cria um novo residente bebé ligado à árvore genealógica */
function spawnBaby(state, mother, father) {
	const babyId = nextResidentId(state);
	const gender = chance(state, .5) ? "F" : "M";
	const firstName = gender === "F" ? pickOne(state, FEMALE_NAMES) : pickOne(state, MALE_NAMES);
	const lastName = father?.lastName ?? mother.lastName;
	const home = state.locations.find((l) => l.id === mother.homeId);
	const childLabel = gender === "F" ? "a minha filha" : "o meu filho";
	const baby = {
		id: babyId,
		name: `${firstName} ${lastName}`,
		firstName,
		lastName,
		gender,
		age: 0,
		birthMonth: state.clock.month,
		birthDay: state.clock.day,
		birthYear: state.clock.year,
		alive: true,
		emigrated: false,
		isClergy: false,
		lifeStage: "bebe",
		profession: "Bebé",
		homeId: mother.homeId,
		workplaceServiceId: null,
		money: 0,
		mood: 40,
		personality: (() => {
			const inheritTrait = (key, min, max) => {
				const rand = nextInt(state, min, max);
				const parentAvg = father ? (mother.personality[key] + father.personality[key]) / 2 : mother.personality[key];
				return Math.max(15, Math.min(95, Math.round(parentAvg * .4 + rand * .6)));
			};
			return {
				abertura: inheritTrait("abertura", 35, 85),
				conscienciosidade: inheritTrait("conscienciosidade", 35, 80),
				extroversao: inheritTrait("extroversao", 35, 85),
				amabilidade: inheritTrait("amabilidade", 45, 90),
				neuroticismo: inheritTrait("neuroticismo", 25, 65)
			};
		})(),
		temperament: "alegre",
		values: ["Família", "Afecto"],
		likes: ["Colo dos pais", "Som das ondas"],
		fears: ["Barulhos altos"],
		lifeGoal: `Crescer feliz em ${state.villageName}`,
		needs: {
			fome: 85,
			sono: 85,
			energia: 85,
			saude: 96,
			dinheiro: 50,
			socializacao: 80,
			diversao: 75,
			proposito: 60
		},
		isSick: false,
		sicknessSeverity: 0,
		sicknessTicksLeft: 0,
		griefTicksLeft: 0,
		pregnancy: null,
		parentIds: father ? [mother.id, father.id] : [mother.id],
		partnerId: null,
		isMarried: false,
		childIds: [],
		locationId: mother.homeId,
		targetLocationId: mother.homeId,
		x: home?.doorX ?? mother.x,
		y: home?.doorY ?? mother.y,
		currentPath: [],
		currentAction: "A dormir no berço",
		statusIcon: "sleeping",
		relationships: {},
		memories: [],
		knownRumorIds: [],
		workStreak: 0,
		appearance: {
			skinTone: pickOne(state, SKIN_TONES),
			hairColor: pickOne(state, HAIR_COLORS),
			shirtColor: pickOne(state, SHIRT_COLORS),
			pantsColor: "#374151",
			hairStyle: gender === "F" ? "comprido" : "curto"
		},
		educationLevel: 0,
		arrival: makeArrival(state, {
			kind: "nascimento",
			origin: state.villageName,
			transport: "nasceu na aldeia",
			reason: "filho/a da terra, nascido/a cá",
			companionNames: [mother.name, ...father ? [father.name] : []],
			homeName: home?.name
		})
	};
	state.residents.push(baby);
	if (home) {
		if (!home.residentIds) home.residentIds = [];
		if (!home.residentIds.includes(baby.id)) home.residentIds.push(baby.id);
	}
	if (!mother.childIds.includes(baby.id)) mother.childIds.push(baby.id);
	adjustRelationship(mother, baby, state.clock.totalTicks, { friendship: 92 });
	mother.relationships[baby.id].familyRole = gender === "F" ? "filha" : "filho";
	baby.relationships[mother.id].familyRole = "mae";
	shiftMood(mother, 30);
	addMemory(state, mother, {
		type: "familia",
		summary: `Nasceu ${childLabel} ${baby.firstName}!`,
		importance: 10,
		valence: 10,
		relatedResidentId: baby.id,
		locationId: mother.homeId
	});
	if (father) {
		if (!father.childIds.includes(baby.id)) father.childIds.push(baby.id);
		adjustRelationship(father, baby, state.clock.totalTicks, { friendship: 92 });
		father.relationships[baby.id].familyRole = gender === "F" ? "filha" : "filho";
		baby.relationships[father.id].familyRole = "pai";
		shiftMood(father, 30);
		addMemory(state, father, {
			type: "familia",
			summary: `Nasceu ${childLabel} ${baby.firstName}!`,
			importance: 10,
			valence: 10,
			relatedResidentId: baby.id,
			locationId: mother.homeId
		});
	}
	addDiaryEntry(state, {
		category: "nascimento",
		title: `Nascimento de ${baby.firstName} ${baby.lastName}`,
		text: `${state.villageName} deu as boas-vindas a ${baby.name}, ${gender === "F" ? "filha" : "filho"} de ${mother.name}${father ? ` e ${father.name}` : ""}.`,
		residentIds: [
			baby.id,
			mother.id,
			...father ? [father.id] : []
		],
		locationId: mother.homeId,
		isMilestone: true
	});
	return baby;
}
/** Adiciona um novo residente personalizado criado pelo utilizador */
function addCustomResident(state, input) {
	const newId = nextResidentId(state);
	const firstName = input.firstName.trim() || "Novo";
	const lastName = input.lastName.trim() || "Vizinho";
	const age = Math.max(0, Math.min(95, Math.round(input.age)));
	const home = state.locations.find((l) => l.id === input.homeId) ?? state.locations.find((l) => l.type === "casa");
	const resident = {
		id: newId,
		name: `${firstName} ${lastName}`,
		firstName,
		lastName,
		gender: input.gender,
		age,
		birthMonth: state.clock.month,
		birthDay: state.clock.day,
		birthYear: state.clock.year - age,
		alive: true,
		emigrated: false,
		isClergy: false,
		lifeStage: getLifeStage(age),
		profession: input.profession.trim() || (age < 18 ? "Estudante" : "Artesão"),
		homeId: home.id,
		workplaceServiceId: input.workplaceServiceId,
		money: age < 18 ? 40 : 950,
		mood: 30,
		personality: { ...{
			calmo: {
				abertura: 58,
				conscienciosidade: 76,
				extroversao: 52,
				amabilidade: 78,
				neuroticismo: 30
			},
			impulsivo: {
				abertura: 68,
				conscienciosidade: 42,
				extroversao: 74,
				amabilidade: 56,
				neuroticismo: 72
			},
			melancolico: {
				abertura: 62,
				conscienciosidade: 68,
				extroversao: 32,
				amabilidade: 68,
				neuroticismo: 74
			},
			alegre: {
				abertura: 70,
				conscienciosidade: 64,
				extroversao: 76,
				amabilidade: 82,
				neuroticismo: 34
			},
			reservado: {
				abertura: 54,
				conscienciosidade: 78,
				extroversao: 28,
				amabilidade: 64,
				neuroticismo: 48
			},
			sociavel: {
				abertura: 66,
				conscienciosidade: 62,
				extroversao: 88,
				amabilidade: 80,
				neuroticismo: 40
			}
		}[input.temperament] },
		temperament: input.temperament,
		values: ["Boa vizinhança", "Esperança"],
		likes: ["Passear na praia", "Café quente"],
		fears: ["Ficar isolado"],
		lifeGoal: input.lifeGoal.trim() || `Fazer parte da história de ${state.villageName}`,
		needs: {
			fome: 80,
			sono: 80,
			energia: 80,
			saude: 92,
			dinheiro: age < 18 ? 40 : 58,
			socializacao: 55,
			diversao: 65,
			proposito: 68
		},
		isSick: false,
		sicknessSeverity: 0,
		sicknessTicksLeft: 0,
		griefTicksLeft: 0,
		pregnancy: null,
		parentIds: [],
		partnerId: null,
		isMarried: false,
		childIds: [],
		locationId: home.id,
		targetLocationId: home.id,
		x: home.doorX,
		y: home.doorY,
		currentPath: [],
		currentAction: `Acabou de chegar a ${state.villageName}`,
		statusIcon: "none",
		relationships: {},
		memories: [],
		knownRumorIds: [],
		workStreak: 0,
		appearance: {
			skinTone: pickOne(state, SKIN_TONES),
			hairColor: pickOne(state, HAIR_COLORS),
			shirtColor: pickOne(state, SHIRT_COLORS),
			pantsColor: "#374151",
			hairStyle: input.gender === "F" ? "comprido" : "curto"
		},
		educationLevel: age >= 18 ? 72 : age * 6,
		arrival: makeArrival(state, {
			kind: input.arrival?.kind ?? "mudanca",
			origin: input.arrival?.origin ?? originFor(state, newId),
			transport: input.arrival?.transport ?? transportFor(state, newId),
			reason: input.arrival?.reason ?? "mudou-se para a aldeia em busca de vida nova",
			companionNames: input.arrival?.companionNames,
			homeName: home.name
		})
	};
	state.residents.push(resident);
	if (!home.residentIds) home.residentIds = [];
	home.residentIds.push(resident.id);
	if (input.workplaceServiceId) {
		const srv = state.services.find((s) => s.id === input.workplaceServiceId);
		if (srv && !srv.employeeIds.includes(resident.id) && srv.ownerId !== resident.id) srv.employeeIds.push(resident.id);
	}
	addMemory(state, resident, {
		type: "social",
		summary: `Cheguei a ${state.villageName} vindo/a de ${resident.arrival.origin}, ${resident.arrival.transport}. Instalei-me em ${home.name}.`,
		importance: 9,
		valence: 7,
		locationId: home.id
	});
	if (!input.suppressArrivalDiary) addDiaryEntry(state, {
		category: "evolucao",
		title: `${resident.firstName} chegou a ${state.villageName}`,
		text: `${resident.name} (${resident.age} anos, ${resident.profession}) veio de ${resident.arrival.origin}, ${resident.arrival.transport} — ${resident.arrival.reason}. Mudou-se para ${home.name}; agora são ${state.residents.filter((r) => r.alive && !r.emigrated).length} habitantes.`,
		residentIds: [resident.id],
		locationId: home.id,
		isMilestone: true
	});
	return resident;
}
function findHeir(state, r) {
	const living = state.residents.filter((x) => x.alive && !x.emigrated && x.id !== r.id);
	if (r.partnerId) {
		const partner = living.find((x) => x.id === r.partnerId);
		if (partner) return partner;
	}
	const adultChildren = living.filter((x) => r.childIds.includes(x.id) && x.age >= 18);
	if (adultChildren.length > 0) return adultChildren[0];
	const anyChild = living.filter((x) => r.childIds.includes(x.id));
	if (anyChild.length > 0) return anyChild[0];
	return living.find((x) => x.homeId === r.homeId) ?? living[0] ?? null;
}
/**
* Sucessão de um serviço cujo dono saiu (morte/emigração/reforma):
* formado da área/funcionário da casa primeiro, herdeiro adulto depois.
* Quem assume sai de funcionário (aqui e noutro serviço) e passa a
* trabalhar neste — dono que trabalha noutro sítio é incoerência.
* Devolve nota para o diário, ou '' se ficou sem dono (vaga aberta).
*/
function assignServiceSuccessor(state, srv, former) {
	const heir = former ? findHeir(state, former) : null;
	const heirOk = heir && heir.age >= 18 && heir.id !== former?.id && !state.services.some((x) => x.ownerId === heir.id && x.id !== srv.id) ? heir : null;
	const successor = findSuccessor(state, srv, former?.id) ?? heirOk;
	if (!successor) {
		srv.ownerId = null;
		return "";
	}
	for (const other of state.services) other.employeeIds = other.employeeIds.filter((id) => id !== successor.id);
	srv.ownerId = successor.id;
	successor.workplaceServiceId = srv.id;
	successor.profession = `Responsável (${srv.name})`;
	return ` ${successor.name} assumiu a gestão de ${srv.name}.`;
}
/**
* Limpa os papéis de quem sai da aldeia (morte ou emigração): sai da
* casa, de funcionário e de dono (com sucessão), da campanha eleitoral
* e do local de trabalho. Sem isto, emigrante continuava dono/
* funcionário/morador fantasma e bloqueava vagas e casas.
* Devolve notas de sucessão para o diário.
*/
function detachResidentFromVillage(state, r) {
	const notes = [];
	for (const loc of state.locations) if (loc.residentIds?.includes(r.id)) loc.residentIds = loc.residentIds.filter((id) => id !== r.id);
	for (const srv of state.services) {
		srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id);
		if (srv.ownerId === r.id) {
			const note = assignServiceSuccessor(state, srv, r);
			if (note) notes.push(note.trim());
		}
	}
	r.workplaceServiceId = null;
	if (state.campaign?.candidateIds.includes(r.id)) state.campaign.candidateIds = state.campaign.candidateIds.filter((id) => id !== r.id);
	return notes;
}
/** Emigração completa: marca e limpa dono/funcionário/casa/campanha. */
function emigrateResident(state, r, destination) {
	r.emigrated = true;
	const notes = detachResidentFromVillage(state, r);
	r.currentAction = `A caminho de ${destination}`;
	return notes;
}
/**
* Reparação diária de coerência (saves antigos incluídos):
* - funcionário morto/emigrado/inexistente sai da equipa;
* - dono morto/emigrado/inexistente tem sucessão (ou vaga aberta);
* - dono válido trabalha no seu serviço;
* - residentIds das casas = quem lá vive (vivo, não emigrado).
*/
function repairServiceOwners(state) {
	const byId = new Map(state.residents.map((r) => [r.id, r]));
	const present = (id) => {
		const r = byId.get(id);
		return Boolean(r && r.alive && !r.emigrated);
	};
	for (const r of state.residents) {
		const owned = state.services.filter((sv) => sv.ownerId === r.id && !sv.permanentlyClosed);
		if (owned.length > 1) {
			const keep = owned.find((sv) => sv.id === r.workplaceServiceId) ?? owned[0];
			for (const sv of owned) if (sv.id !== keep.id) sv.ownerId = null;
			r.workplaceServiceId = keep.id;
		}
		const listed = state.services.filter((sv) => sv.employeeIds.includes(r.id));
		if (listed.length > 1) {
			const keep = listed.find((sv) => sv.id === r.workplaceServiceId) ?? listed[0];
			for (const sv of listed) if (sv.id !== keep.id) sv.employeeIds = sv.employeeIds.filter((id) => id !== r.id);
		}
		if (r.workplaceServiceId && !state.services.some((sv) => sv.id === r.workplaceServiceId && !sv.permanentlyClosed) && r.workplaceServiceId !== "srv_escola") r.workplaceServiceId = null;
	}
	const ownerIds = new Set(state.services.map((sv) => sv.ownerId).filter(Boolean));
	for (const srv of state.services) srv.employeeIds = srv.employeeIds.filter((id) => !ownerIds.has(id));
	for (const srv of state.services) {
		srv.employeeIds = [...new Set(srv.employeeIds.filter((id) => present(id) && id !== srv.ownerId))];
		if (srv.permanentlyClosed) continue;
		if (srv.ownerId && !present(srv.ownerId)) {
			const former = byId.get(srv.ownerId) ?? null;
			const note = assignServiceSuccessor(state, srv, former);
			if (note) addDiaryEntry(state, {
				category: "evolucao",
				title: `Nova gestão em ${srv.name}`,
				text: `${former?.name ?? "O anterior responsável"} já não está na aldeia.${note}`,
				residentIds: srv.ownerId ? [srv.ownerId] : [],
				locationId: srv.locationId
			});
		} else if (srv.ownerId) {
			const owner = byId.get(srv.ownerId);
			if (owner.workplaceServiceId !== srv.id) {
				for (const other of state.services) if (other.id !== srv.id) other.employeeIds = other.employeeIds.filter((id) => id !== owner.id);
				owner.workplaceServiceId = srv.id;
			}
		}
		for (const id of srv.employeeIds) {
			const emp = byId.get(id);
			if (emp && emp.workplaceServiceId !== srv.id && !state.services.some((x) => x.ownerId === id)) emp.workplaceServiceId = srv.id;
		}
	}
	for (const loc of state.locations) {
		if (loc.type !== "casa") continue;
		loc.residentIds = state.residents.filter((r) => r.alive && !r.emigrated && r.homeId === loc.id).map((r) => r.id);
	}
}
/** Trata morte, funeral na igreja/cemitério, luto com deriva de personalidade e herança de casa/negócio */
function handleDeath(state, r, cause) {
	if (!r.alive) return;
	r.alive = false;
	r.deathYear = state.clock.year;
	r.deathCause = cause;
	r.currentAction = g$1(r, "Falecido", "Falecida");
	r.statusIcon = "none";
	r.locationId = "cemiterio";
	if (ensureCemeteryLocation(state.locations, state.villageProfile?.layoutSeed)) state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
	const heir = findHeir(state, r);
	let inheritanceText = "";
	if (heir && r.money > 0) {
		inheritanceText = ` ${heir.name} herdou ${eur(r.money)}.`;
		heir.money = Math.round((heir.money + r.money) * 100) / 100;
		r.money = 0;
	}
	for (const note of detachResidentFromVillage(state, r)) inheritanceText += ` ${note}`;
	const church = state.services.find((sv) => sv.id === "srv_igreja" && !sv.permanentlyClosed && state.locations.some((l) => l.id === sv.locationId));
	if (r.partnerId) {
		const partner = state.residents.find((x) => x.id === r.partnerId);
		if (partner) {
			partner.isMarried = false;
			partner.partnerId = null;
		}
	}
	for (const other of state.residents) {
		if (!other.alive || other.emigrated) continue;
		const rel = other.relationships[r.id];
		const isFamily = Boolean(rel?.familyRole);
		const isFriend = Boolean(rel && rel.friendship >= 45);
		if (isFamily || isFriend) {
			other.griefTicksLeft = isFamily ? 96 : 36;
			shiftMood(other, isFamily ? -36 : -18);
			driftPersonality(other, isFamily ? {
				extroversao: -3.5,
				neuroticismo: 4
			} : { neuroticismo: 1.5 }, state.config.traitDriftRate);
			addMemory(state, other, {
				type: "luto",
				summary: `Faleceu ${r.name} (${cause}). Fui ao funeral${church ? ` na ${church.name}` : " no cemitério da aldeia"}.`,
				importance: isFamily ? 10 : 7,
				valence: isFamily ? -10 : -6,
				relatedResidentId: r.id,
				locationId: "cemiterio"
			});
		}
	}
	addDiaryEntry(state, {
		category: "morte",
		title: `Falecimento de ${r.name}`,
		text: `Com pesar, a aldeia despediu-se de ${r.name} (${r.age} anos), vítima de ${cause}. ${church ? `O funeral realizou-se na ${church.name} e no cemitério da aldeia.` : "A despedida fez-se no cemitério da aldeia — ainda não há igreja."}${inheritanceText}`,
		residentIds: [r.id, ...heir ? [heir.id] : []],
		locationId: "cemiterio",
		isMilestone: true
	});
}
// src/engine/visitors.ts
var FEMALE = [
	"Ana",
	"Beatriz",
	"Clara",
	"Diana",
	"Filipa",
	"Helena",
	"Joana",
	"Leonor",
	"Mariana",
	"Sofia"
];
var MALE = [
	"André",
	"Bruno",
	"Diogo",
	"Filipe",
	"Gonçalo",
	"Hugo",
	"João",
	"Miguel",
	"Pedro",
	"Rui"
];
var SURNAMES$1 = [
	"Almeida",
	"Costa",
	"Ferreira",
	"Lopes",
	"Marques",
	"Oliveira",
	"Pereira",
	"Ribeiro",
	"Santos",
	"Silva",
	"Teixeira",
	"Vieira"
];
var ORIGINS = [
	"Vale Verde",
	"Porto Claro",
	"Serra Branca",
	"Ribeira Alta",
	"Monte Azul",
	"Vila do Rio",
	"Pedra Clara",
	"Campos do Sul",
	"Baía Serena",
	"Pinhal Novo"
];
var KIND_LABEL = {
	parente: "parente",
	turista: "turista",
	circo: "artista de circo",
	feirante: "feirante",
	musico: "músico de rua",
	emigrante: "emigrante de férias",
	tecnico: "técnico",
	noivo: "noivo(a) de fora"
};
function freqFactor(state) {
	return state.config.visitorFrequency === "raro" ? .45 : state.config.visitorFrequency === "frequente" ? 1.8 : 1;
}
function seasonFactor(state) {
	const m = state.clock.month;
	let f = m >= 6 && m <= 8 ? 1.9 : m === 12 || m === 5 ? 1.35 : m >= 11 || m <= 2 ? .55 : 1;
	if (state.clock.activeHoliday) f *= 1.6;
	if (state.weather.condition === "temporal") f *= .35;
	return f;
}
/**
* Transporte que existe mesmo nesta aldeia: comboio só com estação,
* barco só com cais de passageiros. Sem nenhum dos dois (aldeia de
* colonos), quem vem chega de carrinha pela estrada até à praça —
* nunca «de comboio» para uma estação que ainda não nasceu.
* (Auditoria da madrugada, 24 dez: visitantes chegavam/partiam de
* comboio e barco em aldeias sem estação nem cais, e passavam o dia
* em praia/café/mercado inexistentes.)
*/
function resolveVisitorTransport(state, requested) {
	if (requested === "comboio" && state.locations.some((l) => l.id === "estacao_comboio")) return "comboio";
	if (requested === "barco" && state.locations.some((l) => l.id === "cais" && l.type === "cais")) return "barco";
	return "carrinha";
}
function visitorArrivalLocationId(transport) {
	return transport === "comboio" ? "estacao_comboio" : transport === "barco" ? "cais" : "praca";
}
function spawnVisitor(state, requestedTransport, forcedKind) {
	const transport = resolveVisitorTransport(state, requestedTransport);
	if (state.visitors.length >= state.config.maxVisitors) return null;
	const alive = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18);
	if (!alive.length) return null;
	const month = state.clock.month;
	const entries = [
		{
			item: "parente",
			weight: 26
		},
		{
			item: "turista",
			weight: state.config.touristsEnabled ? month >= 6 && month <= 8 ? 34 : 10 : 0
		},
		{
			item: "circo",
			weight: state.config.circusEnabled && transport !== "barco" && !state.visitors.some((v) => v.kind === "circo") ? 4 : 0
		},
		{
			item: "feirante",
			weight: state.clock.day <= 7 ? 10 : 3
		},
		{
			item: "musico",
			weight: 6
		},
		{
			item: "emigrante",
			weight: month === 8 || month === 12 ? 22 : 3
		},
		{
			item: "tecnico",
			weight: 7
		},
		{
			item: "noivo",
			weight: 5
		}
	];
	const kind = forcedKind ?? weightedPick(state, entries);
	const gender = chance(state, .5) ? "F" : "M";
	const firstName = pickOne(state, gender === "F" ? FEMALE : MALE);
	const host = kind === "parente" || kind === "emigrante" || kind === "noivo" ? pickOne(state, alive) : null;
	const lastName = host && kind === "parente" ? host.lastName : pickOne(state, SURNAMES$1);
	const stayDays = kind === "circo" ? nextInt(state, 2, 4) : kind === "turista" ? nextInt(state, 2, 7) : kind === "tecnico" ? nextInt(state, 1, 3) : nextInt(state, 3, 14);
	const arrivalLoc = visitorArrivalLocationId(transport);
	const loc = state.locations.find((l) => l.id === arrivalLoc);
	state.counters.visitor += 1;
	const visitor = {
		id: `vis_${state.counters.visitor}`,
		name: `${firstName} ${lastName}`,
		firstName,
		lastName,
		gender,
		age: nextInt(state, kind === "turista" ? 18 : 22, 72),
		kind,
		origin: kind === "emigrante" ? pickOne(state, [
			"Terras do Norte",
			"Vales do Leste",
			"Costa do Sul",
			"Ilhas Claras"
		]) : pickOne(state, ORIGINS),
		reason: kind === "parente" ? `visitar ${host?.name ?? "a família"}` : kind === "circo" ? "espetáculos na praça" : kind === "turista" ? state.locations.some((l) => l.id === "praia") ? "férias e praia" : "conhecer a aldeia" : kind === "emigrante" ? "férias na terra" : kind === "tecnico" ? state.services.some((sv) => !sv.permanentlyClosed) ? "tratar de um serviço" : "visitar a aldeia" : kind === "feirante" ? "feira mensal" : kind === "musico" ? "tocar na praça" : "conhecer a família",
		transport,
		arrivalTick: state.clock.totalTicks,
		departureTick: state.clock.totalTicks + stayDays * 24,
		hostResidentId: host?.id ?? null,
		lodgingLocationId: host?.homeId ?? "praca",
		locationId: arrivalLoc,
		x: loc?.doorX ?? 30,
		y: loc?.doorY ?? 21,
		money: nextInt(state, 80, 600),
		spent: 0,
		temperament: pickOne(state, [
			"calmo",
			"alegre",
			"sociavel",
			"reservado",
			"impulsivo"
		]),
		status: "presente",
		knownFace: chance(state, kind === "turista" ? .25 : .1),
		promiseToReturn: false
	};
	state.visitors.push(visitor);
	assignLodging(state, visitor);
	const transportLabel = transport;
	const title = kind === "circo" ? "🎪 O circo chegou à praça!" : `${visitor.name} chegou de ${transportLabel}`;
	addDiaryEntry(state, {
		category: "visitante",
		title,
		text: `${visitor.name}, ${KIND_LABEL[kind]} vindo de ${visitor.origin} de ${transportLabel}${transport === "carrinha" ? " pela estrada" : ""}, chegou a ${state.villageName} para ${visitor.reason}. ${visitor.lodgingStatus === "anfitriao" ? `Dorme em casa de ${host?.name ?? "família"}.` : visitor.lodgingStatus === "hospedado" ? "Ficou hospedado na pensão da aldeia." : "Não encontrou alojamento livre e pode partir mais cedo."}`,
		residentIds: host ? [host.id] : [],
		locationId: kind === "circo" ? "praca" : arrivalLoc,
		isMilestone: kind === "circo"
	});
	state.recentNews.unshift(title);
	state.recentNews = state.recentNews.slice(0, 8);
	if (host) addMemory(state, host, {
		type: "familia",
		summary: `${visitor.name} chegou de ${visitor.origin} para ${visitor.reason}.`,
		importance: 7,
		valence: 6,
		locationId: arrivalLoc
	});
	return visitor;
}
function spendAt(state, v, serviceType, amount) {
	const svc = state.services.find((s) => s.type === serviceType && !s.permanentlyClosed);
	if (!svc || !svc.isOpen || v.money < amount) return;
	const highSeason = state.clock.month >= 6 && state.clock.month <= 8;
	const paid = Math.round(amount * (highSeason ? 1.15 : 1) * 100) / 100;
	v.money -= paid;
	v.spent += paid;
	svc.cash += paid;
	svc.dailyRevenue += paid;
	svc.totalCustomers += 1;
	if (!svc.todayCustomerIds.includes(v.id)) svc.todayCustomerIds.push(v.id);
	state.todayCashCirculation += paid;
}
function convertToResident(state, v, host) {
	const newId = nextResidentId(state);
	const home = host?.homeId ?? state.locations.find((l) => l.type === "casa")?.id ?? "casa_1";
	const resident = {
		id: newId,
		name: v.name,
		firstName: v.firstName,
		lastName: v.lastName,
		gender: v.gender,
		age: v.age,
		birthMonth: state.clock.month,
		birthDay: state.clock.day,
		birthYear: state.clock.year - v.age,
		alive: true,
		emigrated: false,
		lifeStage: getLifeStage(v.age),
		profession: v.kind === "circo" ? "artista" : v.kind === "musico" ? "músico" : "a procurar trabalho",
		homeId: home,
		workplaceServiceId: null,
		money: Math.max(50, v.money),
		mood: 78,
		personality: {
			abertura: 65,
			conscienciosidade: 55,
			extroversao: 65,
			amabilidade: 70,
			neuroticismo: 35
		},
		temperament: v.temperament,
		values: ["comunidade"],
		likes: ["mar"],
		fears: ["solidão"],
		lifeGoal: "criar raízes na aldeia",
		needs: {
			fome: 80,
			sono: 80,
			energia: 80,
			saude: 90,
			dinheiro: 60,
			socializacao: 80,
			diversao: 70,
			proposito: 70
		},
		isSick: false,
		sicknessSeverity: 0,
		sicknessTicksLeft: 0,
		griefTicksLeft: 0,
		pregnancy: null,
		parentIds: [],
		partnerId: null,
		isMarried: false,
		childIds: [],
		locationId: "praca",
		targetLocationId: "praca",
		x: v.x,
		y: v.y,
		currentPath: [],
		currentAction: "a instalar-se",
		statusIcon: "in_love",
		relationships: {},
		memories: [],
		knownRumorIds: [],
		workStreak: 0,
		appearance: {
			skinTone: "#e2b48f",
			hairColor: "#3b2f2f",
			shirtColor: "#2f6f55",
			pantsColor: "#374151",
			hairStyle: v.gender === "F" ? "comprido" : "curto"
		},
		educationLevel: 48,
		arrival: makeArrival(state, {
			kind: "visitante",
			tick: v.arrivalTick,
			origin: v.origin,
			transport: `de ${v.transport}, como ${KIND_LABEL[v.kind]}`,
			reason: `veio para ${v.reason} e decidiu ficar para sempre`,
			companionNames: host ? [host.name] : [],
			homeName: state.locations.find((l) => l.id === home)?.name
		})
	};
	const romance = v.kind === "noivo" && host && !host.isMarried && !host.isClergy ? 45 : 0;
	if (host) {
		resident.relationships[host.id] = {
			targetId: host.id,
			friendship: 75,
			romance,
			rivalry: 0,
			lastInteractionTick: state.clock.totalTicks
		};
		host.relationships[resident.id] = {
			targetId: resident.id,
			friendship: 75,
			romance,
			rivalry: 0,
			lastInteractionTick: state.clock.totalTicks
		};
	}
	for (const r of state.residents) delete r.relationships[v.id];
	state.residents.push(resident);
	const homeLoc = state.locations.find((l) => l.id === home);
	if (homeLoc && !(homeLoc.residentIds ?? []).includes(resident.id)) homeLoc.residentIds = [...homeLoc.residentIds ?? [], resident.id];
	addDiaryEntry(state, {
		category: "visitante",
		title: `${v.name} ficou para sempre`,
		text: `${v.name}, que viera de ${v.origin} de ${v.transport} para ${v.reason}, apaixonou-se pela aldeia${host ? ` e por ${host.firstName}` : ""} e tornou-se residente de ${state.villageName}.`,
		residentIds: host ? [host.id, resident.id] : [resident.id],
		locationId: "praca",
		isMilestone: true
	});
}
/** Infraestruturas de acesso externo em falta para receber visitantes (comboio, autocarro/estrada ou barco). */
function visitorAccessMissing(state) {
	const missing = [];
	if (!state.locations.some((l) => l.id === "estacao_comboio")) missing.push("Estação de Comboio");
	if (!state.locations.some((l) => l.id === "paragem_autocarro") && !state.services.some((s) => s.id === "srv_autocarro" && !s.permanentlyClosed)) missing.push("Autocarro / Estrada");
	if (!state.locations.some((l) => l.id === "cais" && l.type === "cais")) missing.push("Cais / Barco");
	return missing;
}
function hasVisitorAccess(state) {
	return visitorAccessMissing(state).length < 3;
}
/** Avança visitantes uma hora: chegadas programadas, vida diária, partidas. */
function stepVisitors(state, _newDay) {
	if (state.villageProfile?.founding && state.residents.filter((r) => r.alive && !r.emigrated).length < 10) return;
	ensureVisitorLodging(state);
	stepLodgingNight(state);
	const hour = state.clock.hour;
	const arrivals = [
		{
			hour: 9,
			transport: "comboio",
			base: .16
		},
		{
			hour: 15,
			transport: "comboio",
			base: .12
		},
		{
			hour: 11,
			transport: "barco",
			base: .12
		},
		{
			hour: 17,
			transport: "barco",
			base: .1
		}
	];
	if (hasVisitorAccess(state)) for (const a of arrivals) {
		if (hour !== a.hour) continue;
		if (state.weather.isSevereStorm) {
			const real = resolveVisitorTransport(state, a.transport);
			if (real !== "carrinha" && chance(state, .5)) addDiaryEntry(state, {
				category: "visitante",
				title: real === "barco" ? "Barco cancelado pelo temporal" : "Comboio atrasado pelo temporal",
				text: `O mau tempo perturbou as chegadas a ${state.villageName}.`,
				locationId: visitorArrivalLocationId(real)
			});
			continue;
		}
		if (chance(state, Math.min(.85, a.base * freqFactor(state) * seasonFactor(state)))) spawnVisitor(state, a.transport);
	}
	for (const v of [...state.visitors]) {
		const wanted = hour >= 22 || hour < 7 ? v.lodgingLocationId : v.kind === "circo" ? "praca" : v.kind === "turista" ? state.weather.condition === "chuva" || state.weather.condition === "temporal" ? "cafe" : "praia" : v.kind === "feirante" ? "mercado" : v.kind === "musico" ? "praca" : v.kind === "tecnico" ? "oficina_grafica" : v.hostResidentId ? "cafe" : "praca";
		v.locationId = state.locations.some((l) => l.id === wanted) ? wanted : state.locations.some((l) => l.id === v.lodgingLocationId) ? v.lodgingLocationId : "praca";
		const loc = state.locations.find((l) => l.id === v.locationId);
		if (loc) {
			v.x = loc.doorX;
			v.y = loc.doorY;
		}
		if (hour === 10) spendAt(state, v, "padaria", 3);
		if (hour === 13) spendAt(state, v, "cafe", v.kind === "turista" ? 14 : 8);
		if (hour === 18) spendAt(state, v, "mercado", 9);
		if (v.kind === "circo" && hour === 21) {
			const audience = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 4);
			const takings = Math.min(180, audience.length * 6);
			v.money += takings;
			v.spent -= 0;
			addDiaryEntry(state, {
				category: "visitante",
				title: "Espetáculo do circo na praça",
				text: `A tenda encheu-se: ${audience.length} moradores assistiram e as crianças ficaram fascinadas. Bilheteira: ${eur(takings)}.`,
				locationId: "praca"
			});
			for (const r of audience.slice(0, 5)) addMemory(state, r, {
				type: "evento",
				summary: "Vi o espetáculo do circo na praça.",
				importance: 6,
				valence: 8,
				locationId: "praca"
			});
		}
		if (hour === 16) {
			const host = v.hostResidentId ? state.residents.find((r) => r.id === v.hostResidentId) : pickOne(state, state.residents.filter((r) => r.alive && !r.emigrated));
			if (host) {
				const rel = host.relationships[v.id] ?? {
					targetId: v.id,
					friendship: 20,
					romance: 0,
					rivalry: 0,
					lastInteractionTick: 0
				};
				rel.friendship = Math.min(100, rel.friendship + (chance(state, .85) ? 6 : -8));
				rel.lastInteractionTick = state.clock.totalTicks;
				host.relationships[v.id] = rel;
				addMemory(state, host, {
					type: "social",
					summary: `Conversei com ${v.name}, ${KIND_LABEL[v.kind]} de ${v.origin}; trouxe notícias de fora.`,
					importance: 5,
					valence: rel.friendship > 30 ? 6 : -3,
					locationId: v.locationId
				});
				if (chance(state, .35)) {
					state.recentNews.unshift(`Notícias de ${v.origin} trazidas por ${v.firstName}`);
					state.recentNews = state.recentNews.slice(0, 8);
				}
			}
		}
		if (state.clock.totalTicks >= v.departureTick) {
			state.visitors = state.visitors.filter((x) => x.id !== v.id);
			const host = v.hostResidentId ? state.residents.find((r) => r.id === v.hostResidentId) ?? null : null;
			const baseStay = v.kind === "noivo" ? .12 : v.kind === "parente" ? .02 : v.kind === "musico" ? .03 : v.kind === "circo" ? .01 : .008;
			const livingPop = state.residents.filter((r) => r.alive && !r.emigrated).length;
			if (chance(state, baseStay * Math.min(1, Math.max(.12, 26 / Math.max(1, livingPop))))) {
				convertToResident(state, v, host);
				continue;
			}
			for (const r of state.residents) delete r.relationships[v.id];
			v.promiseToReturn = chance(state, .55);
			addDiaryEntry(state, {
				category: "visitante",
				title: `${v.name} partiu de ${v.transport}`,
				text: `${v.name} regressou a ${v.origin} depois de gastar ${eur(v.spent)} nos serviços locais${(v.lodgingPaid ?? 0) > 0 ? ` (inclui ${eur(v.lodgingPaid ?? 0)} de alojamento)` : ""}.${v.lodgingStatus === "sem_cama" ? " Partiu desiludido por não ter encontrado cama na aldeia." : v.promiseToReturn ? " Prometeu voltar — e deixou uma carta de agradecimento." : " A aldeia ficou um pouco mais vazia."}`,
				residentIds: host ? [host.id] : [],
				locationId: visitorArrivalLocationId(v.transport)
			});
			if (host) addMemory(state, host, {
				type: "social",
				summary: `${v.name} partiu para ${v.origin}${v.promiseToReturn ? " e prometeu voltar" : ""}.`,
				importance: 6,
				valence: -2
			});
		}
	}
}
// src/engine/problems.ts
function draft(kind, severity, title, detail, metric, value, threshold, suffix = "") {
	return {
		id: `prob_${kind}${suffix}`,
		kind,
		severity,
		title,
		detail,
		metric,
		value: Math.round(value * 100) / 100,
		threshold
	};
}
/** Calcula as pressões atuais da aldeia (função pura sobre o estado). */
function detectVillageProblems(state) {
	const out = [];
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const adults = living.filter((r) => r.age >= 18 && r.age < 65);
	const children = living.filter((r) => r.age < 13);
	const littleOnes = living.filter((r) => r.age < 6);
	const elderly = living.filter((r) => r.age >= 65);
	const lp = lodgingPressure(state);
	if (lp.pressured) out.push(draft("alojamento", lp.withoutBed >= 2 || lp.capacity === 0 ? 3 : 2, "Visitantes sem alojamento", lp.capacity === 0 ? `${state.villageName} recebe visitantes e turistas mas não tem pensão nem alojamento local: quem não tem família na aldeia fica sem cama, reclama e parte mais cedo.` : `Alojamento esgotado: ${lp.occupied}/${lp.capacity} quartos ocupados e ${lp.withoutBed} visitante(s) sem cama.`, "visitantes sem cama", Math.max(lp.withoutBed, visitorsWithoutBed(state).length), 0));
	else if (lp.capacity > 0 && lp.occupied / lp.capacity >= .8 && state.visitors.length >= 3) out.push(draft("alojamento", 1, "Alojamento quase esgotado", `${lp.occupied}/${lp.capacity} quartos ocupados — na época alta os visitantes vão ficar sem cama.`, "ocupação de quartos %", lp.occupied / lp.capacity * 100, 80));
	const houses = state.locations.filter((l) => l.type === "casa");
	const capacity = houses.reduce((a, h) => a + h.capacity, 0);
	const crowded = houses.filter((h) => (h.residentIds?.length ?? 0) >= h.capacity).length;
	if (capacity > 0 && (living.length / capacity >= .85 || crowded > 0)) out.push(draft("habitacao", living.length / capacity >= 1 ? 3 : 2, "Pressão habitacional", `${living.length} habitantes para ${capacity} lugares em ${houses.length} habitações${crowded ? `, ${crowded} cheia(s)` : ""}. Famílias novas não têm onde morar${housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed) ? " — os lotes destinados a habitação estão todos esgotados, a saída é crescer em altura com apartamentos" : " — ainda há lotes de habitação livres para moradias novas"}.`, "ocupação habitacional %", living.length / capacity * 100, 85));
	const ownerless = state.services.filter((s) => !s.permanentlyClosed && !s.ownerId && ![
		"escola",
		"centro_saude",
		"igreja"
	].includes(s.type));
	const seeking = adults.filter((r) => !r.workplaceServiceId && /à procura|desempregad/i.test(r.profession));
	if (ownerless.length > 0) out.push(draft("vagas_profissionais", ownerless.length >= 2 ? 3 : 2, "Serviços sem responsável", `${ownerless.map((s) => s.name).join(", ")} sem dono/responsável — é preciso formar ou atrair profissionais.`, "serviços sem responsável", ownerless.length, 0));
	const unemployed = adults.filter((r) => !r.workplaceServiceId && !r.isClergy && !/^colon[oa]$/i.test(r.profession));
	if (adults.length >= 6 && unemployed.length / adults.length >= .25) out.push(draft("desemprego", unemployed.length / adults.length >= .4 ? 3 : 2, "Desemprego elevado", `${unemployed.length} de ${adults.length} adultos sem trabalho (${Math.round(unemployed.length / adults.length * 100)}%). Novos serviços ou obras criariam emprego.`, "adultos sem trabalho %", unemployed.length / adults.length * 100, 25));
	else if (seeking.length >= 2) out.push(draft("desemprego", 1, "Formados à procura de colocação", `${seeking.length} habitantes formados aguardam colocação na sua área.`, "à procura de colocação", seeking.length, 2));
	const has = (id) => state.services.some((s) => s.id === id && !s.permanentlyClosed);
	if (elderly.length >= 3 && !has("srv_farmacia")) out.push(draft("servico_em_falta", 2, "Falta uma farmácia", `${elderly.length} habitantes com 65+ anos e nenhuma farmácia na aldeia — têm de sair da aldeia para buscar medicamentos.`, "habitantes 65+", elderly.length, 3, "_farmacia"));
	if (littleOnes.length >= 3 && !has("srv_creche")) out.push(draft("servico_em_falta", 1, "Falta uma creche", `${littleOnes.length} crianças pequenas e nenhuma creche — os pais desdobram-se.`, "crianças <6", littleOnes.length, 3, "_creche"));
	const hasBasics = has("srv_agua") && has("srv_luz") && has("srv_saude");
	if (!hasVisitorAccess(state) && (hasBasics || living.length >= 8)) out.push(draft("servico_em_falta", living.length >= 10 ? 3 : 2, "Aldeia sem acessos exteriores", `${state.villageName} não tem estrada/autocarro, estação de comboio nem cais — está isolada, sem visitantes nem trocas comerciais no Entreposto.`, "acessos exteriores", 0, 1, "_acesso_exterior"));
	for (const s of state.services) {
		if (s.permanentlyClosed || !s.isOpen) continue;
		const staff = 1 + s.employeeIds.length;
		const customers = s.todayCustomerIds.length;
		if (customers >= 10 && customers / staff >= 8) out.push(draft("filas", customers / staff >= 12 ? 2 : 1, `Filas em ${s.name}`, `${customers} clientes hoje para ${staff} pessoa(s) ao balcão — esperas longas e clientes a desistir.`, "clientes por funcionário", customers / staff, 8, `_${s.id}`));
	}
	if (state.services.find((s) => s.type === "escola" && !s.permanentlyClosed) && children.length >= 8) out.push(draft("servico_sobrelotado", children.length >= 12 ? 2 : 1, "Escola sobrelotada", `${children.length} crianças para uma só escola/professor — turmas grandes demais.`, "crianças na escola", children.length, 8));
	if (living.length >= 10) {
		const share = elderly.length / living.length;
		const young = living.filter((r) => r.age < 30).length;
		if (share >= .35 || share >= .25 && young <= 2) out.push(draft("envelhecimento", share >= .45 ? 3 : 2, "Aldeia a envelhecer", `${Math.round(share * 100)}% dos habitantes têm 65+ anos e só ${young} têm menos de 30. Sem jovens nem famílias novas, os serviços ficam sem sucessores.`, "habitantes 65+ %", share * 100, 35));
	}
	return out.sort((a, b) => b.severity - a.severity);
}
var COMPLAINTS = {
	alojamento: "Recebemos turistas mas não temos onde os deitar. A Junta tem de tratar do alojamento!",
	habitacao: "As casas estão cheias — os jovens casais não têm onde morar cá.",
	vagas_profissionais: "Há serviços sem ninguém ao leme. Formem gente ou tragam profissionais!",
	servico_em_falta: "Falta-nos um serviço essencial e ninguém faz nada…",
	servico_sobrelotado: "A escola está a rebentar pelas costuras.",
	filas: "Filas e mais filas — assim não dá para viver.",
	desemprego: "Há gente capaz sem trabalho na aldeia. Criem emprego!",
	envelhecimento: "Estamos a ficar uma aldeia de velhos. Precisamos de famílias jovens!"
};
/** Atualiza os indicadores (diário): novos problemas geram queixa pública;
*  problemas resolvidos ficam registados. Devolve os problemas ativos. */
function stepVillageProblems(state, newDay) {
	if (!newDay && state.villageProblems) return state.villageProblems;
	const detected = detectVillageProblems(state);
	const previous = state.villageProblems ?? [];
	const now = state.clock.totalTicks;
	const active = detected.map((d) => {
		const old = previous.find((p) => p.id === d.id);
		return {
			...d,
			sinceTick: old?.sinceTick ?? now,
			lastSeenTick: now
		};
	});
	state.villageProblems = active;
	if (!newDay) return active;
	for (const p of active) {
		const isNew = !previous.some((x) => x.id === p.id);
		const escalated = previous.some((x) => x.id === p.id && x.severity < p.severity);
		if (isNew && p.severity >= 2 || escalated) {
			addDiaryEntry(state, {
				category: "governo",
				title: `Problema detetado: ${p.title}`,
				text: `${p.detail} O assunto foi registado para a Junta deliberar.`,
				locationId: "praca"
			});
			state.recentNews.unshift(p.title);
			state.recentNews = state.recentNews.slice(0, 8);
			const complainer = pickOne(state, state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 16));
			const text = COMPLAINTS[p.kind];
			if (complainer && text) {
				state.wallPosts ??= [];
				state.wallPosts.unshift({
					id: `wall_prob_${now}_${p.id}`,
					tick: now,
					residentId: complainer.id,
					residentName: complainer.name,
					text,
					mood: Math.round(complainer.mood),
					likes: 4,
					comments: [{
						residentName: "Junta",
						text: "Registado. Vai a deliberação."
					}]
				});
				state.wallPosts = state.wallPosts.slice(0, 60);
			}
		}
	}
	for (const old of previous) if (!active.some((p) => p.id === old.id) && old.severity >= 2) addDiaryEntry(state, {
		category: "governo",
		title: `Problema resolvido: ${old.title}`,
		text: `A pressão que a aldeia sentia («${old.title}») deixou de se verificar nos indicadores.`,
		locationId: "praca"
	});
	return active;
}
// src/engine/subsidy.ts
var SUBSIDY_COOLDOWN_TICKS = 1440;
var PUBLIC_SERVICES = [
	"escola",
	"centro_saude",
	"igreja",
	"agua",
	"luz"
];
var AREA_BY_TYPE = {
	padaria: "comercio",
	cafe: "comercio",
	mercado: "comercio",
	oficina_grafica: "artes_graficas",
	pesca: "mar_pesca",
	autocarro: "transportes",
	quinta: "agricultura",
	pecuaria: "pecuaria"
};
function subsidyHistory(s) {
	return s.subsidyHistory ?? [];
}
function approvedSubsidiesInWindow(state, s) {
	return subsidyHistory(s).filter((h) => h.outcome === "aprovado" && state.clock.totalTicks - h.tick < 4320).length;
}
function subsidyEligibility(state, s) {
	const now = state.clock.totalTicks;
	const approved = approvedSubsidiesInWindow(state, s);
	if (approved >= 2) return {
		eligible: false,
		approvedInWindow: approved,
		reason: `Já recebeu ${approved} apoios (empréstimos) nos últimos 180 dias — o limite acabou. Sem viabilidade própria, o caminho é encerrar e vender a quem consiga gerir melhor.`
	};
	const last = [...subsidyHistory(s)].sort((a, b) => b.tick - a.tick)[0];
	if (last) {
		const cooldown = last.outcome === "aprovado" ? SUBSIDY_COOLDOWN_TICKS : 720;
		const wait = last.tick + cooldown - now;
		if (wait > 0) return {
			eligible: false,
			approvedInWindow: approved,
			reason: `Cooldown de apoios: último desfecho (${last.outcome}) há ${Math.floor((now - last.tick) / 24)} dia(s); só pode voltar a pedir daqui a ${Math.ceil(wait / 24)} dia(s).`
		};
	}
	return {
		eligible: true,
		approvedInWindow: approved,
		reason: approved === 0 ? "Primeiro pedido de empréstimo — sem histórico." : `Já teve ${approved} empréstimo(s) aprovado(s) nos últimos 180 dias (limite 2).`
	};
}
function recordSubsidyOutcome(state, s, outcome, amount = 0) {
	s.subsidyHistory = [...subsidyHistory(s), {
		tick: state.clock.totalTicks,
		outcome,
		amount
	}].slice(-12);
}
/** Consulta pública: cada adulto (exceto o dono) pontua o subsídio. */
function publicOpinionOnSubsidy(state, s) {
	const owner = state.residents.find((r) => r.id === s.ownerId);
	const fees = state.services.filter((x) => !x.permanentlyClosed && !PUBLIC_SERVICES.includes(x.type)).map((x) => x.serviceFee).sort((a, b) => a - b);
	const medianFee = fees.length ? fees[Math.floor(fees.length / 2)] : s.serviceFee;
	const days = s.recentDays ?? [];
	const avgCust = days.length ? days.reduce((a, d) => a + d.customers, 0) / days.length : s.todayCustomerIds.length;
	const emptyStock = Object.values(s.stock ?? {}).filter((i) => i.quantity <= 0).map((i) => i.name);
	const approved = approvedSubsidiesInWindow(state, s);
	const ownerSkill = owner ? Math.round(skillOf(owner)) : 0;
	let support = 0, oppose = 0, undecided = 0;
	const voices = [];
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.age < 18 || r.id === s.ownerId) continue;
		let score = 0;
		const pro = [], con = [];
		if (s.todayCustomerIds.includes(r.id) || avgCust >= 4) {
			score += 2;
			pro.push("sou cliente e faz falta à aldeia");
		} else if (avgCust < 2) {
			score -= 2;
			con.push(`quase ninguém lá vai (${avgCust.toFixed(1).replace(".", ",")} clientes/dia)`);
		}
		if (s.serviceFee > medianFee * 1.3) {
			score -= 2;
			con.push(`preços altos (${eur(s.serviceFee)} contra mediana de ${eur(medianFee)})`);
		} else if (s.serviceFee <= medianFee) {
			score += 1;
			pro.push("preços justos");
		}
		if (emptyStock.length) {
			score -= 1;
			con.push(`stock esgotado (${emptyStock.join(", ")})`);
		}
		if (owner) {
			if (ownerSkill >= 65) {
				score += 1;
				pro.push(`${owner.firstName} sabe do ofício (competência ${ownerSkill}/100)`);
			} else if (ownerSkill < 40) {
				score -= 2;
				con.push(`gestão fraca — competência do dono ${ownerSkill}/100`);
			}
			const rel = r.relationships?.[owner.id];
			if (rel && rel.friendship >= 40) {
				score += 1;
				pro.push(`confio em ${owner.firstName}`);
			}
			if (rel && (rel.friendship <= -20 || rel.rivalry >= 50)) {
				score -= 1;
				con.push(`não confio na gestão de ${owner.firstName}`);
			}
		} else {
			score -= 1;
			con.push("nem dono responsável tem");
		}
		if (approved >= 1) {
			score -= approved >= 2 ? 3 : 1;
			con.push(`já teve ${approved} empréstimo(s) da Junta em 180 dias — não pode ser recorrente`);
		}
		if ([
			"padaria",
			"mercado",
			"pesca"
		].includes(s.type)) {
			score += 1;
			pro.push("é um serviço essencial");
		}
		if (s.insolvencyDays >= 10) {
			score -= 1;
			con.push(`já vai em ${s.insolvencyDays} dias de insolvência`);
		}
		if (score >= 2) {
			support++;
			voices.push({
				residentName: r.name,
				stance: "apoia",
				text: pro[0] ?? "faz falta à aldeia",
				weight: score
			});
		} else if (score <= -2) {
			oppose++;
			voices.push({
				residentName: r.name,
				stance: "opoe-se",
				text: con[0] ?? "não justifica dinheiro público",
				weight: -score
			});
		} else undecided++;
	}
	const total = support + oppose + undecided;
	const reasons = [...voices.filter((v) => v.stance === "apoia").sort((a, b) => b.weight - a.weight).slice(0, 3), ...voices.filter((v) => v.stance === "opoe-se").sort((a, b) => b.weight - a.weight).slice(0, 3)].map(({ residentName, stance, text }) => ({
		residentName,
		stance,
		text
	}));
	return {
		support,
		oppose,
		undecided,
		supportPct: total ? Math.round(support / total * 100) : 0,
		reasons
	};
}
/** Encerra o serviço e põe-no à venda (leilão/proposta à Junta). */
function closeAndListForSale(state, s, reason) {
	if (s.forSale) return;
	const previousOwnerId = s.ownerId;
	const price = Math.max(300, Math.round((500 + s.totalCustomers * 2 + Math.max(0, s.cash)) / 50) * 50);
	s.forSale = {
		sinceTick: state.clock.totalTicks,
		price,
		reason,
		previousOwnerId,
		lastProposalTick: state.clock.totalTicks - 336
	};
	s.permanentlyClosed = true;
	s.isOpen = false;
	s.closedReason = "Encerrado — à venda";
	for (const r of state.residents) if (r.workplaceServiceId === s.id) r.workplaceServiceId = null;
	s.ownerId = null;
	s.employeeIds = [];
	addDiaryEntry(state, {
		category: "governo",
		title: `${s.name} encerrou e está à venda`,
		text: `${reason} A Junta pôs ${s.name} à venda por ${eur(price)}: quem tiver melhores atributos para o negócio pode propor adquiri-lo e reabri-lo.`,
		locationId: s.locationId,
		isMilestone: true
	});
}
/** Pontuação de um candidato a dono: competência, formação na área, rigor, meios. */
function buyerScore(_state, s, r) {
	const area = AREA_BY_TYPE[s.type];
	let score = skillOf(r) + r.personality.conscienciosidade * .4 + Math.min(20, r.money / 100);
	if (area && (r.education?.completedAreas ?? []).includes(area)) score += 25;
	if (!r.workplaceServiceId) score += 10;
	if (r.age >= 22 && r.age <= 50) score += 5;
	return Math.round(score);
}
function bestBuyerCandidate(state, s) {
	if (!s.forSale) return null;
	const previous = state.residents.find((r) => r.id === s.forSale.previousOwnerId);
	const previousScore = previous ? buyerScore(state, s, previous) : 0;
	const best = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18 && r.age <= 60 && !r.isClergy && r.id !== s.forSale.previousOwnerId && !state.services.some((x) => x.ownerId === r.id && !x.permanentlyClosed) && r.money >= s.forSale.price).map((r) => ({
		buyer: r,
		score: buyerScore(state, s, r)
	})).sort((a, b) => b.score - a.score)[0];
	if (!best) return null;
	const area = AREA_BY_TYPE[s.type];
	const formed = area ? (best.buyer.education?.completedAreas ?? []).includes(area) : false;
	if (previous && best.score <= previousScore && !formed) return null;
	return {
		...best,
		previousScore
	};
}
/** Transfere o serviço vendido: comprador paga, metade ao antigo dono, metade à Junta. */
function transferServiceSale(state, s, buyer) {
	const sale = s.forSale;
	const paid = sale.price;
	buyer.money -= paid;
	const previous = state.residents.find((r) => r.id === sale.previousOwnerId && r.alive);
	let juntaShare = paid - Math.round(paid / 2);
	if (state.government) {
		const beforeSale = state.government.budget;
		state.government.budget = Math.min(5e3, state.government.budget + juntaShare);
		juntaShare = state.government.budget - beforeSale;
		recordLedger(state, `Venda de ${s.name} (parte da Junta)`, juntaShare);
	}
	if (previous) previous.money += paid - juntaShare;
	s.forSale = null;
	s.permanentlyClosed = false;
	s.isOpen = true;
	s.closedReason = null;
	for (const other of state.services) other.employeeIds = other.employeeIds.filter((id) => id !== buyer.id);
	s.ownerId = buyer.id;
	s.insolvencyDays = 0;
	for (const item of Object.values(s.stock ?? {})) item.quantity = Math.max(item.quantity, Math.ceil(item.maxQuantity / 2));
	buyer.workplaceServiceId = s.id;
	buyer.profession = `${buyer.gender === "F" ? "Dona" : "Dono"} (${s.name})`;
	addDiaryEntry(state, {
		category: "governo",
		title: `${s.name} vendido e reaberto`,
		text: `${buyer.name} adquiriu ${s.name} por ${eur(paid)} em proposta aprovada pela Junta e reabriu portas com nova gestão.`,
		residentIds: [buyer.id],
		locationId: s.locationId,
		isMilestone: true
	});
	return `${s.name} vendido a ${buyer.name} por ${eur(paid)} e reaberto com nova gestão.`;
}
// src/engine/clock.ts
/** Feriados próprios da aldeia indexados ao dia do ano (1..365) */
var VILLAGE_DAY_HOLIDAYS = {
	1: {
		name: "Dia do Novo Ciclo",
		outdoor: false,
		schoolClosed: true,
		isMajorClosure: true,
		decoration: "ano_novo"
	},
	45: {
		name: "Festival das Máscaras",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "carnaval"
	},
	80: {
		name: "Festa do Despertar",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "arraial"
	},
	105: {
		name: "Dia da Partilha",
		outdoor: false,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "pascoa"
	},
	110: {
		name: "Festa da Renovação",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: true,
		decoration: "pascoa"
	},
	135: {
		name: "Dia dos Ofícios",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "arraial"
	},
	172: {
		name: "Noite das Fogueiras",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "sao_joao"
	},
	200: {
		name: "Dia da Harmonia",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "arraial"
	},
	230: {
		name: "Grande Feira da Aldeia",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "arraial"
	},
	265: {
		name: "Festa das Colheitas",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "arraial"
	},
	305: {
		name: "Dia da Memória",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: null
	},
	355: {
		name: "Solstício de Inverno",
		outdoor: false,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "natal"
	},
	359: {
		name: "Véspera das Luzes",
		outdoor: false,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "natal"
	},
	360: {
		name: "Festa das Luzes de Inverno",
		outdoor: false,
		schoolClosed: true,
		isMajorClosure: true,
		decoration: "natal"
	},
	365: {
		name: "Noite da Passagem",
		outdoor: true,
		schoolClosed: true,
		isMajorClosure: false,
		decoration: "ano_novo"
	}
};
/** Calcula o dia do ano (1..365/366) */
function dayOfYear(day, month, year) {
	let total = day;
	for (let m = 1; m < month; m += 1) total += daysInMonth(m, year);
	return total;
}
/** Devolve os detalhes completos do feriado/festividade para o dia do ano da aldeia */
function getHolidayDetails(day, month, year) {
	const doy = dayOfYear(day, month, year);
	return VILLAGE_DAY_HOLIDAYS[Math.min(365, Math.max(1, doy))] ?? null;
}
/** Verifica se um ano é bissexto */
function isLeapYear(year) {
	return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
/** Dias reais de cada mês */
function daysInMonth(month, year = 2026) {
	return [
		31,
		isLeapYear(year) ? 29 : 28,
		31,
		30,
		31,
		30,
		31,
		31,
		30,
		31,
		30,
		31
	][((month - 1) % 12 + 12) % 12];
}
/** Determina a estação do ano no hemisfério norte (Portugal) */
function getSeason(month, day) {
	const md = month * 100 + day;
	if (md >= 321 && md < 621) return "primavera";
	if (md >= 621 && md < 922) return "verao";
	if (md >= 922 && md < 1221) return "outono";
	return "inverno";
}
/** Horários aproximados de nascer e pôr do sol em Portugal conforme a estação */
function getSolarBounds(season, realSunriseHour, realSunsetHour) {
	if (typeof realSunriseHour === "number" && typeof realSunsetHour === "number" && realSunsetHour > realSunriseHour) return {
		sunrise: Math.floor(realSunriseHour),
		sunset: Math.ceil(realSunsetHour)
	};
	switch (season) {
		case "verao": return {
			sunrise: 6,
			sunset: 21
		};
		case "primavera": return {
			sunrise: 7,
			sunset: 20
		};
		case "outono": return {
			sunrise: 7,
			sunset: 19
		};
		case "inverno": return {
			sunrise: 8,
			sunset: 17
		};
	}
}
/** Calcula fase do dia, luz ambiente (0..1) e progresso solar (0..1) */
function computeLighting(hour, season, realSunriseHour, realSunsetHour) {
	const { sunrise, sunset } = getSolarBounds(season, realSunriseHour, realSunsetHour);
	if (hour >= sunrise && hour < sunrise + 2) return {
		dayPhase: "amanhecer",
		ambientLight: clamp(.35 + (hour - sunrise) / 2 * .55, 0, 1),
		sunProgress: clamp((hour - sunrise) / (sunset - sunrise), 0, 1)
	};
	if (hour >= sunrise + 2 && hour < sunset - 1) {
		const sunProgress = (hour - sunrise) / (sunset - sunrise);
		return {
			dayPhase: "dia",
			ambientLight: clamp(.82 + Math.sin(sunProgress * Math.PI) * .18, 0, 1),
			sunProgress
		};
	}
	if (hour >= sunset - 1 && hour <= sunset) return {
		dayPhase: "por_do_sol",
		ambientLight: clamp(.72 - (hour - (sunset - 1)) * .35, 0, 1),
		sunProgress: clamp((hour - sunrise) / (sunset - sunrise), 0, 1)
	};
	if (hour > sunset && hour <= 23) return {
		dayPhase: "noite",
		ambientLight: .16,
		sunProgress: 0
	};
	return {
		dayPhase: "madrugada",
		ambientLight: .12,
		sunProgress: 0
	};
}
/** Cria o relógio inicial ancorado à data atual (ou a uma data fornecida em testes) */
function createInitialClock(referenceDate) {
	const d = referenceDate ?? new Date(2025, 4, 1, 7, 0);
	const year = d.getFullYear();
	const month = d.getMonth() + 1;
	const day = d.getDate();
	const hour = d.getHours();
	const weekday = d.getDay();
	const season = getSeason(month, day);
	const lighting = computeLighting(hour, season);
	const holiday = getHolidayDetails(day, month, year);
	return {
		totalTicks: 0,
		hour,
		day,
		weekday,
		month,
		year,
		season,
		...lighting,
		activeHoliday: holiday?.name ?? null,
		holidayDecoration: holiday?.decoration ?? null,
		holidayPostponed: false
	};
}
/** Avança o relógio em exatamente 1 hora simulada */
function advanceClock(clock, isSevereStorm = false, realSunriseHour, realSunsetHour) {
	let { totalTicks, hour, day, weekday, month, year } = clock;
	let newDay = false;
	let newMonth = false;
	let newYear = false;
	totalTicks += 1;
	hour += 1;
	if (hour >= 24) {
		hour = 0;
		weekday = (weekday + 1) % 7;
		day += 1;
		newDay = true;
		if (day > daysInMonth(month, year)) {
			day = 1;
			month += 1;
			newMonth = true;
			if (month > 12) {
				month = 1;
				year += 1;
				newYear = true;
			}
		}
	}
	const season = getSeason(month, day);
	const lighting = computeLighting(hour, season, realSunriseHour, realSunsetHour);
	const holidayInfo = getHolidayDetails(day, month, year);
	const activeHoliday = holidayInfo?.name ?? null;
	const holidayPostponed = Boolean(holidayInfo?.outdoor && isSevereStorm);
	const holidayStarted = newDay && activeHoliday ? activeHoliday : null;
	const holidayPostponedNow = Boolean(holidayInfo?.outdoor && isSevereStorm && !clock.holidayPostponed);
	clock.totalTicks = totalTicks;
	clock.hour = hour;
	clock.day = day;
	clock.weekday = weekday;
	clock.month = month;
	clock.year = year;
	clock.season = season;
	clock.dayPhase = lighting.dayPhase;
	clock.ambientLight = lighting.ambientLight;
	clock.sunProgress = lighting.sunProgress;
	clock.activeHoliday = activeHoliday;
	clock.holidayDecoration = holidayInfo?.decoration ?? null;
	clock.holidayPostponed = holidayPostponed;
	return {
		newDay,
		newMonth,
		newYear,
		holidayStarted,
		holidayPostponedNow
	};
}
// src/engine/productionEngine.ts
/** Catálogo único das cadeias produtivas da aldeia */
var PRODUCTION_CHAINS = [
	{
		id: "agricultura",
		name: "Quinta Agrícola",
		category: "alimentacao",
		producerMatch: { type: "quinta" },
		inputs: [],
		outputs: [
			"farinha",
			"vegetais",
			"frutas"
		],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "pecuaria",
		name: "Quinta Pecuária",
		category: "alimentacao",
		producerMatch: { type: "pecuaria" },
		inputs: [],
		outputs: [
			"leite",
			"ovos",
			"la"
		],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "pesca",
		name: "Pesca Local",
		category: "alimentacao",
		producerMatch: { type: "pesca" },
		inputs: [],
		outputs: ["peixe"],
		upstreamServiceIds: [],
		essential: false
	},
	{
		id: "panificacao",
		name: "Padaria",
		category: "alimentacao",
		producerMatch: { type: "padaria" },
		inputs: ["farinha"],
		outputs: ["pao"],
		upstreamServiceIds: ["srv_quinta"],
		essential: true
	},
	{
		id: "restauracao",
		name: "Café e Refeições",
		category: "alimentacao",
		producerMatch: { type: "cafe" },
		inputs: ["vegetais"],
		outputs: ["refeicao"],
		upstreamServiceIds: ["srv_quinta"],
		essential: false
	},
	{
		id: "ervanaria",
		name: "Ervanária",
		category: "saude",
		producerMatch: { id: "srv_ervanaria" },
		inputs: [],
		outputs: ["ervas_medicinais"],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "farmacia",
		name: "Farmácia",
		category: "saude",
		producerMatch: { id: "srv_farmacia" },
		inputs: ["ervas_medicinais"],
		outputs: ["medicamentos"],
		upstreamServiceIds: ["srv_ervanaria"],
		essential: true
	},
	{
		id: "tecelagem",
		name: "Tear e Roupa de Lã",
		category: "textil",
		producerMatch: { id: "srv_tear" },
		inputs: ["la"],
		outputs: ["roupa_la"],
		upstreamServiceIds: ["srv_pecuaria"],
		essential: false
	},
	{
		id: "serraria",
		name: "Serraria (Madeira)",
		category: "construcao",
		producerMatch: { id: "srv_serraria" },
		inputs: [],
		outputs: ["madeira"],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "pedreira",
		name: "Pedreira (Pedra)",
		category: "construcao",
		producerMatch: { id: "srv_pedreira" },
		inputs: [],
		outputs: ["pedra"],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "mina_ferro",
		name: "Prospeção de Ferro",
		category: "construcao",
		producerMatch: { id: "srv_mina_ferro" },
		inputs: [],
		outputs: ["ferro"],
		upstreamServiceIds: [],
		essential: true
	},
	{
		id: "construcao",
		name: "Empresa de Construção",
		category: "construcao",
		producerMatch: { id: "srv_construcao" },
		inputs: [
			"madeira",
			"pedra",
			"ferro"
		],
		outputs: ["materiais_obra"],
		upstreamServiceIds: [
			"srv_serraria",
			"srv_pedreira",
			"srv_mina_ferro"
		],
		essential: false
	},
	{
		id: "carpintaria",
		name: "Carpintaria (Móveis)",
		category: "oficinas",
		producerMatch: { id: "srv_carpintaria" },
		inputs: ["madeira"],
		outputs: ["moveis"],
		upstreamServiceIds: ["srv_serraria"],
		essential: false
	},
	{
		id: "serralharia",
		name: "Serralharia (Ferramentas)",
		category: "oficinas",
		producerMatch: { id: "srv_serralharia" },
		inputs: ["ferro"],
		outputs: ["ferramentas"],
		upstreamServiceIds: ["srv_mina_ferro"],
		essential: false
	}
];
function findMatchingService(state, spec) {
	return state.services.find((s) => {
		if (s.permanentlyClosed) return false;
		if (spec.producerMatch.id && s.id === spec.producerMatch.id) return true;
		if (spec.producerMatch.type && s.type === spec.producerMatch.type) return true;
		return false;
	});
}
function getStockAcrossVillage(state, resourceKey) {
	let qty = 0;
	let max = 0;
	for (const s of state.services) {
		if (s.permanentlyClosed) continue;
		const item = s.stock?.[resourceKey];
		if (item) {
			qty += item.quantity;
			max += item.maxQuantity;
		}
	}
	return {
		qty,
		max
	};
}
/**
* Avalia o estado de todas as cadeias produtivas da aldeia, deteta gargalos
* reais de abastecimento e calcula a autossuficiência produtiva.
*/
function getSupplyChainReport(state) {
	const chains = [];
	const bottlenecks = [];
	let essentialTotal = 0;
	let essentialActive = 0;
	let activeChainsCount = 0;
	for (const spec of PRODUCTION_CHAINS) {
		if (spec.essential) essentialTotal++;
		const service = findMatchingService(state, spec);
		if (!service) {
			chains.push({
				id: spec.id,
				name: spec.name,
				category: spec.category,
				status: "em_falta",
				stockRatio: 0,
				missingInputs: []
			});
			continue;
		}
		const missingInputs = [];
		for (const input of spec.inputs) {
			const ownQty = service.stock?.[input]?.quantity ?? 0;
			const villageQty = getStockAcrossVillage(state, input).qty;
			if (ownQty <= 0 && villageQty <= 0) missingInputs.push(input);
		}
		let ratioSum = 0;
		let ratioCount = 0;
		for (const out of spec.outputs) {
			const item = service.stock?.[out];
			if (item && item.maxQuantity > 0) {
				ratioSum += item.quantity / item.maxQuantity;
				ratioCount++;
			}
		}
		const stockRatio = ratioCount > 0 ? Math.round(ratioSum / ratioCount * 100) / 100 : 1;
		const hasStaff = [service.ownerId, ...service.employeeIds ?? []].filter((x) => Boolean(x)).some((id) => {
			const r = state.residents.find((res) => res.id === id);
			return Boolean(r && r.alive && !r.emigrated);
		});
		let status = "ativa";
		if (!hasStaff) {
			status = "parada_sem_equipa";
			bottlenecks.push({
				id: `staff_${spec.id}`,
				severity: spec.essential ? "alta" : "media",
				category: spec.category,
				resource: spec.outputs[0] ?? spec.id,
				message: `${service.name} sem trabalhadores: produção parada.`
			});
		} else if (missingInputs.length > 0) {
			status = "parada_sem_stock";
			bottlenecks.push({
				id: `input_${spec.id}`,
				severity: spec.essential ? "alta" : "media",
				category: spec.category,
				resource: missingInputs[0],
				message: `${service.name} sem ${missingInputs.join(", ")} em stock.`,
				suggestedServiceId: spec.upstreamServiceIds.find((id) => !state.services.some((s) => s.id === id && !s.permanentlyClosed))
			});
		} else {
			activeChainsCount++;
			if (spec.essential) essentialActive++;
		}
		chains.push({
			id: spec.id,
			name: spec.name,
			category: spec.category,
			status,
			stockRatio,
			missingInputs
		});
	}
	const hasQuinta = state.services.some((s) => s.type === "quinta" && !s.permanentlyClosed);
	const hasPecuaria = state.services.some((s) => s.type === "pecuaria" && !s.permanentlyClosed);
	const hasErvanaria = state.services.some((s) => s.id === "srv_ervanaria" && !s.permanentlyClosed);
	const hasFarmacia = state.services.some((s) => s.id === "srv_farmacia" && !s.permanentlyClosed);
	const hasConstrucao = state.services.some((s) => s.id === "srv_construcao" && !s.permanentlyClosed);
	if (!hasQuinta) bottlenecks.push({
		id: "missing_quinta",
		severity: "alta",
		category: "alimentacao",
		resource: "farinha",
		message: "Sem Quinta Agrícola: cereais, vegetais e frutas dependem de reposição externa.",
		suggestedServiceId: "srv_quinta"
	});
	if (!hasPecuaria) bottlenecks.push({
		id: "missing_pecuaria",
		severity: "media",
		category: "alimentacao",
		resource: "la",
		message: "Sem Quinta Pecuária: leite, ovos e lã ainda não são produzidos na aldeia.",
		suggestedServiceId: "srv_pecuaria"
	});
	if (hasFarmacia && !hasErvanaria) bottlenecks.push({
		id: "missing_ervanaria",
		severity: "alta",
		category: "saude",
		resource: "ervas_medicinais",
		message: "Farmácia sem Ervanária local: medicamentos dependem de stock externo.",
		suggestedServiceId: "srv_ervanaria"
	});
	if (hasConstrucao) {
		const missingRaw = [
			{
				id: "srv_serraria",
				label: "madeira (Serraria)"
			},
			{
				id: "srv_pedreira",
				label: "pedra (Pedreira)"
			},
			{
				id: "srv_mina_ferro",
				label: "ferro (Prospeção de Ferro)"
			}
		].filter((r) => !state.services.some((s) => s.id === r.id && !s.permanentlyClosed));
		if (missingRaw.length > 0) bottlenecks.push({
			id: "missing_build_raw",
			severity: "media",
			category: "construcao",
			resource: "materiais_obra",
			message: `Construção limitada: falta produção local de ${missingRaw.map((r) => r.label).join(", ")}.`,
			suggestedServiceId: missingRaw[0].id
		});
	}
	const rank = {
		alta: 0,
		media: 1,
		baixa: 2
	};
	bottlenecks.sort((a, b) => rank[a.severity] - rank[b.severity]);
	const selfSufficiencyPct = essentialTotal > 0 ? Math.round(essentialActive / essentialTotal * 100) : 100;
	const recommendedNextServiceId = bottlenecks.find((b) => b.suggestedServiceId)?.suggestedServiceId ?? null;
	return {
		chains,
		bottlenecks,
		selfSufficiencyPct,
		activeChainsCount,
		totalChainsCount: PRODUCTION_CHAINS.length,
		recommendedNextServiceId
	};
}
/** Devolve o próximo serviço recomendado pelo motor de produção para desbloquear gargalos. */
function getProductionPriorityService(state) {
	return getSupplyChainReport(state).recommendedNextServiceId;
}
// src/engine/staffing.ts
/** Clientes/demanda que um trabalhador consegue servir por dia. */
var STAFF_CAPACITY_PER_WORKER = {
	padaria: 9,
	cafe: 12,
	mercado: 12,
	centro_saude: 7,
	escola: 10,
	oficina_grafica: 7,
	pesca: 8,
	igreja: 999,
	autocarro: 14,
	agua: 30,
	luz: 30,
	quinta: 10,
	pecuaria: 10
};
/** Equipa total mínima (dono + funcionários): turnos que não se cortam. */
var MIN_STAFF = {
	padaria: 2,
	cafe: 2,
	autocarro: 2
};
var MAX_STAFF = 8;
/** Dias seguidos de excesso antes de despedir. */
var EXCESS_DAYS_TO_FIRE = 7;
var living$1 = (r) => r.alive && !r.emigrated;
/** Equipa total registada (dono + funcionários vivos na aldeia). */
function serviceStaffCount(state, service) {
	return [service.ownerId, ...service.employeeIds].filter((x) => Boolean(x)).filter((id) => state.residents.some((r) => r.id === id && living$1(r))).length;
}
/** Capacidade de produção/atendimento por dia da equipa atual. */
function serviceProductionCapacity(state, service) {
	return Math.max(1, serviceStaffCount(state, service)) * STAFF_CAPACITY_PER_WORKER[service.type];
}
/** Multiplicador de produção física (pão, peixe, refeições, encomendas). */
function productionMultiplier(staff) {
	return Math.min(2.4, 1 + .35 * Math.max(0, staff - 1));
}
/** Atendimentos por hora que a equipa consegue despachar (fila). */
function hourlyThroughput(service, staff) {
	const perWorker = service.type === "centro_saude" ? 2 : service.type === "escola" ? 30 : service.type === "autocarro" ? 8 : 4;
	return Math.max(1, staff) * perWorker;
}
function structuralDemand(state, service) {
	const residents = state.residents.filter(living$1);
	switch (service.type) {
		case "escola": return residents.filter((r) => r.age >= 6 && r.age <= 18).length;
		case "centro_saude": return residents.filter((r) => r.isSick).length * 2 + residents.filter((r) => r.age >= 65).length * .25;
		case "agua":
		case "luz": return state.locations.filter((l) => l.type === "casa").length;
		case "autocarro": return state.visitors.length * .5;
		default: return 0;
	}
}
function queueAt(state, service) {
	const staffIds = new Set([service.ownerId, ...service.employeeIds].filter(Boolean));
	return state.residents.filter((r) => living$1(r) && r.locationId === service.locationId && !staffIds.has(r.id)).length + state.visitors.filter((v) => v.locationId === service.locationId).length;
}
/** Demanda atual vs capacidade de produção de um serviço. */
function serviceDemand(state, service) {
	const staff = serviceStaffCount(state, service);
	const capacity = serviceProductionCapacity(state, service);
	const recent = (service.recentDays ?? []).map((d) => d.customers).filter((c) => c > 0).slice(-3);
	const recentAvg = recent.length ? recent.reduce((a, c) => a + c, 0) / recent.length : 0;
	const lastDay = recent.length ? recent[recent.length - 1] : 0;
	const demand = Math.max(recentAvg, lastDay * .85, service.todayCustomerIds.length, structuralDemand(state, service));
	const perWorker = STAFF_CAPACITY_PER_WORKER[service.type];
	const desiredStaff = Math.min(MAX_STAFF, Math.max(MIN_STAFF[service.type] ?? 1, Math.ceil(demand / perWorker)));
	return {
		demand: Math.round(demand * 10) / 10,
		queue: queueAt(state, service),
		capacity,
		desiredStaff,
		staff
	};
}
function qualifiedForStaffing(r, service) {
	if (isQualifiedFor(r, service.type)) return true;
	const areas = r.education?.completedAreas ?? [];
	if ((service.type === "agua" || service.type === "luz") && areas.some((a) => a === "tecnologia" || a === "construcao")) return true;
	return /eletricista|canalizador|t[ée]cnico|enfermeir|m[ée]dic|professor|educador/i.test(r.profession);
}
/** Saúde/escola/redes exigem gente qualificada; o resto prefere, mas aceita. */
function requiresQualification(service) {
	return [
		"centro_saude",
		"escola",
		"agua",
		"luz"
	].includes(service.type);
}
function findCandidate(state, service) {
	const owners = new Set(state.services.map((s) => s.ownerId).filter(Boolean));
	const candidates = state.residents.filter((r) => living$1(r) && r.age >= 18 && r.age < 66 && !r.isClergy && !isStudent(r) && !r.workplaceServiceId && !owners.has(r.id) && !(r.isSick && r.sicknessSeverity >= 2) && !/reformad/i.test(r.profession) && (!requiresQualification(service) || qualifiedForStaffing(r, service)));
	candidates.sort((a, b) => {
		const qa = qualifiedForStaffing(a, service) ? 1 : 0;
		const qb = qualifiedForStaffing(b, service) ? 1 : 0;
		if (qa !== qb) return qb - qa;
		const score = (r) => skillOf(r) + r.personality.conscienciosidade * .3 - r.money * .01;
		return score(b) - score(a);
	});
	return candidates[0] ?? null;
}
function canAffordHire(service) {
	const openHours = Math.max(1, service.closeHour - service.openHour);
	const dailyWage = (service.hourlyWage > 0 ? service.hourlyWage : 5.5) * openHours;
	const recent = service.recentDays ?? [];
	const avgRevenue = recent.length ? recent.reduce((a, d) => a + d.revenue, 0) / recent.length : service.dailyRevenue;
	if ([
		"centro_saude",
		"escola",
		"agua",
		"luz"
	].includes(service.type)) return service.cash >= dailyWage * 2;
	return service.cash >= dailyWage * 4 || avgRevenue >= dailyWage * 1.5;
}
function hire(state, service, info, reason) {
	if (service.employeeIds.length >= MAX_STAFF - (service.ownerId ? 1 : 0)) return null;
	if (!canAffordHire(service)) return null;
	const candidate = findCandidate(state, service);
	if (!candidate) return null;
	if (service.hourlyWage <= 0) service.hourlyWage = 5.5;
	service.employeeIds.push(candidate.id);
	candidate.workplaceServiceId = service.id;
	const area = areasForServiceType(service.type).find((a) => (candidate.education?.completedAreas ?? []).includes(a));
	candidate.profession = area ? `${candidate.gender === "F" ? courseOf(area).title[1] : courseOf(area).title[0]} (${service.name})` : `${candidate.gender === "F" ? "Colaboradora" : "Colaborador"} (${service.name})`;
	shiftMood(candidate, 8);
	service.staffing = {
		...service.staffing ?? {},
		lastChangeTick: state.clock.totalTicks,
		excessDays: 0,
		lastDemand: info.demand,
		lastCapacity: info.capacity
	};
	addDiaryEntry(state, {
		category: "economia",
		title: `${service.name} contratou ${candidate.firstName}`,
		text: `${reason} ${candidate.name} foi contratado${candidate.gender === "F" ? "a" : ""} para reforçar a equipa de ${service.name} — agora são ${serviceStaffCount(state, service)} a atender uma demanda de cerca de ${Math.round(info.demand)} por dia.`,
		residentIds: [candidate.id, ...service.ownerId ? [service.ownerId] : []],
		locationId: service.locationId
	});
	addMemory(state, candidate, {
		type: "trabalho",
		summary: `Fui contratado${candidate.gender === "F" ? "a" : ""} por ${service.name}: a demanda era maior do que a equipa conseguia produzir.`,
		importance: 7,
		valence: 6,
		locationId: service.locationId
	});
	return {
		kind: "contratacao",
		serviceId: service.id,
		residentId: candidate.id,
		demand: info.demand,
		capacity: info.capacity
	};
}
function fireExcess(state, service, info) {
	const employees = service.employeeIds.map((id) => state.residents.find((r) => r.id === id)).filter((r) => Boolean(r && living$1(r)));
	if (!employees.length) return null;
	employees.sort((a, b) => {
		const qa = qualifiedForStaffing(a, service) ? 1 : 0;
		const qb = qualifiedForStaffing(b, service) ? 1 : 0;
		if (qa !== qb) return qa - qb;
		return skillOf(a) - skillOf(b);
	});
	const out = employees[0];
	service.employeeIds = service.employeeIds.filter((id) => id !== out.id);
	out.workplaceServiceId = null;
	out.profession = out.gender === "F" ? "Desempregada (à procura de trabalho)" : "Desempregado (à procura de trabalho)";
	shiftMood(out, -10);
	service.staffing = {
		...service.staffing ?? {},
		lastChangeTick: state.clock.totalTicks,
		excessDays: 0,
		lastDemand: info.demand,
		lastCapacity: info.capacity
	};
	addDiaryEntry(state, {
		category: "economia",
		title: `${service.name} reduziu a equipa`,
		text: `Com a demanda há uma semana muito abaixo da capacidade de produção (cerca de ${Math.round(info.demand)} por dia para ${info.capacity}), ${service.name} dispensou ${out.name}. Fica à procura de nova colocação na aldeia.`,
		residentIds: [out.id, ...service.ownerId ? [service.ownerId] : []],
		locationId: service.locationId
	});
	addMemory(state, out, {
		type: "trabalho",
		summary: `Fui dispensado${out.gender === "F" ? "a" : ""} de ${service.name}: havia trabalhadores a mais para a demanda.`,
		importance: 8,
		valence: -6,
		locationId: service.locationId
	});
	return {
		kind: "despedimento",
		serviceId: service.id,
		residentId: out.id,
		demand: info.demand,
		capacity: info.capacity
	};
}
/**
* Ajusta as equipas à demanda. A fila à porta contrata no próprio dia;
* a demanda diária contrata na viragem do dia; o excesso só é despedido
* após uma semana sustentada abaixo da capacidade.
*/
function stepStaffing(state, newDay) {
	const events = [];
	const now = state.clock.totalTicks;
	for (const service of state.services) {
		if (service.permanentlyClosed || service.type === "igreja") continue;
		const info = serviceDemand(state, service);
		service.staffing = {
			...service.staffing ?? {},
			lastDemand: info.demand,
			lastCapacity: info.capacity
		};
		const sinceChange = now - (service.staffing.lastChangeTick ?? -9999);
		if (service.isOpen && info.queue > hourlyThroughput(service, info.staff) && sinceChange >= 24) {
			const ev = hire(state, service, info, `A fila à porta de ${service.name} (${info.queue} pessoas) passou o que ${info.staff} trabalhador(es) conseguem atender.`);
			if (ev) {
				events.push(ev);
				continue;
			}
		}
		if (!newDay) continue;
		if (info.demand > info.capacity && info.desiredStaff > info.staff && sinceChange >= 24) {
			const ev = hire(state, service, info, `A demanda de ${service.name} (cerca de ${Math.round(info.demand)} por dia) superou a capacidade de produção da equipa (${info.capacity} por dia).`);
			if (ev) {
				events.push(ev);
				continue;
			}
		}
		const minStaff = MIN_STAFF[service.type] ?? 1;
		const capacityWithoutOne = Math.max(1, info.staff - 1) * STAFF_CAPACITY_PER_WORKER[service.type];
		if (info.staff > Math.max(info.desiredStaff, minStaff) && info.demand <= capacityWithoutOne * .6) {
			service.staffing.excessDays = (service.staffing.excessDays ?? 0) + 1;
			if (service.staffing.excessDays >= EXCESS_DAYS_TO_FIRE && sinceChange >= 168) {
				const ev = fireExcess(state, service, info);
				if (ev) events.push(ev);
			}
		} else service.staffing.excessDays = 0;
	}
	return events;
}
// src/engine/economy.ts
function recordCashFlow(state, amount) {
	if (amount > 0) state.todayCashCirculation = Math.round((state.todayCashCirculation + amount) * 100) / 100;
}
function sectorOfService(type, serviceId) {
	if (serviceId === "srv_farmacia") return "transformacao";
	if (serviceId === "srv_ervanaria") return "primario";
	if (type === "quinta" || type === "pecuaria" || type === "pesca") return "primario";
	if (type === "padaria" || type === "cafe" || type === "oficina_grafica") return "transformacao";
	if (type === "escola" || type === "centro_saude" || type === "igreja" || type === "agua" || type === "luz") return "junta";
	return "comercio";
}
function ensureEconomicWheel(state) {
	const dayKey = `${state.clock.year}-${state.clock.month}-${state.clock.day}`;
	if (!state.economicWheel) state.economicWheel = {
		dayKey,
		todayFlows: [],
		lastDayFlows: [],
		todayVolume: 0,
		lastDayVolume: 0
	};
	return state.economicWheel;
}
function recordWheelFlow(state, from, to, label, amount, quantity, unit) {
	const cleanAmount = Math.round(amount * 100) / 100;
	if (cleanAmount <= 0) return;
	const wheel = ensureEconomicWheel(state);
	const existing = wheel.todayFlows.find((f) => f.from === from && f.to === to && f.label === label);
	if (existing) {
		existing.amount = Math.round((existing.amount + cleanAmount) * 100) / 100;
		if (quantity !== void 0 && quantity > 0) {
			existing.quantity = Math.round(((existing.quantity ?? 0) + quantity) * 100) / 100;
			if (!existing.unit && unit) existing.unit = unit;
		}
	} else wheel.todayFlows.push({
		from,
		to,
		label,
		amount: cleanAmount,
		...quantity !== void 0 && quantity > 0 ? {
			quantity: Math.round(quantity * 100) / 100,
			unit
		} : {}
	});
	wheel.todayVolume = Math.round((wheel.todayVolume + cleanAmount) * 100) / 100;
}
function getBlockingEvent(state, service) {
	for (const ev of state.activeEvents) {
		if (ev.type === "greve_autocarro" && service.type === "autocarro") return "Greve de motoristas";
		if (ev.type === "avaria" && ev.affectedServiceId === service.id) return "Avaria técnica temporária";
	}
	return null;
}
function getAvailableStaff(state, service) {
	return [service.ownerId, ...service.employeeIds].filter((x) => Boolean(x)).map((id) => state.residents.find((r) => r.id === id)).filter((r) => Boolean(r && r.alive && !r.emigrated && !(r.isSick && r.sicknessSeverity >= 2)));
}
/** Produção física cresce com a equipa presente (demanda > produção contrata). */
function staffProduction(state, service) {
	if (!service) return 1;
	return productionMultiplier(Math.max(1, getAvailableStaff(state, service).length));
}
/** Paga salários e levantamento do dono acumulados no dia anterior.
*  Funcionários primeiro; o que a caixa não cobre fica em atraso
*  (payrollDue), visível na ficha — ninguém trabalha de graça em silêncio. */
function payDailyPayroll(state) {
	let totalPaid = 0;
	for (const srv of state.services) {
		const due = srv.payrollDue ?? {};
		const entries = Object.entries(due).filter(([, amount]) => amount > 0).sort(([a], [b]) => Number(a === srv.ownerId) - Number(b === srv.ownerId));
		for (const [residentId, amount] of entries) {
			const resident = state.residents.find((r) => r.id === residentId);
			if (!resident) {
				delete due[residentId];
				continue;
			}
			const paid = Math.round(Math.min(amount, Math.max(0, srv.cash)) * 100) / 100;
			if (paid <= 0) continue;
			srv.cash = Math.round((srv.cash - paid) * 100) / 100;
			srv.dailyExpenses = Math.round((srv.dailyExpenses + paid) * 100) / 100;
			recordUtilityExpense(state, srv, paid);
			resident.money = Math.round((resident.money + paid) * 100) / 100;
			due[residentId] = Math.round((amount - paid) * 100) / 100;
			if (due[residentId] <= 0) delete due[residentId];
			totalPaid = Math.round((totalPaid + paid) * 100) / 100;
			recordCashFlow(state, paid);
			recordWheelFlow(state, sectorOfService(srv.type, srv.id), "habitantes", "Salários", paid);
		}
		srv.payrollDue = due;
	}
	return totalPaid;
}
/** Atualiza abertura/fecho (incluindo feriados reais), abastecimento, preços dinâmicos e pagamentos */
function stepEconomy(state, newDay) {
	const { clock, weather, services } = state;
	const byId = new Map(services.map((s) => [s.id, s]));
	const holiday = getHolidayDetails(clock.day, clock.month, clock.year);
	if (newDay) {
		const wheel = ensureEconomicWheel(state);
		const todayKey = `${clock.year}-${clock.month}-${clock.day}`;
		if (wheel.dayKey !== todayKey) {
			wheel.lastDayFlows = wheel.todayFlows;
			wheel.lastDayVolume = wheel.todayVolume;
			wheel.todayFlows = [];
			wheel.todayVolume = 0;
			wheel.dayKey = todayKey;
		}
		for (const s of services) {
			if (s.dailyRevenue > 0 || s.dailyExpenses > 0 || s.todayCustomerIds.length > 0) s.recentDays = [...s.recentDays ?? [], {
				revenue: Math.round(s.dailyRevenue * 100) / 100,
				expenses: Math.round(s.dailyExpenses * 100) / 100,
				customers: s.todayCustomerIds.length
			}].slice(-7);
			s.dailyRevenue = 0;
			s.dailyExpenses = 0;
			s.todayCustomerIds = [];
			if (!s.permanentlyClosed && s.type !== "igreja") {
				const overhead = [
					"agua",
					"luz",
					"centro_saude",
					"escola"
				].includes(s.type) ? 3 : s.type === "cafe" || s.type === "mercado" ? 42 : s.type === "autocarro" ? 30 : 22;
				const paid = Math.min(overhead, Math.max(0, s.cash));
				s.cash -= paid;
				s.dailyExpenses += paid;
				recordUtilityExpense(state, s, paid);
			}
			if (!s.permanentlyClosed && ![
				"escola",
				"centro_saude",
				"igreja",
				"agua",
				"luz"
			].includes(s.type)) {
				if (s.cash < 150) s.serviceFee = Math.round(clamp(s.serviceFee * 1.05, 1.5, s.type === "autocarro" ? 5 : 28) * 10) / 10;
				else if (s.cash > 4500 && s.serviceFee > 3) s.serviceFee = Math.round(clamp(s.serviceFee * .98, 1.5, 28) * 10) / 10;
			}
		}
		payDailyPayroll(state);
		const gov = ensureGovernment(state);
		let socialPaid = 0;
		for (const r of state.residents) {
			if (!r.alive || r.emigrated || r.lifeStage === "bebe" || r.lifeStage === "crianca") continue;
			if (r.money < 45) {
				const paid = Math.round(Math.min(32, Math.max(0, gov.budget)) * 100) / 100;
				if (paid <= 0) break;
				gov.budget = Math.round((gov.budget - paid) * 100) / 100;
				r.money = Math.round((r.money + paid) * 100) / 100;
				socialPaid = Math.round((socialPaid + paid) * 100) / 100;
				recordCashFlow(state, paid);
			}
		}
		if (socialPaid > 0) {
			recordLedger(state, "Apoio social diário", -socialPaid);
			recordWheelFlow(state, "junta", "habitantes", "Apoio social", socialPaid);
		}
	}
	const touristsBonus = state.activeEvents.some((e) => e.type === "turistas_verao") ? 1.45 : 1;
	const fishShortage = state.activeEvents.some((e) => e.type === "peixe_escasso") ? .35 : 1;
	for (const service of services) {
		if (service.permanentlyClosed) {
			service.isOpen = false;
			service.closedReason = "Encerrado definitivamente";
			continue;
		}
		const wasOpen = service.isOpen;
		const inSchedule = service.openDays.includes(clock.weekday) && clock.hour >= service.openHour && clock.hour < service.closeHour;
		const blockingEvent = getBlockingEvent(state, service);
		const availableStaff = getAvailableStaff(state, service);
		let reason = null;
		if (!inSchedule) reason = "Fora de horário";
		else if (holiday && service.type === "escola" && holiday.schoolClosed) reason = `Feriado: ${holiday.name}`;
		else if (holiday && service.type === "oficina_grafica") reason = `Feriado: ${holiday.name}`;
		else if (holiday?.isMajorClosure && ["mercado", "padaria"].includes(service.type)) reason = `Encerrado no feriado (${holiday.name})`;
		else if (blockingEvent) reason = blockingEvent;
		else if (service.type === "pesca" && weather.isSevereStorm) reason = "Temporal no mar";
		else if (availableStaff.length === 0 && service.type !== "igreja") reason = "Dono/equipa doente ou ausente";
		else if (service.type === "padaria" && (service.stock.pao?.quantity ?? 0) <= 0 && (service.stock.farinha?.quantity ?? 0) <= 0) reason = "Sem farinha nem pão em stock";
		service.isOpen = reason === null;
		service.closedReason = reason;
		if (inSchedule && wasOpen && !service.isOpen && reason && reason !== "Fora de horário" && !reason.startsWith("Feriado:") && !reason.startsWith("Encerrado no feriado") && clock.hour >= 8 && clock.hour <= 20) {
			addDiaryEntry(state, {
				category: "economia",
				title: `${service.name} fechou temporariamente`,
				text: `${service.name} teve de encerrar portas: ${reason}.`,
				residentIds: service.ownerId ? [service.ownerId] : [],
				locationId: service.locationId
			});
			for (const r of state.residents) if (r.alive && !r.emigrated && r.locationId === service.locationId) addMemory(state, r, {
				type: "servico",
				summary: `Fui a ${service.name}, mas estava fechado (${reason}).`,
				importance: 4,
				valence: -2,
				locationId: service.locationId
			});
		}
	}
	const pesca = byId.get("srv_pesca");
	const mercado = byId.get("srv_mercado");
	const padaria = byId.get("srv_padaria");
	const cafe = byId.get("srv_cafe");
	const grafica = byId.get("srv_grafica");
	const autocarro = byId.get("srv_autocarro");
	const saude = byId.get("srv_saude");
	const quinta = byId.get("srv_quinta");
	const pecuaria = byId.get("srv_pecuaria");
	if (pesca && pesca.isOpen && pesca.stock.peixe) {
		const catchQty = Math.round(nextInt(state, 2, 6) * weather.fishingMultiplier * fishShortage * staffProduction(state, pesca));
		pesca.stock.peixe.quantity = clamp(pesca.stock.peixe.quantity + catchQty, 0, pesca.stock.peixe.maxQuantity);
		if (mercado && mercado.isOpen && mercado.stock.peixe && pesca.stock.peixe.quantity >= 3) {
			if (mercado.stock.peixe.maxQuantity - mercado.stock.peixe.quantity >= 4) {
				const qty = Math.min(4, pesca.stock.peixe.quantity);
				const cost = Math.round(qty * pesca.stock.peixe.unitPrice * 100) / 100;
				if (mercado.cash >= cost) {
					pesca.stock.peixe.quantity -= qty;
					mercado.stock.peixe.quantity += qty;
					mercado.cash -= cost;
					mercado.dailyExpenses += cost;
					pesca.cash += cost;
					pesca.dailyRevenue += cost;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "primario", "comercio", "Peixe fresco", cost, qty, "kg");
				}
			}
		}
	}
	if (mercado && mercado.isOpen && clock.hour === 9) {
		const busPenalty = autocarro && !autocarro.isOpen && autocarro.closedReason?.includes("Greve") ? .5 : 1;
		const farinha = mercado.stock.farinha;
		if (farinha && farinha.quantity < 25 && hasFlourSupply(state)) {
			const qty = Math.round(25 * busPenalty * staffProduction(state, mercado));
			const cost = qty * farinha.restockCost;
			if (mercado.cash >= cost) {
				farinha.quantity = clamp(farinha.quantity + qty, 0, farinha.maxQuantity);
				mercado.cash -= cost;
				mercado.dailyExpenses += cost;
				recordCashFlow(state, cost);
			}
		}
		const mant = mercado.stock.mantimentos;
		if (mant && mant.quantity < 30) {
			const qty = Math.round(28 * busPenalty * staffProduction(state, mercado));
			const cost = qty * mant.restockCost;
			if (mercado.cash >= cost) {
				mant.quantity = clamp(mant.quantity + qty, 0, mant.maxQuantity);
				mercado.cash -= cost;
				mercado.dailyExpenses += cost;
				recordCashFlow(state, cost);
			}
		}
	}
	if (padaria && padaria.isOpen && padaria.stock.farinha && padaria.stock.pao) {
		if (padaria.stock.farinha.quantity < 10 && mercado && mercado.stock.farinha && mercado.stock.farinha.quantity >= 8) {
			const qty = 8;
			const cost = Math.round(qty * mercado.stock.farinha.unitPrice * 100) / 100;
			if (padaria.cash >= cost) {
				mercado.stock.farinha.quantity -= qty;
				padaria.stock.farinha.quantity = clamp(padaria.stock.farinha.quantity + qty, 0, padaria.stock.farinha.maxQuantity);
				padaria.cash -= cost;
				padaria.dailyExpenses += cost;
				mercado.cash += cost;
				mercado.dailyRevenue += cost;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "comercio", "transformacao", "Farinha → Padaria", cost, qty, "kg");
			}
		}
		const breadBatch = Math.round(8 * staffProduction(state, padaria));
		const flourNeeded = Math.max(2, Math.round(breadBatch / 4));
		if (padaria.stock.farinha.quantity >= flourNeeded && padaria.stock.pao.quantity < padaria.stock.pao.maxQuantity - 4) {
			padaria.stock.farinha.quantity -= flourNeeded;
			padaria.stock.pao.quantity = clamp(padaria.stock.pao.quantity + breadBatch, 0, padaria.stock.pao.maxQuantity);
		}
	}
	if (cafe && cafe.isOpen && cafe.stock.refeicao && cafe.stock.refeicao.quantity < 14) {
		let mealIngredientsBought = false;
		if (quinta && quinta.isOpen && quinta.stock.vegetais && quinta.stock.vegetais.quantity >= 2) {
			const qty = Math.min(3, quinta.stock.vegetais.quantity);
			const cost = Math.round(qty * quinta.stock.vegetais.unitPrice * 100) / 100;
			if (cafe.cash >= cost) {
				quinta.stock.vegetais.quantity -= qty;
				cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(6 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity);
				cafe.cash = Math.round((cafe.cash - cost) * 100) / 100;
				cafe.dailyExpenses = Math.round((cafe.dailyExpenses + cost) * 100) / 100;
				quinta.cash = Math.round((quinta.cash + cost) * 100) / 100;
				quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "primario", "transformacao", "Vegetais → Café", cost, qty, "kg");
				mealIngredientsBought = true;
			}
		}
		if (pecuaria && pecuaria.isOpen && pecuaria.stock.leite && pecuaria.stock.leite.quantity >= 2) {
			const qty = Math.min(3, pecuaria.stock.leite.quantity);
			const cost = Math.round(qty * pecuaria.stock.leite.unitPrice * 100) / 100;
			if (cafe.cash >= cost) {
				pecuaria.stock.leite.quantity -= qty;
				cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(5 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity);
				cafe.cash = Math.round((cafe.cash - cost) * 100) / 100;
				cafe.dailyExpenses = Math.round((cafe.dailyExpenses + cost) * 100) / 100;
				pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100;
				pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "primario", "transformacao", "Leite → Café", cost, qty, "L");
				mealIngredientsBought = true;
			}
		}
		if (mercado && mercado.stock.peixe && mercado.stock.peixe.quantity >= 3) {
			const cost = Math.round(3 * mercado.stock.peixe.unitPrice * 100) / 100;
			if (cafe.cash >= cost) {
				mercado.stock.peixe.quantity -= 3;
				cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(9 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity);
				cafe.cash -= cost;
				cafe.dailyExpenses += cost;
				mercado.cash += cost;
				mercado.dailyRevenue += cost;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "comercio", "transformacao", "Peixe → Café", cost, 3, "kg");
				mealIngredientsBought = true;
			}
		} else if (!mealIngredientsBought && cafe.cash >= 24) {
			cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(8 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity);
			cafe.cash -= 24;
			cafe.dailyExpenses += 24;
		}
	}
	if (cafe && cafe.isOpen && cafe.stock.cafe && cafe.stock.cafe.quantity < 20 && cafe.cash >= 20) {
		cafe.stock.cafe.quantity = clamp(cafe.stock.cafe.quantity + 35, 0, cafe.stock.cafe.maxQuantity);
		cafe.cash -= 20;
		cafe.dailyExpenses += 20;
	}
	if (grafica && grafica.isOpen && grafica.stock.papel) {
		if (grafica.stock.papel.quantity < 18 && grafica.cash >= 80) {
			grafica.stock.papel.quantity = clamp(grafica.stock.papel.quantity + 35, 0, grafica.stock.papel.maxQuantity);
			grafica.cash -= 70;
			grafica.dailyExpenses += 70;
		}
		if ((clock.hour === 11 || clock.hour === 16) && grafica.stock.papel.quantity >= 2) {
			const orderValue = Math.round(nextInt(state, 24, 48) * touristsBonus * staffProduction(state, grafica));
			grafica.cash += orderValue;
			grafica.dailyRevenue += orderValue;
			grafica.stock.papel.quantity -= 2;
			recordCashFlow(state, orderValue);
		}
	}
	if (quinta && quinta.isOpen && (clock.hour === 8 || clock.hour === 15)) {
		const prod = staffProduction(state, quinta);
		if (quinta.stock.cereais) quinta.stock.cereais.quantity = clamp(quinta.stock.cereais.quantity + Math.round(nextInt(state, 4, 8) * prod), 0, quinta.stock.cereais.maxQuantity);
		if (quinta.stock.vegetais) quinta.stock.vegetais.quantity = clamp(quinta.stock.vegetais.quantity + Math.round(nextInt(state, 3, 6) * prod), 0, quinta.stock.vegetais.maxQuantity);
		if (quinta.stock.frutas) quinta.stock.frutas.quantity = clamp(quinta.stock.frutas.quantity + Math.round(nextInt(state, 2, 5) * prod), 0, quinta.stock.frutas.maxQuantity);
		if (padaria && padaria.isOpen && padaria.stock.farinha && quinta.stock.cereais && quinta.stock.cereais.quantity >= 4) {
			const space = padaria.stock.farinha.maxQuantity - padaria.stock.farinha.quantity;
			const qty = Math.min(6, space, quinta.stock.cereais.quantity);
			if (qty > 0) {
				const cost = Math.round(qty * quinta.stock.cereais.unitPrice * 100) / 100;
				if (padaria.cash >= cost) {
					quinta.stock.cereais.quantity -= qty;
					padaria.stock.farinha.quantity += qty;
					padaria.cash = Math.round((padaria.cash - cost) * 100) / 100;
					padaria.dailyExpenses = Math.round((padaria.dailyExpenses + cost) * 100) / 100;
					quinta.cash = Math.round((quinta.cash + cost) * 100) / 100;
					quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "primario", "transformacao", "Cereais → Farinha", cost, qty, "kg");
				}
			}
		}
		if (mercado && mercado.isOpen && mercado.stock.mantimentos) for (const itemKey of ["vegetais", "frutas"]) {
			const item = quinta.stock[itemKey];
			if (!item || item.quantity < 2) continue;
			const space = mercado.stock.mantimentos.maxQuantity - mercado.stock.mantimentos.quantity;
			const qty = Math.min(4, space, item.quantity);
			if (qty <= 0) continue;
			const cost = Math.round(qty * item.unitPrice * 100) / 100;
			if (mercado.cash >= cost) {
				item.quantity -= qty;
				mercado.stock.mantimentos.quantity += qty;
				mercado.cash = Math.round((mercado.cash - cost) * 100) / 100;
				mercado.dailyExpenses = Math.round((mercado.dailyExpenses + cost) * 100) / 100;
				quinta.cash = Math.round((quinta.cash + cost) * 100) / 100;
				quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "primario", "comercio", "Vegetais & Frutas", cost, qty, "kg");
			}
		}
	}
	if (pecuaria && pecuaria.isOpen && (clock.hour === 7 || clock.hour === 16)) {
		const prod = staffProduction(state, pecuaria);
		if (pecuaria.stock.leite) pecuaria.stock.leite.quantity = clamp(pecuaria.stock.leite.quantity + Math.round(nextInt(state, 4, 7) * prod), 0, pecuaria.stock.leite.maxQuantity);
		if (pecuaria.stock.ovos) pecuaria.stock.ovos.quantity = clamp(pecuaria.stock.ovos.quantity + Math.round(nextInt(state, 3, 6) * prod), 0, pecuaria.stock.ovos.maxQuantity);
		if (pecuaria.stock.la) pecuaria.stock.la.quantity = clamp(pecuaria.stock.la.quantity + Math.round(nextInt(state, 1, 3) * prod), 0, pecuaria.stock.la.maxQuantity);
		if (padaria && padaria.isOpen && padaria.stock.pao && pecuaria.stock.ovos && pecuaria.stock.ovos.quantity >= 2) {
			const qty = Math.min(2, pecuaria.stock.ovos.quantity);
			const cost = Math.round(qty * pecuaria.stock.ovos.unitPrice * 100) / 100;
			if (padaria.cash >= cost) {
				pecuaria.stock.ovos.quantity -= qty;
				padaria.stock.pao.quantity = clamp(padaria.stock.pao.quantity + qty * 2, 0, padaria.stock.pao.maxQuantity);
				padaria.cash = Math.round((padaria.cash - cost) * 100) / 100;
				padaria.dailyExpenses = Math.round((padaria.dailyExpenses + cost) * 100) / 100;
				pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100;
				pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "primario", "transformacao", "Ovos → Padaria", cost, qty, "dz");
			}
		}
		if (mercado && mercado.isOpen && mercado.stock.mantimentos) for (const itemKey of ["leite", "ovos"]) {
			const item = pecuaria.stock[itemKey];
			if (!item || item.quantity < 2) continue;
			const space = mercado.stock.mantimentos.maxQuantity - mercado.stock.mantimentos.quantity;
			const qty = Math.min(4, space, item.quantity);
			if (qty <= 0) continue;
			const cost = Math.round(qty * item.unitPrice * 100) / 100;
			if (mercado.cash >= cost) {
				item.quantity -= qty;
				mercado.stock.mantimentos.quantity += qty;
				mercado.cash = Math.round((mercado.cash - cost) * 100) / 100;
				mercado.dailyExpenses = Math.round((mercado.dailyExpenses + cost) * 100) / 100;
				pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100;
				pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100;
				recordCashFlow(state, cost);
				recordWheelFlow(state, "primario", "comercio", "Leite & Ovos", cost, qty, "un");
			}
		}
		if (clock.hour === 16 && pecuaria.stock.la && pecuaria.stock.la.quantity >= 6) {
			const qty = 4;
			const orderValue = Math.round(qty * pecuaria.stock.la.unitPrice * 100) / 100;
			pecuaria.stock.la.quantity -= qty;
			pecuaria.cash = Math.round((pecuaria.cash + orderValue) * 100) / 100;
			pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + orderValue) * 100) / 100;
			recordCashFlow(state, orderValue);
		}
	}
	const ervanaria = byId.get("srv_ervanaria");
	if (ervanaria && ervanaria.isOpen && ervanaria.stock.ervas && (clock.hour === 8 || clock.hour === 14)) {
		const prod = staffProduction(state, ervanaria);
		const harvested = Math.round(nextInt(state, 4, 8) * prod);
		ervanaria.stock.ervas.quantity = clamp(ervanaria.stock.ervas.quantity + harvested, 0, ervanaria.stock.ervas.maxQuantity);
	}
	const farmacia = byId.get("srv_farmacia");
	if (farmacia && farmacia.isOpen && farmacia.stock.medicamentos && (clock.hour === 9 || clock.hour === 15)) {
		const prod = staffProduction(state, farmacia);
		let made = Math.round(nextInt(state, 3, 5) * prod);
		if (ervanaria && ervanaria.isOpen && ervanaria.stock.ervas && ervanaria.stock.ervas.quantity >= 2) {
			const herbQty = Math.min(4, ervanaria.stock.ervas.quantity);
			const herbCost = Math.round(herbQty * ervanaria.stock.ervas.unitPrice * 100) / 100;
			if (farmacia.cash >= herbCost) {
				ervanaria.stock.ervas.quantity -= herbQty;
				farmacia.cash -= herbCost;
				farmacia.dailyExpenses += herbCost;
				ervanaria.cash = Math.round((ervanaria.cash + herbCost) * 100) / 100;
				ervanaria.dailyRevenue = Math.round((ervanaria.dailyRevenue + herbCost) * 100) / 100;
				recordCashFlow(state, herbCost);
				recordWheelFlow(state, "primario", "transformacao", "Ervas → Farmácia", herbCost, herbQty, "kg");
				made = Math.round((nextInt(state, 5, 8) + herbQty) * prod);
			}
		}
		farmacia.stock.medicamentos.quantity = clamp(farmacia.stock.medicamentos.quantity + made, 0, farmacia.stock.medicamentos.maxQuantity);
		if (saude && saude.isOpen && saude.stock.medicamentos && saude.stock.medicamentos.quantity < 25 && farmacia.stock.medicamentos.quantity >= 6) {
			const space = saude.stock.medicamentos.maxQuantity - saude.stock.medicamentos.quantity;
			const qty = Math.min(8, space, farmacia.stock.medicamentos.quantity);
			if (qty > 0) {
				const cost = Math.round(qty * farmacia.stock.medicamentos.unitPrice * 100) / 100;
				if (saude.cash >= cost) {
					farmacia.stock.medicamentos.quantity -= qty;
					saude.stock.medicamentos.quantity += qty;
					saude.cash -= cost;
					saude.dailyExpenses += cost;
					farmacia.cash = Math.round((farmacia.cash + cost) * 100) / 100;
					farmacia.dailyRevenue = Math.round((farmacia.dailyRevenue + cost) * 100) / 100;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "transformacao", sectorOfService(saude.type), "Medicamentos → Posto de Saúde", cost, qty, "un");
				}
			}
		}
	}
	const biomeId = state.villageProfile?.biome ?? state.config?.biome ?? "costa";
	const woodCap = biomeId === "floresta" ? 1.5 : biomeId === "montanha" ? .9 : biomeId === "planicie" ? .85 : 1;
	const stoneCap = biomeId === "montanha" ? 1.5 : biomeId === "planicie" ? 1.2 : biomeId === "floresta" ? .8 : 1;
	const ironCap = biomeId === "montanha" ? 1.5 : biomeId === "floresta" ? .95 : biomeId === "planicie" ? .9 : .85;
	const serraria = byId.get("srv_serraria");
	if (serraria && serraria.isOpen && serraria.stock.madeira && (clock.hour === 8 || clock.hour === 14)) {
		const made = Math.max(1, Math.round(nextInt(state, 4, 8) * woodCap * staffProduction(state, serraria)));
		serraria.stock.madeira.quantity = clamp(serraria.stock.madeira.quantity + made, 0, serraria.stock.madeira.maxQuantity);
	}
	const pedreira = byId.get("srv_pedreira");
	if (pedreira && pedreira.isOpen && pedreira.stock.pedra && (clock.hour === 8 || clock.hour === 14)) {
		const mined = Math.max(1, Math.round(nextInt(state, 4, 8) * stoneCap * staffProduction(state, pedreira)));
		pedreira.stock.pedra.quantity = clamp(pedreira.stock.pedra.quantity + mined, 0, pedreira.stock.pedra.maxQuantity);
	}
	const minaFerro = byId.get("srv_mina_ferro");
	if (minaFerro && minaFerro.isOpen && minaFerro.stock.ferro && (clock.hour === 8 || clock.hour === 14)) {
		const minedIron = Math.max(1, Math.round(nextInt(state, 4, 7) * ironCap * staffProduction(state, minaFerro)));
		minaFerro.stock.ferro.quantity = clamp(minaFerro.stock.ferro.quantity + minedIron, 0, minaFerro.stock.ferro.maxQuantity);
	}
	const serralharia = byId.get("srv_serralharia");
	if (serralharia && serralharia.isOpen && serralharia.stock.ferramentas) {
		if ((clock.hour === 9 || clock.hour === 15) && minaFerro && minaFerro.isOpen && minaFerro.stock.ferro && minaFerro.stock.ferro.quantity >= 2) {
			const ironQty = Math.min(4, minaFerro.stock.ferro.quantity);
			const ironCost = Math.round(ironQty * minaFerro.stock.ferro.unitPrice * 100) / 100;
			if (serralharia.cash >= ironCost) {
				minaFerro.stock.ferro.quantity -= ironQty;
				serralharia.cash -= ironCost;
				serralharia.dailyExpenses += ironCost;
				minaFerro.cash = Math.round((minaFerro.cash + ironCost) * 100) / 100;
				minaFerro.dailyRevenue = Math.round((minaFerro.dailyRevenue + ironCost) * 100) / 100;
				recordCashFlow(state, ironCost);
				recordWheelFlow(state, "primario", "transformacao", "Ferro → Serralharia", ironCost, ironQty, "kg");
				const forged = Math.max(1, Math.round(ironQty * 1.1 * staffProduction(state, serralharia)));
				serralharia.stock.ferramentas.quantity = clamp(serralharia.stock.ferramentas.quantity + forged, 0, serralharia.stock.ferramentas.maxQuantity);
			}
		}
		if (clock.hour === 16 && mercado && mercado.isOpen && serralharia.stock.ferramentas.quantity >= 1) {
			if (!mercado.stock.ferramentas) mercado.stock.ferramentas = {
				id: "ferramentas",
				name: "Ferramentas & Ferragens",
				quantity: 0,
				maxQuantity: 40,
				unitPrice: 20,
				restockCost: 14
			};
			const space = mercado.stock.ferramentas.maxQuantity - mercado.stock.ferramentas.quantity;
			const qty = Math.min(3, space, serralharia.stock.ferramentas.quantity);
			if (qty > 0) {
				const cost = Math.round(qty * serralharia.stock.ferramentas.unitPrice * 100) / 100;
				if (mercado.cash >= cost) {
					serralharia.stock.ferramentas.quantity -= qty;
					mercado.stock.ferramentas.quantity += qty;
					mercado.cash -= cost;
					mercado.dailyExpenses += cost;
					serralharia.cash = Math.round((serralharia.cash + cost) * 100) / 100;
					serralharia.dailyRevenue = Math.round((serralharia.dailyRevenue + cost) * 100) / 100;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "transformacao", "comercio", "Ferramentas → Mercado", cost, qty, "un");
				}
			}
		}
	}
	if (mercado && mercado.isOpen && mercado.stock.ferramentas && mercado.stock.ferramentas.quantity >= 1 && clock.hour === 17) {
		const sold = Math.min(2, mercado.stock.ferramentas.quantity);
		const rev = Math.round(sold * mercado.stock.ferramentas.unitPrice * 100) / 100;
		mercado.stock.ferramentas.quantity -= sold;
		mercado.cash = Math.round((mercado.cash + rev) * 100) / 100;
		mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100;
		recordCashFlow(state, rev);
		recordWheelFlow(state, "habitantes", "comercio", "Ferramentas (Mercado)", rev, sold, "un");
	}
	const construcao = byId.get("srv_construcao");
	const carpintaria = byId.get("srv_carpintaria");
	if (construcao && construcao.isOpen) {
		construcao.stock.madeira ??= {
			id: "madeira",
			name: "Madeira (Obras)",
			quantity: 8,
			maxQuantity: 60,
			unitPrice: 4,
			restockCost: 3.5
		};
		construcao.stock.pedra ??= {
			id: "pedra",
			name: "Pedra & Tijolo (Obras)",
			quantity: 8,
			maxQuantity: 60,
			unitPrice: 4.5,
			restockCost: 4
		};
		construcao.stock.ferro ??= {
			id: "ferro",
			name: "Ferro & Ferragens (Obras)",
			quantity: 6,
			maxQuantity: 50,
			unitPrice: 6,
			restockCost: 5
		};
		if (clock.hour === 8) {
			const needs = [
				{
					key: "madeira",
					sup: serraria,
					supKey: "madeira",
					label: "Madeira → Obras",
					sector: "primario"
				},
				{
					key: "pedra",
					sup: pedreira,
					supKey: "pedra",
					label: "Pedra → Obras",
					sector: "primario"
				},
				{
					key: "ferro",
					sup: minaFerro ?? serralharia,
					supKey: minaFerro ? "ferro" : "ferramentas",
					label: "Ferro → Obras",
					sector: minaFerro ? "primario" : "transformacao"
				}
			];
			for (const n of needs) {
				const target = construcao.stock[n.key];
				if (!target || target.quantity >= 25) continue;
				let supplied = false;
				if (n.sup && n.sup.isOpen && n.sup.stock[n.supKey] && n.sup.stock[n.supKey].quantity >= 2) {
					const item = n.sup.stock[n.supKey];
					const qty = Math.min(6, item.quantity, target.maxQuantity - target.quantity);
					const cost = Math.round(qty * Math.min(item.unitPrice, 6) * 100) / 100;
					if (qty > 0 && construcao.cash >= cost) {
						item.quantity -= qty;
						target.quantity = clamp(target.quantity + qty, 0, target.maxQuantity);
						construcao.cash -= cost;
						construcao.dailyExpenses += cost;
						n.sup.cash = Math.round((n.sup.cash + cost) * 100) / 100;
						n.sup.dailyRevenue = Math.round((n.sup.dailyRevenue + cost) * 100) / 100;
						recordCashFlow(state, cost);
						recordWheelFlow(state, n.sector, "transformacao", n.label, cost, qty, "un");
						supplied = true;
					}
				}
				if (!supplied && hasFlourSupply(state)) {
					const qty = Math.min(6, target.maxQuantity - target.quantity);
					const cost = Math.round(qty * target.restockCost * 100) / 100;
					if (qty > 0 && construcao.cash >= cost) {
						target.quantity = clamp(target.quantity + qty, 0, target.maxQuantity);
						construcao.cash -= cost;
						construcao.dailyExpenses += cost;
						recordCashFlow(state, cost);
					}
				}
			}
		}
		if (clock.hour === 14 && construcao.stock.madeira.quantity >= 1 && construcao.stock.pedra.quantity >= 1 && construcao.stock.ferro.quantity >= 1) {
			const prod = staffProduction(state, construcao);
			const houses = state.locations.filter((l) => l.type === "casa").length;
			construcao.stock.madeira.quantity -= 1;
			construcao.stock.pedra.quantity -= 1;
			construcao.stock.ferro.quantity -= 1;
			const revenue = Math.round((18 + houses * 2.5) * prod * 100) / 100;
			construcao.cash = Math.round((construcao.cash + revenue) * 100) / 100;
			construcao.dailyRevenue = Math.round((construcao.dailyRevenue + revenue) * 100) / 100;
			recordCashFlow(state, revenue);
			recordWheelFlow(state, "habitantes", "transformacao", "Manutenção & Obras", revenue, 3, "un");
		}
	}
	const tear = byId.get("srv_tear");
	if (tear && tear.isOpen && tear.stock.roupa_la) {
		if ((clock.hour === 9 || clock.hour === 15) && pecuaria && pecuaria.isOpen && pecuaria.stock.la && pecuaria.stock.la.quantity >= 2) {
			const woolQty = Math.min(4, pecuaria.stock.la.quantity);
			const woolCost = Math.round(woolQty * pecuaria.stock.la.unitPrice * 100) / 100;
			if (tear.cash >= woolCost) {
				pecuaria.stock.la.quantity -= woolQty;
				tear.cash -= woolCost;
				tear.dailyExpenses += woolCost;
				pecuaria.cash = Math.round((pecuaria.cash + woolCost) * 100) / 100;
				pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + woolCost) * 100) / 100;
				recordCashFlow(state, woolCost);
				recordWheelFlow(state, "primario", "transformacao", "Lã → Tear", woolCost, woolQty, "kg");
				const woven = Math.max(1, Math.round(woolQty * 1.2 * staffProduction(state, tear)));
				tear.stock.roupa_la.quantity = clamp(tear.stock.roupa_la.quantity + woven, 0, tear.stock.roupa_la.maxQuantity);
			}
		}
		if (clock.hour === 16 && mercado && mercado.isOpen && tear.stock.roupa_la.quantity >= 1) {
			if (!mercado.stock.roupa_la) mercado.stock.roupa_la = {
				id: "roupa_la",
				name: "Roupa de Lã",
				quantity: 0,
				maxQuantity: 45,
				unitPrice: 18,
				restockCost: 12
			};
			const space = mercado.stock.roupa_la.maxQuantity - mercado.stock.roupa_la.quantity;
			const qty = Math.min(4, space, tear.stock.roupa_la.quantity);
			if (qty > 0) {
				const cost = Math.round(qty * tear.stock.roupa_la.unitPrice * 100) / 100;
				if (mercado.cash >= cost) {
					tear.stock.roupa_la.quantity -= qty;
					mercado.stock.roupa_la.quantity += qty;
					mercado.cash -= cost;
					mercado.dailyExpenses += cost;
					tear.cash = Math.round((tear.cash + cost) * 100) / 100;
					tear.dailyRevenue = Math.round((tear.dailyRevenue + cost) * 100) / 100;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "transformacao", "comercio", "Roupa de Lã → Mercado", cost, qty, "un");
				}
			}
		}
	}
	if (mercado && mercado.isOpen && mercado.stock.roupa_la && mercado.stock.roupa_la.quantity >= 1 && clock.hour === 17) {
		const seasonDemand = clock.season === "inverno" ? 3 : clock.season === "outono" ? 2 : 1;
		const sold = Math.min(seasonDemand, mercado.stock.roupa_la.quantity);
		const rev = Math.round(sold * mercado.stock.roupa_la.unitPrice * 100) / 100;
		mercado.stock.roupa_la.quantity -= sold;
		mercado.cash = Math.round((mercado.cash + rev) * 100) / 100;
		mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100;
		recordCashFlow(state, rev);
		recordWheelFlow(state, "habitantes", "comercio", "Roupa de Lã (Mercado)", rev, sold, "un");
	}
	if (carpintaria && carpintaria.isOpen) {
		if (!carpintaria.stock.moveis) carpintaria.stock.moveis = {
			id: "moveis",
			name: "Móveis",
			quantity: 6,
			maxQuantity: 50,
			unitPrice: 28,
			restockCost: 8
		};
		if ((clock.hour === 9 || clock.hour === 15) && serraria && serraria.isOpen && serraria.stock.madeira && serraria.stock.madeira.quantity >= 2) {
			const woodQty = Math.min(4, serraria.stock.madeira.quantity);
			const woodCost = Math.round(woodQty * serraria.stock.madeira.unitPrice * 100) / 100;
			if (carpintaria.cash >= woodCost) {
				serraria.stock.madeira.quantity -= woodQty;
				carpintaria.cash -= woodCost;
				carpintaria.dailyExpenses += woodCost;
				serraria.cash = Math.round((serraria.cash + woodCost) * 100) / 100;
				serraria.dailyRevenue = Math.round((serraria.dailyRevenue + woodCost) * 100) / 100;
				recordCashFlow(state, woodCost);
				recordWheelFlow(state, "primario", "transformacao", "Madeira → Carpintaria", woodCost, woodQty, "un");
				const made = Math.max(1, Math.round(woodQty * .75 * staffProduction(state, carpintaria)));
				carpintaria.stock.moveis.quantity = clamp(carpintaria.stock.moveis.quantity + made, 0, carpintaria.stock.moveis.maxQuantity);
			}
		}
		if (clock.hour === 16 && mercado && mercado.isOpen && carpintaria.stock.moveis.quantity >= 1) {
			if (!mercado.stock.moveis) mercado.stock.moveis = {
				id: "moveis",
				name: "Móveis",
				quantity: 0,
				maxQuantity: 30,
				unitPrice: 34,
				restockCost: 24
			};
			const space = mercado.stock.moveis.maxQuantity - mercado.stock.moveis.quantity;
			const qty = Math.min(3, space, carpintaria.stock.moveis.quantity);
			if (qty > 0) {
				const cost = Math.round(qty * carpintaria.stock.moveis.unitPrice * 100) / 100;
				if (mercado.cash >= cost) {
					carpintaria.stock.moveis.quantity -= qty;
					mercado.stock.moveis.quantity += qty;
					mercado.cash -= cost;
					mercado.dailyExpenses += cost;
					carpintaria.cash = Math.round((carpintaria.cash + cost) * 100) / 100;
					carpintaria.dailyRevenue = Math.round((carpintaria.dailyRevenue + cost) * 100) / 100;
					recordCashFlow(state, cost);
					recordWheelFlow(state, "transformacao", "comercio", "Móveis → Mercado", cost, qty, "un");
				}
			}
		}
	}
	if (mercado && mercado.isOpen && mercado.stock.moveis && mercado.stock.moveis.quantity >= 1 && clock.hour === 17) {
		const sold = Math.min(2, mercado.stock.moveis.quantity);
		const rev = Math.round(sold * mercado.stock.moveis.unitPrice * 100) / 100;
		mercado.stock.moveis.quantity -= sold;
		mercado.cash = Math.round((mercado.cash + rev) * 100) / 100;
		mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100;
		recordCashFlow(state, rev);
		recordWheelFlow(state, "habitantes", "comercio", "Móveis (Mercado)", rev, sold, "un");
	}
	if (newDay) {
		if (saude && clock.weekday === 1 && saude.stock.medicamentos && saude.stock.medicamentos.quantity < 20 && saude.cash >= 40) {
			saude.stock.medicamentos.quantity = clamp(saude.stock.medicamentos.quantity + 25, 0, saude.stock.medicamentos.maxQuantity);
			saude.cash -= 40;
			saude.dailyExpenses += 40;
			recordUtilityExpense(state, saude, 40);
		}
		const igreja = byId.get("srv_igreja");
		if (igreja && clock.weekday === 0) igreja.cash += 65;
		if (cafe && !cafe.permanentlyClosed && touristsBonus > 1) {
			const touristSpend = nextInt(state, 20, 48);
			cafe.cash += touristSpend;
			cafe.dailyRevenue += touristSpend;
			recordCashFlow(state, touristSpend);
		}
		for (const r of state.residents) if (r.alive && !r.emigrated && r.age >= 65 && !r.workplaceServiceId) {
			r.money = Math.round((r.money + 24) * 100) / 100;
			recordCashFlow(state, 24);
		}
	}
	const servedThisHour = /* @__PURE__ */ new Map();
	const canServe = (srv) => {
		const staff = Math.max(1, getAvailableStaff(state, srv).length);
		const served = servedThisHour.get(srv.id) ?? 0;
		if (served >= hourlyThroughput(srv, staff)) return false;
		servedThisHour.set(srv.id, served + 1);
		return true;
	};
	for (const resident of state.residents) {
		if (!resident.alive || resident.emigrated) continue;
		if ((resident.statusIcon === "working" || resident.statusIcon === "fishing") && resident.workplaceServiceId) {
			const srv = byId.get(resident.workplaceServiceId);
			if (srv && srv.isOpen) {
				srv.payrollDue ??= {};
				if (srv.ownerId === resident.id) {
					const draw = [
						"agua",
						"luz",
						"centro_saude",
						"escola"
					].includes(srv.type) ? 2 : srv.cash > 8e3 ? 30 : srv.cash > 2500 ? 16 : srv.cash > 700 ? 9 : srv.cash > 260 ? 5.5 : 1.5;
					srv.payrollDue[resident.id] = Math.round(((srv.payrollDue[resident.id] ?? 0) + draw) * 100) / 100;
				} else if (srv.employeeIds.includes(resident.id)) {
					const wage = Math.min(Math.round(srv.hourlyWage * wageMultiplier(resident) * 100) / 100, [
						"agua",
						"luz",
						"centro_saude",
						"escola"
					].includes(srv.type) ? 3 : Number.POSITIVE_INFINITY);
					if (wage > 0) srv.payrollDue[resident.id] = Math.round(((srv.payrollDue[resident.id] ?? 0) + wage) * 100) / 100;
				}
				resident.workStreak += 1;
				practiceSkill(state, resident);
			}
		}
		if (resident.statusIcon === "eating" && resident.locationId === resident.homeId) {
			const foodKeys = [
				"mantimentos",
				"vegetais",
				"frutas",
				"leite",
				"ovos",
				"peixe"
			];
			const foodSource = services.find((s) => !s.permanentlyClosed && (s.type === "mercado" || s.type === "quinta" || s.type === "pecuaria") && foodKeys.some((k) => (s.stock[k]?.quantity ?? 0) > 0));
			if (foodSource) {
				const key = foodKeys.find((k) => (foodSource.stock[k]?.quantity ?? 0) > 0);
				const item = foodSource.stock[key];
				const price = Math.min(item.unitPrice, resident.money);
				if (price > 0) {
					resident.money -= price;
					foodSource.cash += price;
					foodSource.dailyRevenue += price;
					recordCashFlow(state, price);
					recordWheelFlow(state, "habitantes", sectorOfService(foodSource.type), "Consumo alimentar", price);
				}
				item.quantity = Math.max(0, item.quantity - 1);
				resident.needs.fome = clamp(resident.needs.fome + 26, 0, 100);
			}
			continue;
		}
		const hereSrv = services.find((s) => s.locationId === resident.locationId && s.isOpen);
		if (!hereSrv) continue;
		if (hereSrv.ownerId === resident.id || hereSrv.employeeIds.includes(resident.id)) continue;
		if (hereSrv.type === "padaria" && resident.statusIcon === "eating" && hereSrv.stock.pao && hereSrv.stock.pao.quantity > 0 && canServe(hereSrv)) {
			const price = hereSrv.stock.pao.unitPrice;
			if (resident.money >= price) {
				resident.money -= price;
				hereSrv.cash += price;
				hereSrv.dailyRevenue += price;
				hereSrv.stock.pao.quantity -= 1;
				resident.needs.fome = clamp(resident.needs.fome + 24, 0, 100);
				registerCustomer(hereSrv, resident.id);
				recordCashFlow(state, price);
				recordWheelFlow(state, "habitantes", sectorOfService(hereSrv.type), "Consumo local", price);
			}
		} else if (hereSrv.type === "cafe" && (resident.statusIcon === "eating" || resident.statusIcon === "socializing") && canServe(hereSrv)) {
			const item = resident.statusIcon === "eating" ? hereSrv.stock.refeicao : hereSrv.stock.cafe;
			if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
				resident.money -= item.unitPrice;
				hereSrv.cash += item.unitPrice;
				hereSrv.dailyRevenue += item.unitPrice;
				item.quantity -= 1;
				if (resident.statusIcon === "eating") resident.needs.fome = clamp(resident.needs.fome + 30, 0, 100);
				registerCustomer(hereSrv, resident.id);
				recordCashFlow(state, item.unitPrice);
				recordWheelFlow(state, "habitantes", sectorOfService(hereSrv.type), "Consumo local", item.unitPrice);
			}
		} else if (hereSrv.type === "mercado" && resident.locationId === "mercado" && canServe(hereSrv)) {
			const itemKey = [
				"mantimentos",
				"vegetais",
				"frutas",
				"leite",
				"ovos",
				"peixe"
			].find((k) => (hereSrv.stock[k]?.quantity ?? 0) > 0);
			const item = itemKey ? hereSrv.stock[itemKey] : void 0;
			if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
				resident.money -= item.unitPrice;
				hereSrv.cash += item.unitPrice;
				hereSrv.dailyRevenue += item.unitPrice;
				item.quantity -= 1;
				registerCustomer(hereSrv, resident.id);
				recordCashFlow(state, item.unitPrice);
				recordWheelFlow(state, "habitantes", sectorOfService(hereSrv.type), "Compras de alimentos", item.unitPrice);
			}
		} else if (hereSrv.type === "centro_saude" && resident.isSick && canServe(hereSrv)) {
			const fee = hereSrv.id === "srv_saude" ? 0 : Math.min(hereSrv.serviceFee, resident.money);
			resident.money -= fee;
			hereSrv.cash += fee;
			hereSrv.dailyRevenue += fee;
			if (hereSrv.stock.medicamentos && hereSrv.stock.medicamentos.quantity > 0) hereSrv.stock.medicamentos.quantity -= 1;
			resident.sicknessTicksLeft = Math.max(0, resident.sicknessTicksLeft - 14);
			resident.sicknessSeverity = Math.max(1, resident.sicknessSeverity - 1);
			resident.needs.saude = clamp(resident.needs.saude + 14, 0, 100);
			registerCustomer(hereSrv, resident.id);
			recordCashFlow(state, fee);
			addMemory(state, resident, {
				type: "doenca",
				summary: resident.gender === "F" ? "Fui consultada no Centro de Saúde e senti melhoras." : "Fui consultado no Centro de Saúde e senti melhoras.",
				importance: 5,
				valence: 3,
				locationId: "centro_saude"
			});
		} else if (hereSrv.type === "escola" && resident.age >= 6 && resident.age <= 18) {
			const students = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 6 && r.age <= 18).length;
			const teachers = Math.max(1, getAvailableStaff(state, hereSrv).length);
			const ratio = Math.min(1, teachers * 10 / Math.max(1, students));
			resident.educationLevel = clamp(resident.educationLevel + .6 * ratio, 0, 100);
			registerCustomer(hereSrv, resident.id);
		} else if (hereSrv.type === "autocarro" && resident.statusIcon === "traveling" && canServe(hereSrv)) {
			if (resident.money >= hereSrv.serviceFee) {
				resident.money -= hereSrv.serviceFee;
				hereSrv.cash += hereSrv.serviceFee;
				hereSrv.dailyRevenue += hereSrv.serviceFee;
				registerCustomer(hereSrv, resident.id);
				recordCashFlow(state, hereSrv.serviceFee);
			}
		}
	}
	for (const r of state.residents) r.money = Math.max(0, Math.round(r.money * 100) / 100);
	for (const s of state.services) {
		s.cash = Math.round(s.cash * 100) / 100;
		s.dailyRevenue = Math.round(s.dailyRevenue * 100) / 100;
		s.dailyExpenses = Math.round(s.dailyExpenses * 100) / 100;
	}
}
function registerCustomer(service, residentId) {
	if (!service.todayCustomerIds.includes(residentId)) service.todayCustomerIds.push(residentId);
	service.totalCustomers += 1;
}
/** A aldeia tem fornecimento de farinha (Quinta Agrícola local ou ligação exterior: autocarro, comboio, cais ou Entreposto)? */
function hasFlourSupply(state) {
	if (state.services.some((s) => s.id === "srv_quinta" && !s.permanentlyClosed)) return true;
	if (state.services.some((s) => s.id === "srv_autocarro" && !s.permanentlyClosed)) return true;
	return state.locations.some((l) => l.id === "paragem_autocarro" || l.type === "paragem_autocarro" || l.id === "estacao_comboio" || l.type === "estacao_comboio" || l.id === "cais" || l.type === "cais" || l.id === "entreposto");
}
// src/engine/evolution.ts
var NEW_HOUSE_NAMES = [
	"Casa do Mar",
	"Casa da Brisa",
	"Casa do Jardim",
	"Casa da Vela",
	"Casa da Oliveira",
	"Casa do Sol",
	"Casa da Serra",
	"Casa da Ribeira"
];
var ACCENT_COLORS = [
	"#2b6cb0",
	"#c05621",
	"#2f855a",
	"#b83227",
	"#8c5a32",
	"#3b6ea5"
];
/** Ofícios novos que um formando pode desbloquear e propor à Junta. */
var NEW_BUSINESSES = [
	{
		id: "srv_agua",
		name: "Rede de Água",
		locationId: "deposito_agua",
		type: "agua",
		fee: 20,
		area: "construcao",
		foundingOnly: true
	},
	{
		id: "srv_luz",
		name: "Rede de Eletricidade",
		locationId: "posto_luz",
		type: "luz",
		fee: 28,
		area: "tecnologia",
		foundingOnly: true
	},
	{
		id: "srv_saude",
		name: "Posto de Saúde",
		locationId: "centro_saude",
		type: "centro_saude",
		fee: 0,
		area: "saude",
		foundingOnly: true
	},
	{
		id: "srv_mercado",
		name: "Mercado da Aldeia",
		locationId: "mercado",
		type: "mercado",
		fee: 6.5,
		area: "comercio"
	},
	{
		id: "srv_padaria",
		name: "Padaria do Largo",
		locationId: "padaria",
		type: "padaria",
		fee: 2.5,
		area: "comercio"
	},
	{
		id: "srv_cafe",
		name: "Café da Praça",
		locationId: "cafe",
		type: "cafe",
		fee: 5.5,
		area: "turismo"
	},
	{
		id: "srv_escola",
		name: "Escola Básica",
		locationId: "escola",
		type: "escola",
		fee: 0,
		area: "educacao"
	},
	{
		id: "srv_igreja",
		name: "Igreja da Aldeia",
		locationId: "igreja",
		type: "igreja",
		fee: 0,
		area: "educacao"
	},
	{
		id: "srv_autocarro",
		name: "Autocarro para a Cidade",
		locationId: "paragem_autocarro",
		type: "autocarro",
		fee: 2.5,
		area: "transportes"
	},
	{
		id: "srv_grafica",
		name: "Oficina Gráfica",
		locationId: "oficina_grafica",
		type: "oficina_grafica",
		fee: 18,
		area: "artes_graficas"
	},
	{
		id: "srv_gelataria",
		name: "Gelataria da Praia",
		locationId: "praia",
		type: "cafe",
		fee: 3.5,
		area: "comercio"
	},
	{
		id: "srv_florista",
		name: "Florista da Praça",
		locationId: "praca",
		type: "mercado",
		fee: 6,
		area: "agricultura"
	},
	{
		id: "srv_livraria",
		name: "Livraria Atlântica",
		locationId: "oficina_grafica",
		type: "oficina_grafica",
		fee: 12,
		area: "artes_graficas"
	},
	{
		id: "srv_farmacia",
		name: "Farmácia da Aldeia",
		locationId: "centro_saude",
		type: "centro_saude",
		fee: 7,
		area: "saude"
	},
	{
		id: "srv_ervanaria",
		name: "Ervanária & Plantas Medicinais",
		locationId: "ervanaria",
		type: "quinta",
		fee: 5,
		area: "saude"
	},
	{
		id: "srv_creche",
		name: "Creche O Farolinho",
		locationId: "escola",
		type: "escola",
		fee: 5,
		area: "educacao"
	},
	{
		id: "srv_peixaria",
		name: "Peixaria do Cais",
		locationId: "cais",
		type: "mercado",
		fee: 8.5,
		area: "mar_pesca"
	},
	{
		id: "srv_bicicletas",
		name: "Oficina de Bicicletas",
		locationId: "paragem_autocarro",
		type: "autocarro",
		fee: 6,
		area: "transportes"
	},
	{
		id: "srv_carpintaria",
		name: "Carpintaria do Largo",
		locationId: "oficina_grafica",
		type: "oficina_grafica",
		fee: 14,
		area: "construcao"
	},
	{
		id: "srv_construcao",
		name: "Obras & Construção",
		locationId: "construcao",
		type: "oficina_grafica",
		fee: 16,
		area: "construcao"
	},
	{
		id: "srv_serraria",
		name: "Serraria Local",
		locationId: "serraria",
		type: "quinta",
		fee: 6,
		area: "construcao"
	},
	{
		id: "srv_pedreira",
		name: "Pedreira & Olaria",
		locationId: "pedreira",
		type: "quinta",
		fee: 6.5,
		area: "construcao"
	},
	{
		id: "srv_mina_ferro",
		name: "Prospeção de Ferro",
		locationId: "mina_ferro",
		type: "quinta",
		fee: 7,
		area: "construcao"
	},
	{
		id: "srv_serralharia",
		name: "Serralharia & Ferramentas",
		locationId: "serralharia",
		type: "oficina_grafica",
		fee: 15,
		area: "construcao"
	},
	{
		id: "srv_informatica",
		name: "Reparações & Informática",
		locationId: "oficina_grafica",
		type: "oficina_grafica",
		fee: 15,
		area: "tecnologia"
	},
	{
		id: "srv_pensao",
		name: "Pensão Maré Alta",
		locationId: "praia",
		type: "cafe",
		fee: 35,
		area: "turismo",
		lodgingRooms: 6
	},
	{
		id: "srv_horta",
		name: "Horta Comunitária & Mercearia",
		locationId: "praca",
		type: "mercado",
		fee: 5.5,
		area: "agricultura"
	},
	{
		id: "srv_quinta",
		name: "Quinta Agrícola",
		locationId: "quinta",
		type: "quinta",
		fee: 4.5,
		area: "agricultura"
	},
	{
		id: "srv_pecuaria",
		name: "Quinta Pecuária",
		locationId: "pecuaria",
		type: "pecuaria",
		fee: 5.5,
		area: "pecuaria"
	},
	{
		id: "srv_tear",
		name: "Oficina de Tear & Tecelagem",
		locationId: "tear",
		type: "oficina_grafica",
		fee: 12,
		area: "comercio"
	}
];
/** Regista evolução diária: estatísticas, expansão urbana, abertura e solvência de negócios */
function stepEvolution(state, newDay) {
	if (!newDay && state.statsHistory.length > 0) return;
	const dayKey = `${state.clock.year}-${state.clock.month}-${state.clock.day}`;
	if (state.lastStatsDayKey === dayKey && state.statsHistory.length > 0) return;
	state.lastStatsDayKey = dayKey;
	ensureAutoEntreposto(state);
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const pop = living.length;
	const avgWealth = pop > 0 ? living.reduce((a, r) => a + r.money, 0) / pop : 0;
	const avgHappiness = pop > 0 ? living.reduce((a, r) => a + (r.mood + 100) / 2, 0) / pop : 0;
	const avgHealth = pop > 0 ? living.reduce((a, r) => a + r.needs.saude, 0) / pop : 0;
	const openServices = state.services.filter((s) => !s.permanentlyClosed && s.isOpen).length;
	const sickCount = living.filter((r) => r.isSick).length;
	const houses = state.locations.filter((l) => l.type === "casa");
	const snap = {
		tick: state.clock.totalTicks,
		year: state.clock.year,
		month: state.clock.month,
		day: state.clock.day,
		label: `${String(state.clock.day).padStart(2, "0")}/${String(state.clock.month).padStart(2, "0")}/${String(state.clock.year).slice(-2)}`,
		population: pop,
		avgWealth: Math.round(avgWealth),
		avgHappiness: Math.round(avgHappiness),
		avgHealth: Math.round(avgHealth),
		openServices,
		totalCashCirculation: Math.round(state.todayCashCirculation),
		sickCount,
		housesCount: houses.length
	};
	state.statsHistory.push(snap);
	if (state.statsHistory.length > 2e3) {
		const first = state.statsHistory.slice(0, 2);
		const rest = state.statsHistory.slice(2).filter((_, i) => i % 2 === 0 || i > state.statsHistory.length - 400);
		state.statsHistory = [...first, ...rest];
	}
	state.todayCashCirculation = 0;
	const isFounding = Boolean(state.villageProfile?.founding);
	const totalCapacity = houses.reduce((acc, h) => acc + h.capacity, 0);
	if (!isFounding && (pop > totalCapacity * .7 || houses.some((h) => (h.residentIds?.length ?? 0) >= h.capacity))) {
		const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed);
		if (slot) buildNewHouse(state, slot);
	}
	if (!isFounding && pop >= 16 && avgWealth >= 950) {
		const nextBiz = nextBusinessAvailable(state);
		const founder = living.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 600);
		if (nextBiz && founder) openNextBusiness(state, founder);
	}
	for (const s of state.services) {
		if (s.permanentlyClosed || [
			"escola",
			"centro_saude",
			"igreja",
			"agua",
			"luz"
		].includes(s.type)) continue;
		if (s.cash <= 0 && s.dailyRevenue === 0) s.insolvencyDays += 1;
		else s.insolvencyDays = Math.max(0, s.insolvencyDays - 1);
		if (s.insolvencyDays >= 45 && !s.ownerId) closeAndListForSale(state, s, `Após ${s.insolvencyDays} dias de insolvência sem cliente nem responsável, ${s.name} encerrou.`);
	}
}
function buildNewHouse(state, slot) {
	const maxHouse = state.locations.reduce((max, l) => {
		const m = /^casa_(\d+)$/.exec(l.id);
		return m ? Math.max(max, Number(m[1])) : max;
	}, 0);
	state.counters.house = Math.max(state.counters.house ?? 0, maxHouse) + 1;
	const id = `casa_${state.counters.house}`;
	const takenNames = new Set(state.locations.map((l) => l.name));
	const name = NEW_HOUSE_NAMES.find((n) => !takenNames.has(n)) ?? `Casa Nova ${state.counters.house}`;
	const loc = {
		id,
		name,
		type: "casa",
		x: slot.x,
		y: slot.y,
		w: 4,
		h: 4,
		doorX: slot.doorX,
		doorY: slot.doorY,
		capacity: 5,
		residentIds: [],
		facadeColor: "#f7f3eb",
		accentColor: pickOne(state, ACCENT_COLORS),
		builtYear: state.clock.year,
		isOutdoor: false,
		description: `Moradia construída em ${state.clock.year} para acompanhar o crescimento de ${state.villageName}.`
	};
	state.locations.push(loc);
	slot.connectTo;
	state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
	const candidate = state.residents.find((r) => {
		if (!r.alive || r.emigrated || r.age < 22) return false;
		const oldHome = state.locations.find((l) => l.id === r.homeId);
		return Boolean(oldHome && (oldHome.residentIds?.length ?? 0) >= 3);
	});
	if (candidate) {
		const oldHome = state.locations.find((l) => l.id === candidate.homeId);
		if (oldHome?.residentIds) oldHome.residentIds = oldHome.residentIds.filter((rid) => rid !== candidate.id);
		candidate.homeId = id;
		loc.residentIds.push(candidate.id);
		if (candidate.partnerId) {
			const partner = state.residents.find((p) => p.id === candidate.partnerId && p.alive);
			if (partner) {
				const pOld = state.locations.find((l) => l.id === partner.homeId);
				if (pOld?.residentIds) pOld.residentIds = pOld.residentIds.filter((rid) => rid !== partner.id);
				partner.homeId = id;
				loc.residentIds.push(partner.id);
			}
		}
	}
	addDiaryEntry(state, {
		category: "evolucao",
		title: `Nova moradia construída: ${name}`,
		text: `Com o crescimento de ${state.villageName}, foi erguida a ${name} em ${state.clock.year}.`,
		locationId: id,
		isMilestone: true
	});
}
var APARTMENT_COST = 1800;
var APARTMENT_NAMES = [
	"Edifício Horizonte",
	"Edifício das Camélias",
	"Edifício Atlântico",
	"Edifício da Praça",
	"Edifício do Largo",
	"Edifício Maré Alta"
];
/** Casa candidata a demolição quando já não há terreno para moradias:
*  a moradia mais antiga (desempate: menos moradores), nunca um prédio
*  já existente. Null se todas as habitações já forem apartamentos. */
function apartmentCandidate(state) {
	const seed = state.villageProfile?.layoutSeed;
	if (seed !== void 0) {
		const tip = findFreeApartmentTip(state.locations, seed);
		if (!tip) return null;
		return {
			id: tip.id,
			name: tip.id.endsWith("_norte") ? "lote da ponta norte" : "lote da ponta sul",
			type: "casa",
			x: tip.x,
			y: tip.y,
			w: tip.w,
			h: tip.h,
			doorX: tip.doorX,
			doorY: tip.doorY,
			capacity: 0,
			residentIds: [],
			isOutdoor: false,
			description: "Lote reservado a apartamentos numa ponta da aldeia, para não tapar as vistas."
		};
	}
	const houses = state.locations.filter((l) => l.type === "casa" && l.housingKind !== "apartamentos");
	if (houses.length === 0) return null;
	return [...houses].sort((a, b) => (a.builtYear ?? 9999) - (b.builtYear ?? 9999) || (a.residentIds?.length ?? 0) - (b.residentIds?.length ?? 0) || a.id.localeCompare(b.id))[0];
}
/** Demole a moradia antiga e ergue um prédio de apartamentos no mesmo
*  lote. O id, a posição, os caminhos e os moradores mantêm-se: quem lá
*  vivia é realojado numa fração do prédio, sem perder casa nem história
*  (nome antigo e ano ficam registados na descrição e no diário).
*  Regra dura: só com TODOS os lotes de habitação esgotados — havendo
*  um lote livre, constrói-se moradia nova, nunca se demole. */
function buildApartments(state, targetId) {
	if (!housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed)) return null;
	const seed = state.villageProfile?.layoutSeed;
	if (seed !== void 0) {
		const tip = findFreeApartmentTip(state.locations, seed);
		if (!tip || targetId !== tip.id && !targetId.startsWith("lote_apartamentos")) return null;
		const ponta = tip.id.endsWith("_norte") ? "ponta norte" : "ponta sul";
		const taken = new Set(state.locations.map((l) => l.name));
		const name = APARTMENT_NAMES.find((n) => !taken.has(n)) ?? `Edifício ${state.locations.filter((l) => l.housingKind === "apartamentos").length + 1}`;
		const loc = {
			id: `predio_${state.locations.filter((l) => l.housingKind === "apartamentos").length + 1}`,
			name,
			type: "casa",
			x: tip.x,
			y: tip.y,
			w: tip.w,
			h: tip.h,
			doorX: tip.doorX,
			doorY: tip.doorY,
			capacity: 20,
			residentIds: [],
			housingKind: "apartamentos",
			floors: 4,
			units: 4,
			apartmentYear: state.clock.year,
			builtYear: state.clock.year,
			facadeColor: "#f7f3eb",
			accentColor: "#b7791f",
			isOutdoor: false,
			description: `Prédio de 4 pisos e 4 frações na ${ponta} da aldeia, erguido em ${state.clock.year} quando os lotes de habitação se esgotaram — nas pontas, para não tapar as vistas do centro nem do mar.`
		};
		state.locations.push(loc);
		state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
		addDiaryEntry(state, {
			category: "evolucao",
			title: `Apartamentos inaugurados: ${name}`,
			text: `Com os lotes de habitação todos esgotados, a aldeia cresceu em altura na ${ponta}: nasceu o ${name}, com 4 pisos e 4 frações para vários agregados, sem demolir casa nenhuma nem tapar as vistas.`,
			locationId: loc.id,
			residentIds: [],
			isMilestone: true
		});
		return {
			location: loc,
			oldName: `lote da ${ponta}`,
			residentIds: [],
			capacityBefore: 0,
			capacityAfter: loc.capacity
		};
	}
	const loc = state.locations.find((l) => l.id === targetId && l.type === "casa");
	if (!loc || loc.housingKind === "apartamentos") return null;
	const oldName = loc.name;
	const capacityBefore = loc.capacity;
	const residentIds = [...loc.residentIds ?? []];
	const taken = new Set(state.locations.map((l) => l.name));
	const name = APARTMENT_NAMES.find((n) => !taken.has(n)) ?? `Edifício ${state.locations.filter((l) => l.housingKind === "apartamentos").length + 1}`;
	loc.name = name;
	loc.housingKind = "apartamentos";
	loc.floors = 4;
	loc.units = 4;
	loc.apartmentYear = state.clock.year;
	loc.replacedHouseName = oldName;
	loc.capacity = Math.max(20, capacityBefore + 12);
	loc.description = `Prédio de 4 pisos e 4 frações, erguido em ${state.clock.year} no lote da antiga ${oldName}${loc.builtYear ? ` (construída em ${loc.builtYear})` : ""}. Com os lotes destinados a habitação todos esgotados, a aldeia cresceu em altura: vários agregados partilham o mesmo edifício e os antigos moradores foram realojados aqui.`;
	addDiaryEntry(state, {
		category: "evolucao",
		title: `Apartamentos inaugurados: ${name}`,
		text: `Com os lotes de habitação todos esgotados, a antiga ${oldName} foi demolida e no seu lugar nasceu o ${name}: 4 pisos, 4 frações para vários agregados. Os moradores da casa antiga foram realojados no prédio, e o nome ${oldName} fica na história do lugar.`,
		locationId: loc.id,
		residentIds,
		isMilestone: true
	});
	return {
		location: loc,
		oldName,
		residentIds,
		capacityBefore,
		capacityAfter: loc.capacity
	};
}
var VOCATIONS = [
	"turistica",
	"agricola",
	"artesanal",
	"comercial",
	"familiar"
];
function villageVocationOf(state) {
	return VOCATIONS[Math.abs(Math.floor(state.villageProfile?.layoutSeed ?? state.seed ?? 0)) % VOCATIONS.length];
}
function biomeAdaptedBusiness(biz, biome) {
	if (biome === "costa") return biz;
	if (biz.id === "srv_gelataria") return {
		...biz,
		name: "Gelataria do Largo",
		locationId: "praca"
	};
	if (biz.id === "srv_peixaria") {
		const name = biome === "montanha" ? "Queijaria da Serra" : biome === "planicie" ? "Mercearia do Campo" : "Produtos do Bosque";
		return {
			...biz,
			name,
			locationId: "mercado"
		};
	}
	if (biz.id === "srv_pensao") {
		const name = biome === "montanha" ? "Estalagem da Serra" : biome === "planicie" ? "Hospedaria do Campo" : "Refúgio da Floresta";
		return {
			...biz,
			name,
			locationId: "praca"
		};
	}
	if (biz.id === "srv_livraria") return {
		...biz,
		name: "Livraria da Aldeia"
	};
	if (biz.id === "srv_creche") return {
		...biz,
		name: "Creche da Aldeia"
	};
	return biz;
}
var BIOME_AFFINITY = {
	costa: {
		srv_peixaria: 28,
		srv_pensao: 22,
		srv_gelataria: 18,
		srv_cafe: 16,
		srv_mercado: 12
	},
	montanha: {
		srv_carpintaria: 26,
		srv_pensao: 22,
		srv_autocarro: 18,
		srv_farmacia: 16,
		srv_pecuaria: 24,
		srv_peixaria: 14
	},
	planicie: {
		srv_quinta: 30,
		srv_horta: 28,
		srv_pecuaria: 26,
		srv_padaria: 22,
		srv_mercado: 20,
		srv_florista: 16,
		srv_peixaria: 12
	},
	floresta: {
		srv_carpintaria: 28,
		srv_bicicletas: 20,
		srv_quinta: 20,
		srv_horta: 18,
		srv_pecuaria: 18,
		srv_grafica: 16,
		srv_peixaria: 14
	}
};
var VOCATION_AFFINITY = {
	turistica: {
		srv_pensao: 24,
		srv_cafe: 18,
		srv_gelataria: 16,
		srv_florista: 12,
		srv_autocarro: 10
	},
	agricola: {
		srv_quinta: 30,
		srv_pecuaria: 26,
		srv_horta: 24,
		srv_padaria: 18,
		srv_florista: 14,
		srv_mercado: 14,
		srv_peixaria: 10
	},
	artesanal: {
		srv_carpintaria: 24,
		srv_grafica: 18,
		srv_livraria: 14,
		srv_informatica: 12,
		srv_bicicletas: 10
	},
	comercial: {
		srv_mercado: 24,
		srv_padaria: 16,
		srv_cafe: 14,
		srv_autocarro: 14,
		srv_farmacia: 10
	},
	familiar: {
		srv_escola: 24,
		srv_creche: 22,
		srv_farmacia: 16,
		srv_padaria: 14,
		srv_igreja: 12
	}
};
function stableTieBreaker(seed, id) {
	let h = seed >>> 0;
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x9e3779b1) >>> 0;
	return h % 100 / 20;
}
/** Candidate businesses ordered by biome, village vocation, and live resident needs. */
function prioritizedBusinessesFor(state, area) {
	const biome = state.config.biome ?? state.villageProfile?.biome ?? "costa";
	const vocation = villageVocationOf(state);
	const seed = Math.abs(Math.floor(state.villageProfile?.layoutSeed ?? state.seed ?? 0));
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const hasChildren = living.some((r) => r.age < 15);
	const avgHealth = living.length > 0 ? living.reduce((acc, r) => acc + r.needs.saude, 0) / living.length : 100;
	const hasSick = living.some((r) => r.isSick) || avgHealth < 65;
	const hasVisitors = state.visitors.length > 0;
	const avgMood = living.length > 0 ? living.reduce((acc, r) => acc + r.mood, 0) / living.length : 0;
	const problems = state.villageProblems?.length ? state.villageProblems : detectVillageProblems(state);
	const hasLodgingUrgent = problems.some((p) => p.kind === "alojamento" && p.severity >= 2);
	const needsPharmacy = problems.some((p) => p.id === "prob_servico_em_falta_farmacia");
	const needsDaycare = problems.some((p) => p.id === "prob_servico_em_falta_creche");
	const highUnemployment = problems.some((p) => p.kind === "desemprego" && p.severity >= 2);
	const candidates = NEW_BUSINESSES.filter((b) => !b.foundingOnly && (!area || b.area === area) && !state.services.some((s) => s.id === b.id));
	const scoreOf = (b) => {
		let score = (BIOME_AFFINITY[biome]?.[b.id] ?? 0) + (VOCATION_AFFINITY[vocation]?.[b.id] ?? 0);
		if (hasChildren && (b.id === "srv_escola" || b.id === "srv_creche")) score += 30;
		if (hasSick && b.id === "srv_farmacia") score += 25;
		if (hasVisitors && (b.id === "srv_pensao" || b.id === "srv_cafe")) score += 20;
		if (avgMood < 10 && (b.id === "srv_cafe" || b.id === "srv_florista" || b.id === "srv_livraria")) score += 15;
		if (hasLodgingUrgent && b.id === "srv_pensao") score += 45;
		if (needsPharmacy && b.id === "srv_farmacia") score += 45;
		if (needsDaycare && b.id === "srv_creche") score += 45;
		if (highUnemployment && [
			"srv_mercado",
			"srv_padaria",
			"srv_cafe",
			"srv_carpintaria",
			"srv_horta",
			"srv_grafica"
		].includes(b.id)) score += 15;
		score += stableTieBreaker(seed, b.id);
		return score;
	};
	return candidates.map((b) => ({
		b,
		score: scoreOf(b)
	})).sort((a, b) => b.score - a.score).map(({ b }) => biomeAdaptedBusiness(b, biome));
}
/** Próximo negócio ainda por abrir (para pedidos ao Governo Local). */
function nextBusinessAvailable(state, area) {
	return prioritizedBusinessesFor(state, area)[0] ?? null;
}
/** Abre o próximo negócio local com o fundador indicado. Devolve o serviço ou null. */
function openNextBusiness(state, founder, businessId) {
	const biome = state.config.biome ?? state.villageProfile?.biome ?? "costa";
	const rawBiz = businessId ? NEW_BUSINESSES.find((b) => b.id === businessId && !state.services.some((s) => s.id === b.id)) ?? null : null;
	const nextBiz = rawBiz ? biomeAdaptedBusiness(rawBiz, biome) : nextBusinessAvailable(state);
	if (!nextBiz) return null;
	const founderResident = state.residents.find((r) => r.id === founder.id);
	if (founderResident && (!founderResident.alive || founderResident.emigrated)) return null;
	if (state.services.some((sv) => sv.ownerId === founder.id && !sv.permanentlyClosed)) return null;
	for (const sv of state.services) sv.employeeIds = sv.employeeIds.filter((id) => id !== founder.id);
	if (!state.locations.some((l) => l.id === nextBiz.locationId)) {
		const template = createInitialLocations(state.villageProfile?.layoutSeed, state.config.biome ?? "costa").locations.find((l) => l.id === nextBiz.locationId) ?? createInfrastructureLocations(state.villageProfile?.layoutSeed).find((l) => l.id === nextBiz.locationId);
		if (template) {
			if (state.locations.some((l) => template.x - 1 < l.x + l.w && template.x + template.w + 1 > l.x && template.y - 1 < l.y + l.h && template.y + template.h + 1 > l.y)) {
				const plot = findFreePlot(state.locations, template.w, template.h, state.villageProfile?.layoutSeed, {
					x: template.x,
					y: template.y
				}, state.edges);
				if (plot) {
					template.x = plot.x;
					template.y = plot.y;
					template.doorX = plot.doorX;
					template.doorY = plot.doorY;
				}
			}
			template.name = nextBiz.name;
			template.builtYear = state.clock.year;
			state.locations.push(template);
			state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
		} else if (nextBiz.locationId === "quinta" || nextBiz.locationId === "pecuaria") {
			const plot = findFreePlot(state.locations, 7, 5, state.villageProfile?.layoutSeed, void 0, state.edges) ?? findFreePlot(state.locations, 5, 4, state.villageProfile?.layoutSeed, void 0, state.edges) ?? {
				x: nextBiz.locationId === "quinta" ? 3 : 10,
				y: 20,
				doorX: nextBiz.locationId === "quinta" ? 6 : 13,
				doorY: 25
			};
			const isQuinta = nextBiz.locationId === "quinta";
			state.locations.push({
				id: nextBiz.locationId,
				name: nextBiz.name,
				type: isQuinta ? "quinta" : "pecuaria",
				x: plot.x,
				y: plot.y,
				w: 7,
				h: 5,
				doorX: plot.doorX,
				doorY: plot.doorY,
				capacity: 8,
				facadeColor: isQuinta ? "#e8dfc8" : "#e6dccf",
				accentColor: isQuinta ? "#3f7d3a" : "#8c5a32",
				builtYear: state.clock.year,
				isOutdoor: true,
				description: isQuinta ? "Quinta agrícola dedicada ao cultivo de cereais, vegetais e frutas frescas para a aldeia." : "Quinta pecuária com vacas, ovelhas e galinhas, produtora de leite, lã e ovos frescos."
			});
			state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
		} else if ([
			"ervanaria",
			"serraria",
			"pedreira",
			"mina_ferro",
			"serralharia",
			"tear",
			"construcao"
		].includes(nextBiz.locationId)) {
			const plot = findFreePlot(state.locations, 4, 3, state.villageProfile?.layoutSeed, void 0, state.edges);
			if (plot) {
				state.locations.push({
					id: nextBiz.locationId,
					name: nextBiz.name,
					type: "oficina_grafica",
					x: plot.x,
					y: plot.y,
					w: 4,
					h: 3,
					doorX: plot.doorX,
					doorY: plot.doorY,
					capacity: 6,
					facadeColor: "#e8e2d5",
					accentColor: {
						ervanaria: "#2f855a",
						serraria: "#8c5a32",
						pedreira: "#64748b",
						mina_ferro: "#475569",
						serralharia: "#b45309",
						tear: "#9333ea",
						construcao: "#d97706"
					}[nextBiz.locationId] ?? "#64748b",
					builtYear: state.clock.year,
					isOutdoor: nextBiz.locationId === "serraria" || nextBiz.locationId === "pedreira" || nextBiz.locationId === "mina_ferro",
					description: `${nextBiz.name} da aldeia.`
				});
				state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
			}
		}
	}
	const flourAvailable = hasFlourSupply(state);
	const stockByType = {
		padaria: {
			farinha: {
				id: "farinha",
				name: "Farinha (kg)",
				quantity: flourAvailable ? 40 : 0,
				maxQuantity: 80,
				unitPrice: 1.5,
				restockCost: 1.1
			},
			pao: {
				id: "pao",
				name: "Pão & Broa",
				quantity: 36,
				maxQuantity: 70,
				unitPrice: 2.5,
				restockCost: .7
			}
		},
		cafe: {
			cafe: {
				id: "cafe",
				name: "Café & Bebidas",
				quantity: 60,
				maxQuantity: 100,
				unitPrice: 2,
				restockCost: .6
			},
			refeicao: {
				id: "refeicao",
				name: "Refeições",
				quantity: 28,
				maxQuantity: 55,
				unitPrice: 7.5,
				restockCost: 3
			}
		},
		mercado: {
			farinha: {
				id: "farinha",
				name: "Farinha (kg)",
				quantity: flourAvailable ? 45 : 0,
				maxQuantity: 100,
				unitPrice: 1.4,
				restockCost: .85
			},
			mantimentos: {
				id: "mantimentos",
				name: "Fruta & Mercearia",
				quantity: 50,
				maxQuantity: 100,
				unitPrice: 6,
				restockCost: 3.2
			}
		},
		centro_saude: { medicamentos: {
			id: "medicamentos",
			name: "Medicamentos",
			quantity: 40,
			maxQuantity: 80,
			unitPrice: 4.5,
			restockCost: 2
		} },
		escola: { material: {
			id: "material",
			name: "Material Escolar",
			quantity: 35,
			maxQuantity: 60,
			unitPrice: 0,
			restockCost: 1.5
		} },
		oficina_grafica: { papel: {
			id: "papel",
			name: "Papel & Tinta",
			quantity: 55,
			maxQuantity: 100,
			unitPrice: 12,
			restockCost: 3.5
		} },
		igreja: {},
		agua: { agua: {
			id: "agua",
			name: "Água potável",
			quantity: 80,
			maxQuantity: 120,
			unitPrice: 2,
			restockCost: .5
		} },
		luz: { energia: {
			id: "energia",
			name: "Energia elétrica",
			quantity: 80,
			maxQuantity: 120,
			unitPrice: 2.5,
			restockCost: .7
		} },
		quinta: {
			cereais: {
				id: "cereais",
				name: "Cereais (kg)",
				quantity: 35,
				maxQuantity: 90,
				unitPrice: 1.4,
				restockCost: .4
			},
			vegetais: {
				id: "vegetais",
				name: "Vegetais (kg)",
				quantity: 30,
				maxQuantity: 80,
				unitPrice: 2.2,
				restockCost: .6
			},
			frutas: {
				id: "frutas",
				name: "Frutas (kg)",
				quantity: 25,
				maxQuantity: 70,
				unitPrice: 2.8,
				restockCost: .7
			}
		},
		pecuaria: {
			leite: {
				id: "leite",
				name: "Leite (L)",
				quantity: 30,
				maxQuantity: 80,
				unitPrice: 1.6,
				restockCost: .5
			},
			la: {
				id: "la",
				name: "Lã (kg)",
				quantity: 18,
				maxQuantity: 50,
				unitPrice: 5.5,
				restockCost: 1.5
			},
			ovos: {
				id: "ovos",
				name: "Ovos (dz)",
				quantity: 28,
				maxQuantity: 75,
				unitPrice: 2.4,
				restockCost: .6
			}
		}
	};
	const service = {
		id: nextBiz.id,
		name: nextBiz.name,
		type: nextBiz.type,
		locationId: nextBiz.locationId,
		ownerId: founder.id,
		employeeIds: [],
		openHour: 9,
		closeHour: 19,
		openDays: [
			1,
			2,
			3,
			4,
			5,
			6
		],
		isOpen: true,
		closedReason: null,
		stock: nextBiz.id === "srv_ervanaria" ? { ervas: {
			id: "ervas",
			name: "Ervas Medicinais (kg)",
			quantity: 30,
			maxQuantity: 80,
			unitPrice: 2.2,
			restockCost: .5
		} } : nextBiz.id === "srv_serraria" ? { madeira: {
			id: "madeira",
			name: "Madeira (un)",
			quantity: 30,
			maxQuantity: 90,
			unitPrice: 3.5,
			restockCost: .6
		} } : nextBiz.id === "srv_pedreira" ? { pedra: {
			id: "pedra",
			name: "Pedra & Tijolo (un)",
			quantity: 30,
			maxQuantity: 90,
			unitPrice: 4,
			restockCost: .7
		} } : nextBiz.id === "srv_mina_ferro" ? { ferro: {
			id: "ferro",
			name: "Minério de Ferro (kg)",
			quantity: 25,
			maxQuantity: 85,
			unitPrice: 4.5,
			restockCost: .8
		} } : nextBiz.id === "srv_serralharia" ? { ferramentas: {
			id: "ferramentas",
			name: "Ferramentas & Ferragens",
			quantity: 14,
			maxQuantity: 60,
			unitPrice: 16,
			restockCost: 5
		} } : nextBiz.id === "srv_tear" ? { roupa_la: {
			id: "roupa_la",
			name: "Roupa de Lã",
			quantity: 12,
			maxQuantity: 60,
			unitPrice: 14,
			restockCost: 4
		} } : nextBiz.id === "srv_carpintaria" ? { moveis: {
			id: "moveis",
			name: "Móveis",
			quantity: 10,
			maxQuantity: 50,
			unitPrice: 28,
			restockCost: 8
		} } : nextBiz.id === "srv_construcao" ? {
			madeira: {
				id: "madeira",
				name: "Madeira (Obras)",
				quantity: 10,
				maxQuantity: 60,
				unitPrice: 4,
				restockCost: 3.5
			},
			pedra: {
				id: "pedra",
				name: "Pedra & Tijolo (Obras)",
				quantity: 10,
				maxQuantity: 60,
				unitPrice: 4.5,
				restockCost: 4
			},
			ferro: {
				id: "ferro",
				name: "Ferro & Ferragens (Obras)",
				quantity: 8,
				maxQuantity: 50,
				unitPrice: 6,
				restockCost: 5
			}
		} : stockByType[nextBiz.type] ?? { produtos: {
			id: "produtos",
			name: "Produtos",
			quantity: 25,
			maxQuantity: 60,
			unitPrice: nextBiz.fee,
			restockCost: nextBiz.fee * .45
		} },
		cash: 900,
		hourlyWage: 7,
		serviceFee: nextBiz.fee,
		dailyRevenue: 0,
		dailyExpenses: 0,
		todayCustomerIds: [],
		totalCustomers: 0,
		insolvencyDays: 0,
		permanentlyClosed: false,
		...nextBiz.lodgingRooms ? { lodgingRooms: nextBiz.lodgingRooms } : {}
	};
	state.services.push(service);
	founder.workplaceServiceId = nextBiz.id;
	founder.profession = nextBiz.type === "escola" ? founder.gender === "F" ? "Professora" : "Professor" : nextBiz.id === "srv_farmacia" ? founder.gender === "F" ? "Farmacêutica" : "Farmacêutico" : nextBiz.id === "srv_ervanaria" ? "Herbalista" : nextBiz.id === "srv_serraria" ? founder.gender === "F" ? "Serradora" : "Serrador" : nextBiz.id === "srv_pedreira" ? founder.gender === "F" ? "Canteira" : "Canteiro" : nextBiz.id === "srv_mina_ferro" ? founder.gender === "F" ? "Mineira" : "Mineiro" : nextBiz.id === "srv_serralharia" ? founder.gender === "F" ? "Serralheira" : "Serralheiro" : nextBiz.id === "srv_tear" ? founder.gender === "F" ? "Tecelã" : "Tecelão" : nextBiz.id === "srv_carpintaria" ? founder.gender === "F" ? "Carpinteira" : "Carpinteiro" : nextBiz.id === "srv_construcao" ? founder.gender === "F" ? "Construtora" : "Construtor" : nextBiz.type === "centro_saude" ? founder.gender === "F" ? "Médica" : "Médico" : nextBiz.type === "igreja" ? "Responsável pela igreja" : nextBiz.type === "agua" ? founder.gender === "F" ? "Técnica de Águas" : "Técnico de Águas" : nextBiz.type === "luz" ? founder.gender === "F" ? "Eletricista" : "Eletricista" : nextBiz.type === "quinta" ? founder.gender === "F" ? "Agricultora" : "Agricultor" : nextBiz.type === "pecuaria" ? founder.gender === "F" ? "Criadora de animais" : "Criador de animais" : `${founder.gender === "F" ? "Dona" : "Dono"} (${nextBiz.name})`;
	addDiaryEntry(state, {
		category: "evolucao",
		title: `Novo negócio: abriu ${nextBiz.name}!`,
		text: `${founder.name} inaugurou ${nextBiz.name} para acompanhar o crescimento de ${state.villageName}.`,
		residentIds: [founder.id],
		locationId: nextBiz.locationId,
		isMilestone: true
	});
	return service;
}
function ensureEntrepostoBuilding(state, managerId) {
	let loc = state.locations.find((l) => l.id === "entreposto");
	let created = false;
	if (!loc) {
		const plot = findFreePlot(state.locations, 5, 4, state.villageProfile?.layoutSeed);
		if (!plot) return null;
		loc = {
			id: "entreposto",
			name: `Entreposto de ${state.villageName}`,
			type: "mercado",
			x: plot.x,
			y: plot.y,
			w: 5,
			h: 4,
			doorX: plot.doorX,
			doorY: plot.doorY,
			capacity: 12,
			facadeColor: "#efe7d6",
			accentColor: "#b7791f",
			builtYear: state.clock.year,
			isOutdoor: false,
			description: `Entreposto comercial inter-aldeias inaugurado em ${state.clock.year}, ponto de carga e descarga de mercadorias com aldeias vizinhas.`
		};
		state.locations.push(loc);
		state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
		addDiaryEntry(state, {
			category: "evolucao",
			title: `Entreposto inaugurado: ${loc.name}`,
			text: `Nasceu o ${loc.name}, novo edifício dedicado às trocas comerciais com aldeias vizinhas.`,
			locationId: loc.id,
			residentIds: [managerId],
			isMilestone: true
		});
		created = true;
	}
	const existingService = state.services.find((s) => s.id === "srv_entreposto");
	if (existingService) {
		existingService.ownerId = managerId;
		existingService.isOpen = true;
		existingService.closedReason = null;
		existingService.permanentlyClosed = false;
	} else state.services.push({
		id: "srv_entreposto",
		name: loc.name,
		type: "mercado",
		locationId: "entreposto",
		ownerId: managerId,
		employeeIds: [],
		openHour: 8,
		closeHour: 19,
		openDays: [
			1,
			2,
			3,
			4,
			5,
			6
		],
		isOpen: true,
		closedReason: null,
		stock: {},
		cash: 250,
		hourlyWage: 7,
		serviceFee: 0,
		dailyRevenue: 0,
		dailyExpenses: 0,
		todayCustomerIds: [],
		totalCustomers: 0,
		insolvencyDays: 0,
		permanentlyClosed: false
	});
	const mgr = state.residents.find((r) => r.id === managerId);
	if (mgr) {
		mgr.workplaceServiceId = "srv_entreposto";
		mgr.profession = mgr.gender === "F" ? "Gestora do Entreposto" : "Gestor do Entreposto";
	}
	return {
		location: loc,
		created
	};
}
function ensureAutoEntreposto(state) {
	if (!hasVisitorAccess(state)) return null;
	state.interVillage = state.interVillage ?? {
		partners: [],
		processedExchangeIds: [],
		lastTradeDayKey: "",
		lastMigrationDayKey: "",
		lastIdeaDayKey: "",
		log: [],
		totalTradeRevenue: 0,
		totalTradeSpent: 0,
		migrantsIn: 0,
		migrantsOut: 0
	};
	const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18);
	if (adults.length === 0) return null;
	if (!(state.interVillage.managerResidentId ? adults.find((r) => r.id === state.interVillage.managerResidentId) ?? null : null)) {
		const chosen = adults.find((r) => !state.services.some((s) => s.ownerId === r.id && !s.permanentlyClosed)) ?? adults[0];
		state.interVillage.managerResidentId = chosen.id;
		state.interVillage.log.unshift({
			tick: state.clock.totalTicks,
			text: `${chosen.name} foi nomeado(a) para gerir o Entreposto de ${state.villageName}.`
		});
	}
	const result = ensureEntrepostoBuilding(state, state.interVillage.managerResidentId);
	if (result?.created) state.interVillage.log.unshift({
		tick: state.clock.totalTicks,
		text: `Edifício «${result.location.name}» construído no mapa da aldeia.`
	});
	return result;
}
// src/engine/education.ts
var COURSES = [
	{
		area: "saude",
		courseName: "Curso de Saúde e Cuidados",
		serviceTypes: ["centro_saude"],
		title: ["Enfermeiro", "Enfermeira"]
	},
	{
		area: "educacao",
		courseName: "Curso de Educação e Infância",
		serviceTypes: ["escola"],
		title: ["Professor", "Professora"]
	},
	{
		area: "comercio",
		courseName: "Curso de Comércio e Restauração",
		serviceTypes: [
			"cafe",
			"padaria",
			"mercado"
		],
		title: ["Comerciante", "Comerciante"]
	},
	{
		area: "artes_graficas",
		courseName: "Curso de Artes Gráficas e Design",
		serviceTypes: ["oficina_grafica"],
		title: ["Tipógrafo", "Tipógrafa"]
	},
	{
		area: "mar_pesca",
		courseName: "Curso do Mar e da Pesca",
		serviceTypes: ["pesca"],
		title: ["Pescador", "Pescadora"]
	},
	{
		area: "transportes",
		courseName: "Curso de Transportes e Mecânica",
		serviceTypes: ["autocarro"],
		title: ["Motorista", "Motorista"]
	},
	{
		area: "agricultura",
		courseName: "Curso de Agricultura e Alimentação",
		serviceTypes: [
			"quinta",
			"mercado",
			"padaria"
		],
		title: ["Agricultor", "Agricultora"]
	},
	{
		area: "pecuaria",
		courseName: "Curso de Pecuária e Produção Animal",
		serviceTypes: ["pecuaria"],
		title: ["Criador de animais", "Criadora de animais"]
	},
	{
		area: "tecnologia",
		courseName: "Curso de Tecnologia e Reparações",
		serviceTypes: ["oficina_grafica"],
		title: ["Técnico", "Técnica"]
	},
	{
		area: "construcao",
		courseName: "Curso de Construção e Carpintaria",
		serviceTypes: ["mercado"],
		title: ["Carpinteiro", "Carpinteira"]
	},
	{
		area: "turismo",
		courseName: "Curso de Turismo e Hotelaria",
		serviceTypes: ["cafe"],
		title: ["Guia de Turismo", "Guia de Turismo"]
	}
];
var courseOf = (area) => COURSES.find((c) => c.area === area);
var areasForServiceType = (type) => COURSES.filter((c) => c.serviceTypes.includes(type)).map((c) => c.area);
/** A escola existe mesmo? (aldeia de colonos pode ainda não a ter) */
var hasSchool = (state) => state.services.some((sv) => sv.id === "srv_escola" && !sv.permanentlyClosed) && state.locations.some((l) => l.id === "escola");
var isStudent = (r) => r.education?.stage === "basico" || r.education?.stage === "secundario" || r.education?.stage === "profissional";
var isQualifiedFor = (r, type) => (r.education?.completedAreas ?? []).some((a) => courseOf(a).serviceTypes.includes(type));
function g(r, masc, fem) {
	return r.gender === "F" ? fem : masc;
}
/** Área inferida do trabalho/profissão atual (adultos de saves antigos). */
function inferredArea(state, r) {
	const srv = state.services.find((s) => s.id === r.workplaceServiceId);
	if (srv) {
		const areas = areasForServiceType(srv.type);
		if (areas.length) return areas[0];
	}
	const p = r.profession.toLowerCase();
	if (/professor|educador/.test(p)) return "educacao";
	if (/médic|enfermeir|farmac|herbalist|ervan|saúde/.test(p)) return "saude";
	if (/pescador|marinheiro/.test(p)) return "mar_pesca";
	if (/tipógraf|gráfic|design/.test(p)) return "artes_graficas";
	if (/motorista|comercial/.test(p)) return "transportes";
	if (/agricultor|quinta/.test(p)) return "agricultura";
	if (/criador|pecuár|gado|pastor/.test(p)) return "pecuaria";
	if (/construtor|pedreir|carpinteir|serrador|canteir|mineir|serralheir|obra/.test(p)) return "construcao";
	if (/padeir|merceeir|café|comerciante|tecel|tear|dono|dona|gestor|colaborador|ajudante|responsável/.test(p)) return "comercio";
	return null;
}
/** Necessidade da aldeia por área: vagas, reformas a caminho, ofícios por abrir. */
function areaNeed(state, area) {
	const def = courseOf(area);
	let need = 0;
	for (const srv of state.services) {
		if (srv.permanentlyClosed || !def.serviceTypes.includes(srv.type)) continue;
		if (!srv.ownerId) need += 40;
		else {
			const owner = state.residents.find((r) => r.id === srv.ownerId);
			if (owner && owner.age >= 58) need += 30;
			else if (owner && owner.age >= 50) need += 12;
		}
		if (srv.employeeIds.length < 2) need += 8;
	}
	if (nextBusinessAvailable(state, area)) need += 18;
	const problems = state.villageProblems?.length ? state.villageProblems : detectVillageProblems(state);
	if (area === "turismo" && problems.some((p) => p.kind === "alojamento")) need += 25;
	if (area === "saude" && problems.some((p) => p.id === "prob_servico_em_falta_farmacia")) need += 30;
	if (area === "educacao" && problems.some((p) => p.id === "prob_servico_em_falta_creche")) need += 25;
	if (area === "construcao" && problems.some((p) => p.kind === "habitacao")) need += 20;
	if ((area === "comercio" || area === "agricultura" || area === "pecuaria") && problems.some((p) => p.kind === "desemprego" && p.severity >= 2)) need += 15;
	const alreadyTraining = state.residents.filter((r) => r.alive && isStudent(r) && r.education?.courseArea === area).length;
	need -= alreadyTraining * 14;
	return need;
}
/** Escolhe o curso de um jovem: necessidade da aldeia + personalidade + família. */
function chooseCourse(state, r) {
	const p = r.personality;
	const affinity = {
		saude: p.amabilidade * .35,
		educacao: p.amabilidade * .25 + p.conscienciosidade * .2,
		comercio: p.extroversao * .35,
		artes_graficas: p.abertura * .4,
		mar_pesca: r.likes.some((l) => /mar|praia|pesca/i.test(l)) ? 30 : p.abertura * .15,
		transportes: p.abertura * .2 + (100 - p.neuroticismo) * .1,
		agricultura: p.conscienciosidade * .25,
		pecuaria: p.amabilidade * .25 + p.conscienciosidade * .2,
		tecnologia: p.abertura * .3 + p.conscienciosidade * .15,
		construcao: p.conscienciosidade * .3,
		turismo: p.extroversao * .3 + p.abertura * .2
	};
	const parentAreas = /* @__PURE__ */ new Set();
	for (const pid of r.parentIds) {
		const parent = state.residents.find((x) => x.id === pid);
		const a = parent && inferredArea(state, parent);
		if (a) parentAreas.add(a);
	}
	let best = "comercio";
	let bestScore = -1e400;
	for (const def of COURSES) {
		let h = 0;
		const seed = `${r.id}|${def.area}`;
		for (let i = 0; i < seed.length; i++) h = h * 31 + seed.charCodeAt(i) | 0;
		const jitter = Math.abs(h) % 100 / 100 * 22;
		const score = areaNeed(state, def.area) + affinity[def.area] + (parentAreas.has(def.area) ? 16 : 0) + jitter;
		if (score > bestScore) {
			bestScore = score;
			best = def.area;
		}
	}
	return best;
}
function detachFromWork(state, r) {
	for (const srv of state.services) {
		srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id);
		if (srv.ownerId === r.id && r.age < 18) srv.ownerId = null;
	}
}
/** Matricula um jovem (13-18) no secundário/profissional. */
function enrolInCourse(state, r, announce = true) {
	const area = r.education?.courseArea ?? chooseCourse(state, r);
	const def = courseOf(area);
	const professional = area !== "educacao" && area !== "saude" && r.personality.conscienciosidade >= 45;
	detachFromWork(state, r);
	r.education = {
		stage: professional ? "profissional" : "secundario",
		courseArea: area,
		courseName: def.courseName,
		progress: r.education?.progress ?? Math.max(0, Math.min(85, (r.age - 13) * 17)),
		startedAge: r.education?.startedAge ?? r.age,
		completedAreas: r.education?.completedAreas ?? []
	};
	const school = hasSchool(state);
	r.workplaceServiceId = school ? "srv_escola" : null;
	r.profession = `${g(r, "Estudante", "Estudante")} (${def.courseName.replace(/^Curso de /, "")})`;
	if (announce) {
		addDiaryEntry(state, {
			category: "evolucao",
			title: `${r.firstName} entrou no ${def.courseName}`,
			text: school ? `${r.name} terminou o ensino básico e segue agora o percurso académico: ${def.courseName}, com aulas na escola e estágio na aldeia. Só trabalha a tempo inteiro depois de se formar.` : `${r.name} terminou o ensino básico e segue agora o percurso académico: ${def.courseName}, a estudar em casa enquanto a aldeia não tem escola. Só trabalha a tempo inteiro depois de se formar.`,
			residentIds: [r.id],
			locationId: school ? "escola" : r.homeId,
			isMilestone: true
		});
		addMemory(state, r, {
			type: "trabalho",
			summary: `Comecei o ${def.courseName}. É o meu caminho para um ofício na aldeia.`,
			importance: 7,
			valence: 6,
			locationId: school ? "escola" : r.homeId
		});
	}
}
/**
* Garante o percurso académico de todos (migração de saves + mundo novo):
* crianças no básico, jovens 13-18 em curso (nunca a trabalhar tempo
* inteiro), adultos com qualificação inferida do ofício que já exercem.
* Idempotente e sem apagar progresso.
*/
function ensureEducation(state) {
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		const edu = r.education;
		if (r.age < 6) r.education = {
			stage: "pre_escolar",
			progress: 0,
			completedAreas: edu?.completedAreas ?? []
		};
		else if (r.age <= 12) {
			detachFromWork(state, r);
			r.education = {
				stage: "basico",
				progress: Math.round((r.age - 6) / 7 * 100),
				completedAreas: edu?.completedAreas ?? []
			};
			r.workplaceServiceId = hasSchool(state) ? "srv_escola" : null;
			if (!/estudante/i.test(r.profession)) r.profession = "Estudante";
		} else if (r.age <= 18) {
			if (!edu || edu.stage !== "secundario" && edu.stage !== "profissional") enrolInCourse(state, r, false);
			else {
				if (r.workplaceServiceId && r.workplaceServiceId !== "srv_escola") detachFromWork(state, r);
				r.workplaceServiceId = hasSchool(state) ? "srv_escola" : null;
			}
		} else if (!edu || edu.stage === "basico" || edu.stage === "secundario" || edu.stage === "profissional") {
			const area = edu?.courseArea ?? inferredArea(state, r);
			const completed = new Set(edu?.completedAreas ?? []);
			if (area) completed.add(area);
			r.education = {
				stage: "concluido",
				courseArea: area ?? void 0,
				courseName: area ? courseOf(area).courseName : void 0,
				progress: 100,
				completedAreas: [...completed],
				qualification: area ? g(r, courseOf(area).title[0], courseOf(area).title[1]) : void 0
			};
			if (r.workplaceServiceId === "srv_escola" && !isQualifiedFor(r, "escola")) {
				r.workplaceServiceId = null;
				if (/estudante/i.test(r.profession)) r.profession = "A procurar trabalho";
			}
			r.educationLevel = Math.max(r.educationLevel ?? 0, 65);
		}
	}
}
/**
* Melhor substituto formado para um serviço (reforma/morte do dono):
* qualificado na área, funcionário da casa, desempregado, competente.
*/
function findSuccessor(state, srv, excludeId) {
	const candidates = state.residents.filter((r) => r.alive && !r.emigrated && r.id !== excludeId && r.age >= 18 && r.age < 66 && !r.isClergy && !isStudent(r) && !state.services.some((s) => s.ownerId === r.id && s.id !== srv.id));
	let best = null;
	let bestScore = 0;
	for (const r of candidates) {
		let score = 0;
		if (isQualifiedFor(r, srv.type)) score += 50;
		if (srv.employeeIds.includes(r.id)) score += 30;
		if (!r.workplaceServiceId) score += 20;
		if (r.workplaceServiceId === srv.id) score += 10;
		score += skillOf(r) / 5;
		if (score > bestScore) {
			bestScore = score;
			best = r;
		}
	}
	return bestScore >= 40 ? best : null;
}
/** Coloca um recém-formado: vaga de dono na área > funcionário > espera por ofício novo. */
function assignGraduateCareer(state, r) {
	const areas = r.education?.completedAreas ?? [];
	const types = new Set(areas.flatMap((a) => courseOf(a).serviceTypes));
	detachFromWork(state, r);
	const ownerVacancy = state.services.find((s) => !s.permanentlyClosed && !s.ownerId && s.type !== "igreja" && types.has(s.type));
	if (ownerVacancy) {
		ownerVacancy.ownerId = r.id;
		r.workplaceServiceId = ownerVacancy.id;
		r.profession = `Responsável (${ownerVacancy.name})`;
		return `assumiu a responsabilidade de ${ownerVacancy.name}, substituindo quem saiu`;
	}
	const hiring = state.services.filter((s) => !s.permanentlyClosed && s.type !== "igreja" && types.has(s.type) && s.employeeIds.length < 3).sort((a, b) => a.employeeIds.length - b.employeeIds.length)[0];
	if (hiring) {
		hiring.employeeIds.push(r.id);
		r.workplaceServiceId = hiring.id;
		const area = areas.find((a) => courseOf(a).serviceTypes.includes(hiring.type)) ?? areas[0];
		r.profession = area ? `${g(r, courseOf(area).title[0], courseOf(area).title[1])} (${hiring.name})` : `Colaborador (${hiring.name})`;
		return `começou a trabalhar em ${hiring.name}, na área em que se formou`;
	}
	r.workplaceServiceId = null;
	const area = areas[0];
	r.profession = area ? `${g(r, courseOf(area).title[0], courseOf(area).title[1])} (à procura de colocação)` : "A procurar trabalho";
	return "ficou à espera de colocação — pode propor um ofício novo à Junta";
}
/** Conclui o curso de um jovem que fez 18 e atingiu o progresso total. */
function completeCourse(state, r) {
	const edu = r.education;
	const area = edu.courseArea ?? chooseCourse(state, r);
	const def = courseOf(area);
	const completed = new Set(edu.completedAreas);
	completed.add(area);
	r.education = {
		...edu,
		stage: "concluido",
		progress: 100,
		completedAreas: [...completed],
		qualification: g(r, def.title[0], def.title[1])
	};
	r.educationLevel = Math.max(r.educationLevel, 88);
	r.skillLevel = Math.max(skillOf(r), 55 + Math.round((r.personality.conscienciosidade - 50) / 5));
	shiftMood(r, 14);
	const placement = assignGraduateCareer(state, r);
	addDiaryEntry(state, {
		category: "evolucao",
		title: `${r.firstName} concluiu o ${def.courseName} 🎓`,
		text: `${r.name} terminou o percurso académico e está ${g(r, "formado", "formada")} como ${r.education.qualification}. Para já, ${placement}.`,
		residentIds: [r.id],
		locationId: hasSchool(state) ? "escola" : "praca",
		isMilestone: true
	});
	addMemory(state, r, {
		type: "trabalho",
		summary: `Concluí o ${def.courseName}. Agora sou ${r.education.qualification?.toLowerCase()} a sério.`,
		importance: 9,
		valence: 9,
		locationId: hasSchool(state) ? "escola" : r.homeId
	});
}
/** Preenche vagas de dono com formados e coloca formados desempregados. */
function fillVacancies(state) {
	for (const srv of state.services) {
		if (srv.permanentlyClosed || srv.ownerId || srv.type === "igreja") continue;
		const successor = findSuccessor(state, srv);
		if (!successor) continue;
		detachFromWork(state, successor);
		srv.ownerId = successor.id;
		successor.workplaceServiceId = srv.id;
		successor.profession = `Responsável (${srv.name})`;
		addDiaryEntry(state, {
			category: "evolucao",
			title: `${successor.firstName} assumiu ${srv.name}`,
			text: `${successor.name}, com formação na área, passou a ser responsável por ${srv.name} — a aldeia forma os seus próprios substitutos.`,
			residentIds: [successor.id],
			locationId: srv.locationId,
			isMilestone: true
		});
	}
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.age < 18 || r.workplaceServiceId || isStudent(r)) continue;
		if ((r.education?.completedAreas.length ?? 0) === 0) continue;
		if (/reformad/i.test(r.profession)) continue;
		assignGraduateCareer(state, r);
	}
}
/** Passo diário: progresso escolar, conclusões e vagas. */
function stepEducation(state, newDay) {
	if (!newDay) return;
	ensureEducation(state);
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || !r.education) continue;
		const edu = r.education;
		if (edu.stage === "basico") {
			edu.progress = Math.min(100, edu.progress + 100 / 2555);
			r.educationLevel = Math.min(60, (r.educationLevel ?? 0) + .05);
		} else if (edu.stage === "secundario" || edu.stage === "profissional") {
			const startedAge = edu.startedAge ?? 13;
			const years = Math.max(1, 18.2 - startedAge);
			const diligence = .8 + (r.personality.conscienciosidade + r.personality.abertura) / 250;
			edu.progress = Math.min(r.age >= 18 ? 100 : 99, edu.progress + 100 / (years * 365) * diligence);
			r.educationLevel = Math.min(92, Math.max(r.educationLevel ?? 0, 55 + edu.progress * .4));
			const cap = 30 + edu.progress * .4;
			if (skillOf(r) < cap) r.skillLevel = Math.min(cap, skillOf(r) + .08 * diligence);
			if (r.age >= 18 && edu.progress >= 100) completeCourse(state, r);
		}
	}
	fillVacancies(state);
}
// src/engine/biomes.ts
var BIOMES = [
	{
		id: "costa",
		label: "Costa",
		icon: "🌊",
		description: "Mar, pesca e turistas. Peixe fresco todos os dias — mas pouco pasto e pouca madeira.",
		specialties: [
			"peixe",
			"marisco",
			"turismo"
		],
		lacks: [
			"queijo",
			"leite",
			"madeira"
		],
		startingResources: {
			peixe: 145,
			marisco: 50,
			sal: 35
		},
		nameSuggestions: [
			"Baía Clara",
			"Maré Alta",
			"Porto Pequeno",
			"Areia Branca"
		],
		configPatch: {
			touristsEnabled: true,
			visitorFrequency: "normal"
		}
	},
	{
		id: "montanha",
		label: "Montanha",
		icon: "⛰️",
		description: "Pastos altos, vacas e queijo curado. Invernos duros e o mar fica longe.",
		specialties: [
			"queijo",
			"leite",
			"lã"
		],
		lacks: [
			"peixe",
			"marisco",
			"cereais"
		],
		startingResources: {
			queijo: 85,
			leite: 100,
			lã: 45
		},
		nameSuggestions: [
			"Alto da Serra",
			"Pedra Fria",
			"Vale das Vacas",
			"Cume Alto"
		],
		configPatch: {
			touristsEnabled: true,
			visitorFrequency: "raro",
			illnessProbability: 3e-4
		}
	},
	{
		id: "planicie",
		label: "Planície",
		icon: "🌾",
		description: "Terras de pão: cereais, hortas e feiras. Sem mar nem montanha, vive da terra.",
		specialties: [
			"cereais",
			"hortícolas",
			"azeite"
		],
		lacks: [
			"peixe",
			"madeira",
			"queijo"
		],
		startingResources: {
			cereais: 125,
			hortícolas: 70,
			azeite: 35
		},
		nameSuggestions: [
			"Campo Largo",
			"Terra Boa",
			"Seára Nova",
			"Planície Serena"
		],
		configPatch: { visitorFrequency: "normal" }
	},
	{
		id: "floresta",
		label: "Floresta",
		icon: "🌲",
		description: "Pinheiros, madeira e cogumelos. Sombra fresca, caminhos estreitos, poucos turistas.",
		specialties: [
			"madeira",
			"cogumelos",
			"mel"
		],
		lacks: [
			"peixe",
			"cereais",
			"leite"
		],
		startingResources: {
			madeira: 150,
			cogumelos: 45,
			mel: 35
		},
		nameSuggestions: [
			"Pinhal Fundo",
			"Clareira",
			"Bosque Velho",
			"Fonte Fria"
		],
		configPatch: {
			visitorFrequency: "raro",
			circusEnabled: false
		}
	}
];
/** Gentílicos conhecidos (nome normalizado → plural). */
var KNOWN_DEMONYMS = {
	valadares: "valadarenses",
	"alto da serra": "serranos",
	"campo largo": "campo-larguenses",
	"pinhal fundo": "pinhalenses",
	"mare alta": "maré-altenses",
	"porto pequeno": "porto-pequenenses",
	"areia branca": "areia-branquenses",
	"pedra fria": "pedra-frienses",
	"vale das vacas": "vale-vacenses",
	"cume alto": "cume-altenses",
	"terra boa": "terra-boenses",
	"seara nova": "seara-novenses",
	"planicie serena": "planície-serenenses",
	clareira: "clareirenses",
	"bosque velho": "bosque-velhenses",
	"fonte fria": "fonte-frienses"
};
var normalizeName = (name) => name.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
/**
* Sugere o gentílico (plural, minúsculas) a partir do nome da aldeia.
* É só uma sugestão editável no menu de fundação: Valadares →
* valadarenses, Pinhal → pinhalenses, Clareira → clareirenses…
*/
function suggestDemonym(villageName) {
	const clean = villageName.trim().replace(/\s+/g, " ");
	if (!clean) return "aldeões";
	const known = KNOWN_DEMONYMS[normalizeName(clean)];
	if (known) return known;
	const words = clean.split(" ").filter((w) => !/^(de|da|do|das|dos|e)$/i.test(w));
	let base = (words[words.length - 1] ?? clean).toLowerCase();
	if (base.endsWith("ão")) base = `${base.slice(0, -2)}on`;
	else if (base.endsWith("es")) base = base.slice(0, -1);
	else if (/[aeo]$/.test(base)) base = base.slice(0, -1);
	if (base.endsWith("g")) base = `${base}u`;
	if (base.endsWith("c")) base = `${base.slice(0, -1)}qu`;
	return base.endsWith("e") ? `${base}nses` : `${base}enses`;
}
/** Limpa um gentílico escrito pelo utilizador (plural, minúsculas). */
function normalizeDemonym(raw, villageName) {
	return (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40) || suggestDemonym(villageName);
}
/** Gentílico da aldeia (plural); saves antigos ganham a sugestão. */
function demonymOf(world) {
	return normalizeDemonym(world.villageProfile?.demonym, world.villageName ?? "Valadares");
}
var biomeById = (id) => BIOMES.find((b) => b.id === id) ?? BIOMES[0];
/**
* Config a partir do bioma escolhido. Não há dificuldade à escolha:
* dinheiro, caixa dos serviços, orçamento da Junta e total de
* recursos iniciais são iguais para todos os jogadores — muda só o
* tipo de recursos de cada bioma, para haver comércio entre aldeias.
*/
function buildSetupConfig(biome) {
	return {
		biome,
		...biomeById(biome).configPatch
	};
}
function createVillageProfile(villageName, biome, nowMs = Date.now(), demonym) {
	const def = biomeById(biome);
	return {
		id: `aldeia_${villageName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-")}_${nowMs.toString(36)}`,
		biome,
		foundedAtRealMs: nowMs,
		demonym: normalizeDemonym(demonym, villageName),
		resources: { ...def.startingResources },
		specialties: [...def.specialties],
		lacks: [...def.lacks],
		tradePartners: []
	};
}
/** Aldeias fora da costa criadas antes da correção: sem praia/cais/pesca. */
function adaptCoastalNames(world) {
	const biome = world.villageProfile?.biome ?? world.config?.biome ?? "costa";
	if (biome === "costa") return;
	const names = {
		floresta: [
			"Clareira do Bosque",
			"Serraria do Pinhal",
			"Paragem da Floresta",
			"Café da Clareira",
			"Mercado do Bosque"
		],
		montanha: [
			"Miradouro da Serra",
			"Queijaria da Serra",
			"Paragem da Serra",
			"Café da Serra",
			"Mercado da Serra"
		],
		planicie: [
			"Largo da Feira",
			"Celeiro da Terra Boa",
			"Paragem do Campo",
			"Café da Terra Boa",
			"Mercado do Campo"
		]
	}[biome];
	const loc = (id) => world.locations?.find((l) => l.id === id);
	const praia = loc("praia");
	if (praia && /praia/i.test(praia.name)) {
		praia.name = names[0];
		praia.type = "praca";
	}
	const pesca = loc("pesca");
	if (pesca && /cais|pesca/i.test(pesca.name)) pesca.name = names[1];
	const cais = loc("cais");
	if (cais && /cais|embarcadouro/i.test(cais.name)) {
		cais.name = names[2];
		cais.type = "paragem_autocarro";
	}
	const cafe = loc("cafe");
	if (cafe && /atlântico/i.test(cafe.name)) cafe.name = names[3];
	const mercado = loc("mercado");
	if (mercado && /maré/i.test(mercado.name)) mercado.name = names[4];
	for (const sv of world.services ?? []) {
		if (sv.id === "srv_pesca" && /pesca/i.test(sv.name)) sv.name = names[1];
		if (sv.id === "srv_cafe" && /atlântico/i.test(sv.name)) sv.name = names[3];
		if (sv.id === "srv_mercado" && /maré/i.test(sv.name)) sv.name = names[4];
	}
}
/**
* Saves antigos (Valadares costeira) ganham perfil sem tocar em mais
* nada: progresso, residentes e nome ficam exatamente como estavam.
*/
function ensureVillageProfile(world) {
	if (world.villageProfile && biomeById(world.villageProfile.biome)) {
		world.villageProfile.tradePartners ??= [];
		world.villageProfile.resources ??= {};
		world.villageProfile.layoutFingerprint ??= "lay_classico_valadares";
		world.villageProfile.demonym = normalizeDemonym(world.villageProfile.demonym, world.villageName ?? "Valadares");
		delete world.villageProfile.difficulty;
		ensureFoundedYear(world);
		adaptCoastalNames(world);
		return world.villageProfile;
	}
	world.villageProfile = createVillageProfile(world.villageName ?? "Valadares", world.config?.biome ?? "costa", world.lastRealTimestampMs || Date.now());
	ensureFoundedYear(world);
	return world.villageProfile;
}
// src/engine/wall.ts
function hashText(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
function makePost(state, r, tick, variant = 0) {
	const alive = state.residents.filter((x) => x.alive && !x.emigrated && x.age >= 12);
	const refl = r.reflections?.[0];
	const ev = state.activeEvents?.[0];
	const milestone = state.diary.find((d) => d.isMilestone);
	let text;
	if (variant === 0 && refl) text = refl.text;
	else if (variant === 1 && milestone) text = `Ainda penso nisto: ${milestone.title}. ${state.villageName} guarda bem as suas histórias.`;
	else if (ev && variant === 2) text = `${ev.title} — quem mais está a acompanhar isto em ${state.villageName}?`;
	else if (state.weather.condition === "chuva" || state.weather.condition === "temporal") text = state.services.some((sv) => sv.id === "srv_cafe" && !sv.permanentlyClosed) ? `Chuva outra vez em ${state.villageName}. Café e conversa, é o remédio.` : `Chuva outra vez em ${state.villageName}. Conversa em casa, é o remédio.`;
	else if (r.mood > 35) text = pickOne(state, [
		`Bom dia, ${demonymOf(state)}! Hoje sinto-me capaz de tudo.`,
		`${r.currentAction} — e de coração cheio.`,
		"Há dias em que viver aqui sabe mesmo bem."
	]);
	else if (r.mood < -25) text = pickOne(state, ["Dia difícil. Um abraço a quem também anda em baixo.", state.locations.some((l) => l.id === "praia") ? "Preciso de mar, silêncio e tempo." : "Preciso de silêncio e tempo."]);
	else text = pickOne(state, [
		`${r.currentAction}. A vida segue em ${state.villageName}.`,
		state.services.some((sv) => sv.id === "srv_cafe" && !sv.permanentlyClosed) ? "Alguém para um café mais logo?" : "Alguém para uma conversa na praça mais logo?",
		state.locations.some((l) => l.id === "praia") ? "O mar estava bonito hoje de manhã." : "A praça estava bonita hoje de manhã.",
		`Entre ${r.profession.toLowerCase()} e a vida da aldeia, não me falta que fazer.`
	]);
	const hasCafe = state.services.some((sv) => sv.id === "srv_cafe" && !sv.permanentlyClosed);
	const friends = alive.filter((x) => x.id !== r.id && (r.relationships[x.id]?.friendship ?? 0) > 25).sort((a, b) => hashText(`${tick}|${r.id}|${a.id}`) - hashText(`${tick}|${r.id}|${b.id}`));
	const recentComments = new Set((state.wallPosts ?? []).slice(0, 10).flatMap((p) => p.comments.map((c) => c.text)));
	const basePool = [
		"Concordo plenamente!",
		"Estou contigo nisso.",
		"Bem dito!",
		"Também já tinha pensado nisso.",
		"Que boa disposição!",
		"Assim é que se fala.",
		"Conta comigo!",
		"Verdade seja dita.",
		"A aldeia precisa mesmo dessa energia.",
		"Nem mais, subscrevo!",
		"Logo à tarde falamos melhor sobre isso.",
		hasCafe ? "Aparece no café e pomos a conversa em dia." : "Aparece na praça e pomos a conversa em dia.",
		hasCafe ? "Pago o primeiro café quando passares lá." : "Se passares pela praça, apita!",
		`É por isso que gosto de viver em ${state.villageName}.`,
		"Boa sorte com isso hoje!",
		"Força nisso!"
	];
	const fullPool = [...r.mood < -25 ? [
		"Ânimo, dias melhores vêm aí.",
		"Se precisares de companhia, diz.",
		"Um abraço grande, não estás sozinho.",
		"Amanhã já acordas com outra força."
	] : r.mood > 35 ? [
		"Contagias toda a gente com esse ânimo!",
		"Que bom ler isso logo de manhã.",
		"Adoro ver a aldeia assim animada.",
		"Aproveita bem o dia!"
	] : [], ...basePool];
	const usedInPost = /* @__PURE__ */ new Set();
	const comments = friends.slice(0, 2).map((f) => {
		const fresh = fullPool.filter((c) => !usedInPost.has(c) && !recentComments.has(c));
		const fallback = fullPool.filter((c) => !usedInPost.has(c));
		const chosen = pickOne(state, fresh.length > 0 ? fresh : fallback);
		usedInPost.add(chosen);
		recentComments.add(chosen);
		return {
			residentName: f.firstName,
			text: chosen
		};
	});
	return {
		id: `wall_${tick}_${r.id}_${variant}`,
		tick,
		residentId: r.id,
		residentName: r.name,
		text,
		mood: Math.round(r.mood),
		likes: Math.min(20, friends.length + Math.max(0, Math.round(r.mood / 12))),
		comments
	};
}
/** Garante posts visíveis em saves antigos/novos, sem duplicar os existentes. */
function ensureWallPosts(state, minimum = 6) {
	state.wallPosts ??= [];
	if (state.wallPosts.length >= minimum) return 0;
	const alive = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 12).sort((a, b) => b.personality.extroversao - a.personality.extroversao || a.id.localeCompare(b.id));
	if (alive.length === 0) return 0;
	let added = 0;
	while (state.wallPosts.length < minimum) {
		const i = state.wallPosts.length;
		const post = makePost(state, alive[(i * 2 + hashText(state.villageName) % Math.max(1, alive.length)) % alive.length], Math.max(0, state.clock.totalTicks - (minimum - i) * 24 + 9), i % 4);
		if (state.wallPosts.some((p) => p.id === post.id)) post.id = `${post.id}_bf${i}`;
		state.wallPosts.push(post);
		added++;
	}
	state.wallPosts.sort((a, b) => b.tick - a.tick);
	return added;
}
function stepWall(state, newDay) {
	if (!newDay) return;
	state.wallPosts ??= [];
	const alive = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 12);
	if (alive.length === 0) return;
	const day = Math.floor(state.clock.totalTicks / 24);
	const ranked = [...alive].sort((a, b) => hashText(`${day}|${a.id}`) - hashText(`${day}|${b.id}`));
	const count = Math.min(alive.length, 2 + (chance(state, .55) ? 1 : 0));
	ranked.slice(0, count).forEach((r, i) => {
		if (state.wallPosts.some((p) => p.residentId === r.id && Math.floor(p.tick / 24) === day)) return;
		state.wallPosts.unshift(makePost(state, r, state.clock.totalTicks, i));
	});
	state.wallPosts = state.wallPosts.slice(0, 60);
}
// src/engine/achievements.ts
var ACHIEVEMENT_TIER_LABEL = {
	1: "🥉 Tier 1",
	2: "🥈 Tier 2",
	3: "🥇 Tier 3",
	4: "💎 Tier 4"
};
var alive = (w) => w.residents.filter((r) => r.alive && !r.emigrated).length;
var maxMoney = (w) => Math.max(0, ...w.residents.filter((r) => r.alive).map((r) => r.money));
var daysPassed = (w) => Math.floor(w.clock.totalTicks / 24);
/** Nascimento a sério: anúncio de gravidez («esperam um bebé») não conta. */
var hasRealBirth = (w) => w.diary.some((d) => d.category === "nascimento" && d.title.startsWith("Nascimento de"));
var ACHIEVEMENT_DEFS = [
	{
		id: "pop8",
		tier: 1,
		reward: 75,
		title: "Primeiros vizinhos",
		description: "8 residentes vivos",
		test: (w) => alive(w) >= 8,
		progress: (w) => [alive(w), 8]
	},
	{
		id: "jornal3",
		tier: 1,
		reward: 75,
		title: "Primeiras edições",
		description: "3 edições da Gazeta",
		test: (w) => w.newspapers.length >= 3,
		progress: (w) => [w.newspapers.length, 3]
	},
	{
		id: "album3",
		tier: 1,
		reward: 75,
		title: "Primeiras memórias",
		description: "3 fotos diárias no álbum",
		test: (w) => w.photos.length >= 3,
		progress: (w) => [w.photos.length, 3]
	},
	{
		id: "mural5",
		tier: 1,
		reward: 75,
		title: "Primeiras conversas",
		description: "5 posts no mural",
		test: (w) => (w.wallPosts?.length ?? 0) >= 5,
		progress: (w) => [w.wallPosts?.length ?? 0, 5]
	},
	{
		id: "rico1500",
		tier: 1,
		reward: 100,
		title: "Primeiras poupanças",
		description: "Um residente passou dos 1.500€",
		test: (w) => maxMoney(w) >= 1500,
		progress: (w) => [Math.min(1500, maxMoney(w)), 1500]
	},
	{
		id: "presidente",
		tier: 1,
		reward: 100,
		title: "Junta eleita",
		description: "Há presidente da Junta",
		test: (w) => Boolean(w.juntaPresidentId),
		progress: (w) => [w.juntaPresidentId ? 1 : 0, 1]
	},
	{
		id: "primeiro_casamento",
		tier: 1,
		reward: 100,
		title: "Primeiro casamento",
		description: "Celebrou-se um casamento",
		test: (w) => w.diary.some((d) => d.category === "casamento"),
		progress: (w) => [w.diary.some((d) => d.category === "casamento") ? 1 : 0, 1]
	},
	{
		id: "primeiro_bebe",
		tier: 1,
		reward: 100,
		title: "Primeiro bebé",
		description: "Nasceu uma criança na aldeia",
		test: (w) => hasRealBirth(w),
		progress: (w) => [hasRealBirth(w) ? 1 : 0, 1]
	},
	{
		id: "pop20",
		tier: 2,
		reward: 200,
		title: "Aldeia a crescer",
		description: "20 residentes vivos",
		test: (w) => alive(w) >= 20,
		progress: (w) => [alive(w), 20]
	},
	{
		id: "jornal10",
		tier: 2,
		reward: 150,
		title: "Gazeta consolidada",
		description: "10 edições da Gazeta",
		test: (w) => w.newspapers.length >= 10,
		progress: (w) => [w.newspapers.length, 10]
	},
	{
		id: "album7",
		tier: 2,
		reward: 150,
		title: "Semana em imagens",
		description: "7 fotos diárias no álbum",
		test: (w) => w.photos.length >= 7,
		progress: (w) => [w.photos.length, 7]
	},
	{
		id: "mural20",
		tier: 2,
		reward: 150,
		title: "Mural animado",
		description: "20 posts no mural",
		test: (w) => (w.wallPosts?.length ?? 0) >= 20,
		progress: (w) => [w.wallPosts?.length ?? 0, 20]
	},
	{
		id: "ano1",
		tier: 2,
		reward: 200,
		title: "Um ano de história",
		description: "A crónica fez um ano",
		test: (w) => w.clock.totalTicks >= 8760,
		progress: (w) => [Math.min(365, daysPassed(w)), 365]
	},
	{
		id: "rico",
		tier: 2,
		reward: 200,
		title: "Prosperidade",
		description: "Um residente passou dos 5.000€",
		test: (w) => maxMoney(w) >= 5e3,
		progress: (w) => [Math.min(5e3, maxMoney(w)), 5e3]
	},
	{
		id: "pop30",
		tier: 3,
		reward: 350,
		title: "Quase uma vila",
		description: "30 residentes vivos",
		test: (w) => alive(w) >= 30,
		progress: (w) => [alive(w), 30]
	},
	{
		id: "jornal30",
		tier: 3,
		reward: 300,
		title: "Arquivo da Gazeta",
		description: "30 edições da Gazeta",
		test: (w) => w.newspapers.length >= 30,
		progress: (w) => [w.newspapers.length, 30]
	},
	{
		id: "album30",
		tier: 3,
		reward: 300,
		title: "Álbum histórico",
		description: "30 fotos diárias no álbum",
		test: (w) => w.photos.length >= 30,
		progress: (w) => [w.photos.length, 30]
	},
	{
		id: "mural60",
		tier: 3,
		reward: 300,
		title: "Praça faladora",
		description: "60 posts no mural",
		test: (w) => (w.wallPosts?.length ?? 0) >= 60,
		progress: (w) => [w.wallPosts?.length ?? 0, 60]
	},
	{
		id: "ano5",
		tier: 3,
		reward: 350,
		title: "Cinco anos de crónica",
		description: "5 anos de história",
		test: (w) => w.clock.totalTicks >= 43800,
		progress: (w) => [Math.min(1825, daysPassed(w)), 1825]
	},
	{
		id: "rico15000",
		tier: 3,
		reward: 350,
		title: "Fortuna local",
		description: "Um residente passou dos 15.000€",
		test: (w) => maxMoney(w) >= 15e3,
		progress: (w) => [Math.min(15e3, maxMoney(w)), 15e3]
	},
	{
		id: "pop50",
		tier: 4,
		reward: 500,
		title: "Vila florescente",
		description: "50 residentes vivos",
		test: (w) => alive(w) >= 50,
		progress: (w) => [alive(w), 50]
	},
	{
		id: "ano10",
		tier: 4,
		reward: 500,
		title: "Uma década de história",
		description: "10 anos de história",
		test: (w) => w.clock.totalTicks >= 87600,
		progress: (w) => [Math.min(3650, daysPassed(w)), 3650]
	},
	{
		id: "rico50000",
		tier: 4,
		reward: 600,
		title: "Mecenas da terra",
		description: "Um residente passou dos 50.000€",
		test: (w) => maxMoney(w) >= 5e4,
		progress: (w) => [Math.min(5e4, maxMoney(w)), 5e4]
	}
];
function stepAchievements(state, newDay, silent = false) {
	if (!newDay) return 0;
	state.achievements ??= [];
	let n = 0;
	for (const d of ACHIEVEMENT_DEFS) {
		if (state.achievements.some((a) => a.id === d.id) || !d.test(state)) continue;
		state.achievements.unshift({
			id: d.id,
			title: d.title,
			description: d.description,
			tick: state.clock.totalTicks
		});
		n++;
		if (!silent) {
			const gov = ensureGovernment(state);
			gov.budget = Math.min(BUDGET_CAP, Math.round((gov.budget + d.reward) * 100) / 100);
			gov.ledger = gov.ledger ?? [];
			gov.ledger.unshift({
				tick: state.clock.totalTicks,
				label: `Governo Central — Marco: ${d.title}`,
				amount: d.reward
			});
			addDiaryEntry(state, {
				category: "evolucao",
				title: `🏆 Marco (${ACHIEVEMENT_TIER_LABEL[d.tier]}): ${d.title}`,
				text: `${d.description} (+${d.reward}€ do Governo Central para a Junta)`,
				isMilestone: true
			});
		}
	}
	return n;
}
/** Saves antigos: desbloquear já o que a história passada já cumpriu, sem spam no diário. */
function backfillAchievements(state) {
	if (!hasRealBirth(state)) state.achievements = (state.achievements ?? []).filter((a) => a.id !== "primeiro_bebe");
	return stepAchievements(state, true, true);
}
ACHIEVEMENT_DEFS.length;
// src/agents/dialogueLibraryA.ts
var DIALOGUE_SCENES_A = {
	quotidiano: [
		{
			id: "quotidiano-recados",
			topic: "Recados do dia",
			openers: [
				"Olá, {b}. Já despachaste os recados de hoje?",
				"Tenho uma lista de recados que não para de crescer.",
				"Passei a manhã de um lado para o outro aqui em {aldeia}.",
				"Preciso de tratar de duas ou três coisas antes do almoço.",
				"Hoje organizei os recados por ordem, para não andar às voltas.",
				"Esqueci-me outra vez de uma coisa que tinha mesmo de fazer.",
				"Se despachar isto depressa, ainda fico com a tarde livre.",
				"Ando a adiar um recado chato há dias, confesso."
			],
			replies: [
				"Pois, há dias em que a lista parece não ter fim.",
				"Boa ideia, assim poupas voltas e tempo.",
				"Se precisares de ajuda com alguma coisa, diz.",
				"Eu também tenho sempre um recado esquecido algures.",
				"Com calma despacha-se tudo, um de cada vez.",
				"Depois disso mereces um descanso, {a}.",
				"O pior é quando fecham tudo mais cedo do que esperávamos."
			]
		},
		{
			id: "quotidiano-compras-semana",
			topic: "Compras da semana",
			openers: [
				"Fiz a lista das compras e mesmo assim sei que me vou esquecer de algo.",
				"Esta semana vou tentar comprar só o essencial.",
				"Reparaste como algumas coisas estão mais caras?",
				"{b}, costumas fazer as compras todas de uma vez?",
				"Prefiro ir comprando aos poucos, conforme faz falta.",
				"Hoje trago o saco bem cheio, nem sei como coube tudo.",
				"Ando a comparar preços antes de encher o carrinho.",
				"Há produtos daqui de {aldeia} que valem bem a pena."
			],
			replies: [
				"A lista ajuda, mas há sempre qualquer coisa que escapa.",
				"Comprar com cabeça faz diferença no fim do mês.",
				"Também notei isso, está tudo a subir um bocadinho.",
				"Aos poucos é mais leve, sem dúvida.",
				"Se for produto local, ainda melhor.",
				"Eu guardo sempre um saco extra, dá jeito.",
				"No fim, o importante é não desperdiçar comida."
			]
		},
		{
			id: "quotidiano-vizinhanca",
			topic: "Vizinhança",
			openers: [
				"É bom conhecer quem mora aqui ao lado, dá outra confiança.",
				"Ontem houve barulho até tarde na rua, ouviste?",
				"A nossa rua está mais arranjada ultimamente.",
				"Gosto de cumprimentar toda a gente quando saio de casa.",
				"{b}, já reparaste nas flores novas junto à porta do prédio vizinho?",
				"Quando alguém precisa de uma mão, aparece sempre quem ajude.",
				"Há vizinhos que são quase família, não achas?",
				"Hoje cruzei-me com meio mundo só no caminho até à esquina."
			],
			replies: [
				"É verdade, uma boa vizinhança vale ouro.",
				"Ouvi qualquer coisa, sim, mas não liguei muito.",
				"Pequenos arranjos mudam logo o aspeto da rua.",
				"Um cumprimento custa pouco e sabe bem.",
				"Isso é o melhor de viver numa terra pequena.",
				"Concordo, há laços que se criam sem dar por isso.",
				"Aqui em {aldeia} ninguém passa despercebido muito tempo."
			]
		},
		{
			id: "quotidiano-tempo-livre",
			topic: "Tempo livre",
			openers: [
				"Quando tenho um bocadinho livre, gosto de {gosto}.",
				"Ultimamente não tenho tido tempo para nada, só trabalho.",
				"O que fazes para desligar ao fim do dia, {b}?",
				"Um passeio sem destino faz-me sempre bem à cabeça.",
				"Ando a tentar reservar uma hora só para mim.",
				"Há dias em que só me apetece ficar no sofá, sem fazer nada.",
				"Descobri um passatempo novo e estou a gostar bastante.",
				"O tempo livre sabe melhor quando não há pressas."
			],
			replies: [
				"Faz todo o sentido, cada um recarrega à sua maneira.",
				"Também ando a precisar de abrandar um pouco.",
				"Uma hora só nossa muda logo o dia.",
				"Descansar também é fazer alguma coisa, {a}.",
				"Que bom, aprender algo novo mantém a cabeça fresca.",
				"Sem pressas é que se aproveita bem.",
				"Eu cá também não dispenso o meu momento de calma."
			]
		},
		{
			id: "quotidiano-pequenas-reparacoes",
			topic: "Pequenas reparações",
			openers: [
				"Tenho uma torneira a pingar que me está a tirar do sério.",
				"Hoje vou finalmente arranjar aquela prateleira torta.",
				"Pequenas reparações em casa nunca acabam, pois não?",
				"{b}, percebes alguma coisa de bricolage?",
				"Comprei as ferramentas que faltavam, agora é mãos à obra.",
				"A porta range sempre que a abro, tenho de tratar disso.",
				"Às vezes um arranjo de dez minutos poupa uma dor de cabeça enorme.",
				"Adiei tanto esta reparação que já nem me lembro quando começou."
			],
			replies: [
				"Essas coisinhas, se não se tratam, só pioram.",
				"Boa, depois de arranjado dá uma satisfação enorme.",
				"Eu percebo pouco, mas tento sempre primeiro.",
				"Com as ferramentas certas fica tudo mais fácil.",
				"Se precisares de uma segunda opinião, chama.",
				"Dez minutos hoje evitam horas amanhã.",
				"Também tenho uma lista dessas à espera, {a}."
			]
		},
		{
			id: "quotidiano-refeicoes",
			topic: "Refeições simples",
			openers: [
				"Hoje apetece-me uma refeição simples, sem grandes complicações.",
				"O que vais fazer para o jantar, {b}?",
				"Sobrou comida de ontem, já tenho o almoço resolvido.",
				"Uma sopa bem feita resolve metade da semana.",
				"Ando a tentar variar mais nas refeições.",
				"Cozinhar para várias pessoas tem outro encanto.",
				"Há receitas da família que nunca falham.",
				"Com ingredientes frescos, qualquer prato fica melhor."
			],
			replies: [
				"Simples e bem feito, é o que interessa.",
				"Aproveitar sobras é meio caminho andado.",
				"Sopa em casa nunca é demais, concordo.",
				"Variar um bocadinho também faz bem ao apetite.",
				"Partilhar a mesa sabe sempre melhor.",
				"Essas receitas antigas têm um sabor especial.",
				"Se sobrar, já sabes onde me encontrar, {a}."
			]
		}
	],
	planos: [
		{
			id: "planos-fim-de-semana",
			topic: "Planos para o fim de semana",
			openers: [
				"Já tens planos para o fim de semana, {b}?",
				"Este fim de semana quero mesmo descansar, sem horários.",
				"Estava a pensar fazer um passeio aqui perto de {aldeia}.",
				"Se o tempo ajudar, aproveito para estar ao ar livre.",
				"Tenho um almoço combinado e o resto do dia livre.",
				"Nada de planos grandes, só coisas simples e boas.",
				"Ando a adiar uma visita que quero fazer há semanas.",
				"O fim de semana passa sempre a correr, não passa?"
			],
			replies: [
				"Descansar sem horários é um plano perfeito.",
				"Um passeio perto de casa sabe tão bem como uma viagem.",
				"Com bom tempo, tudo se aproveita melhor.",
				"Planos simples costumam ser os melhores.",
				"Aproveita, que segunda-feira chega num instante.",
				"Se fores passear e quiseres companhia, diz qualquer coisa.",
				"Eu também quero um fim de semana calmo desta vez."
			]
		},
		{
			id: "planos-poupanca-objetivo",
			topic: "Poupar para um objetivo",
			openers: [
				"Ando a juntar uns trocos para {objetivo}.",
				"Poupar um bocadinho todos os meses custa, mas compensa.",
				"Defini um objetivo e agora quero cumpri-lo sem falhar.",
				"{b}, também tens algum plano de poupança?",
				"Cortei umas despesas pequenas e já se nota a diferença.",
				"O valor de {valor} parece muito, mas aos poucos chega-se lá.",
				"Prefiro ir devagar e bem do que gastar sem pensar.",
				"Ter uma meta ajuda-me a não desistir a meio."
			],
			replies: [
				"Aos poucos chega-se longe, é bem verdade.",
				"Um objetivo claro ajuda imenso a manter o rumo.",
				"Esses cortes pequenos somam mais do que parece.",
				"Boa sorte com isso, {a}, vais conseguir.",
				"Eu também ando a tentar pôr algum de parte.",
				"Devagar e com cabeça é a melhor maneira.",
				"Quando lá chegares, vai saber ainda melhor."
			]
		},
		{
			id: "planos-aprender-novo",
			topic: "Aprender algo novo",
			openers: [
				"Quero aprender algo novo este ano, ainda estou a decidir o quê.",
				"Comecei a praticar {gosto} e estou a adorar.",
				"Nunca é tarde para aprender, pois não, {b}?",
				"Ando a ver uns vídeos para perceber melhor o assunto.",
				"No início custa, mas depois começa a fluir.",
				"Gostava de fazer um curso curto aqui em {aldeia}.",
				"Aprender com outras pessoas motiva muito mais.",
				"Tenho um objetivo: {objetivo}."
			],
			replies: [
				"Nunca é tarde, isso é certinho.",
				"O início é sempre a parte mais difícil.",
				"Com prática regular, nota-se logo a evolução.",
				"Aprender em grupo tem outra energia, sim.",
				"Boa, {a}, fico a torcer por ti.",
				"Um curso curto é uma ótima forma de começar.",
				"Quem sabe, um dia ainda me juntas a essa aventura."
			]
		}
	],
	tempo_sol: [{
		id: "tempo-sol-dia-luminoso",
		topic: "Dia de sol",
		openers: [
			"Que dia bonito, {b}! Com {temperatura} e este sol, apetece sair.",
			"O sol de hoje levanta logo o ânimo a toda a gente.",
			"Aproveitei para estender a roupa, seca num instante.",
			"Com este tempo, {aldeia} fica ainda mais bonita.",
			"O vento está {vento}, mas o sol compensa tudo.",
			"Dias assim pedem um passeio sem pressa nenhuma.",
			"A luz de hoje está perfeita para fotografar a terra.",
			"Nem apetece ficar dentro de casa com um dia destes."
		],
		replies: [
			"É verdade, o sol muda logo o humor.",
			"A roupa ao sol fica com outro cheiro, adoro.",
			"Aproveitar enquanto dura é o lema.",
			"Um passeio hoje sabe mesmo bem.",
			"A luz está linda, tens toda a razão.",
			"Eu também saí mais cedo só para aproveitar.",
			"Que venham mais dias assim, {a}."
		]
	}],
	tempo_nublado: [{
		id: "tempo-nublado-ceu-cinzento",
		topic: "Céu nublado",
		openers: [
			"O céu está todo cinzento hoje, nem um raio de sol.",
			"Com {temperatura} e este nublado, o dia parece mais curto.",
			"Não sei se levo guarda-chuva ou não, {b}.",
			"Dias nublados dão-me vontade de ficar por casa.",
			"O vento {vento} traz um ar fresco que até sabe bem.",
			"A luz está baça, parece que já é fim de tarde.",
			"Talvez abra um bocadinho mais logo, quem sabe.",
			"Este tempo incerto complica qualquer plano ao ar livre."
		],
		replies: [
			"Pois, está um daqueles dias sem graça nenhuma.",
			"Leva o guarda-chuva, mais vale prevenir.",
			"Em casa, com calma, também se está bem.",
			"O ar fresco até ajuda a pensar melhor.",
			"Se abrir, ainda aproveitamos o resto do dia.",
			"Planos flexíveis são a solução nestes dias.",
			"Amanhã logo se vê, {a}, o tempo muda depressa."
		]
	}],
	tempo_chuva: [{
		id: "tempo-chuva-dia-molhado",
		topic: "Dia de chuva",
		openers: [
			"Está a chover que se farta, {b}. Trouxeste guarda-chuva?",
			"Com {temperatura} e esta chuva, só apetece ficar em casa.",
			"As ruas de {aldeia} ficam a brilhar com a chuva.",
			"Ouvir a chuva na janela tem o seu encanto.",
			"Hoje o trânsito vai andar mais devagar, de certeza.",
			"Espero que a chuva pare antes de eu sair outra vez.",
			"A terra agradece esta água toda, fazia falta.",
			"O vento {vento} faz a chuva cair de lado, que chatice."
		],
		replies: [
			"Trouxe, felizmente, senão chegava feito num oito.",
			"Em casa, com uma bebida quente, está-se muito bem.",
			"O brilho das ruas molhadas é bonito, sim.",
			"Esse som da chuva acalma qualquer um.",
			"Com chuva, mais vale sair com tempo de sobra.",
			"A terra agradece, sem dúvida nenhuma.",
			"Guarda-chuva com este vento serve de pouco, {a}."
		]
	}],
	tempo_temporal: [{
		id: "tempo-temporal-trovoada",
		topic: "Temporal",
		openers: [
			"Que temporal, {b}! Ouviste os trovões durante a noite?",
			"O vento {vento} está a abanar tudo lá fora.",
			"Com {temperatura} e esta trovoada, nem pensar em sair.",
			"Espero que não falte a luz com este temporal.",
			"A chuva bate nas janelas com uma força impressionante.",
			"Dias assim pedem cuidado redobrado na rua.",
			"O céu está escuro como se fosse noite cerrada.",
			"Vou fechar bem as portadas antes que piore."
		],
		replies: [
			"Ouvi, sim, acordei com um trovão enorme.",
			"Mais vale ficar em casa até isto passar.",
			"Se faltar a luz, temos velas e paciência.",
			"Cuidado na rua, há sempre ramos caídos.",
			"Este escuro a meio do dia impressiona mesmo.",
			"Boa ideia fechar tudo bem fechado.",
			"Temporal assim passa, {a}, é só esperar."
		]
	}],
	tempo_nevoeiro: [{
		id: "tempo-nevoeiro-manha",
		topic: "Nevoeiro",
		openers: [
			"Está um nevoeiro cerrado, mal se vê a rua em frente.",
			"Com {temperatura} e esta humidade, o frio entranha-se.",
			"{b}, conduz com cuidado hoje, a visibilidade está péssima.",
			"O nevoeiro dá a {aldeia} um ar de mistério.",
			"Os sons chegam abafados, como se viessem de longe.",
			"Espero que levante antes do meio-dia.",
			"As luzes da rua fazem halos no nevoeiro, já reparaste?",
			"Dias de nevoeiro pedem calma e passos lentos."
		],
		replies: [
			"Mal se vê um palmo à frente, é verdade.",
			"Vou com calma, não te preocupes.",
			"Esse ar de mistério até tem beleza.",
			"O silêncio do nevoeiro é muito próprio.",
			"Quando levantar, o dia fica logo outro.",
			"Reparei, sim, parece um cenário de filme.",
			"Devagar e com atenção, {a}, é o segredo."
		]
	}],
	tempo_onda_calor: [{
		id: "tempo-onda-calor-abafado",
		topic: "Onda de calor",
		openers: [
			"Que calor insuportável, {b}. Estão {temperatura}!",
			"Com esta onda de calor, só apetece sombra e água fresca.",
			"Nem à noite arrefece, dormir assim custa imenso.",
			"O vento {vento} não traz frescura nenhuma, só ar quente.",
			"Tenho de beber água a toda a hora para aguentar.",
			"As ruas de {aldeia} estão desertas a esta hora.",
			"Evito sair nas horas de maior calor, é o melhor.",
			"Este calor pede refeições leves e muita fruta."
		],
		replies: [
			"Está mesmo de fugir, este calor.",
			"Sombra e água fresca são o plano perfeito.",
			"Dormir com este abafado é um desafio.",
			"Hidratar bem é essencial nestes dias.",
			"Quem pode, fica em casa nas horas piores.",
			"Refeições leves ajudam imenso, concordo.",
			"Há de passar, {a}, mais uns dias e alivia."
		]
	}],
	tempo_onda_frio: [{
		id: "tempo-onda-frio-gelado",
		topic: "Onda de frio",
		openers: [
			"Que frio de rachar, {b}! Estão só {temperatura}.",
			"Com esta onda de frio, nem as luvas chegam.",
			"O vento {vento} corta a cara quando se sai à rua.",
			"Apetece ficar junto ao aquecedor o dia todo.",
			"De manhã havia geada nos telhados de {aldeia}.",
			"Uma bebida bem quente sabe a céu nestes dias.",
			"Vesti camadas e camadas e mesmo assim tenho frio.",
			"Este frio pede sopa quente e cobertor no sofá."
		],
		replies: [
			"Está gelado, sim, custa sair de casa.",
			"Camadas de roupa são a única solução.",
			"Junto ao aquecedor é onde se está bem.",
			"A geada deixa tudo branquinho e bonito.",
			"Uma bebida quente resolve metade do problema.",
			"Sopa e cobertor, plano perfeito, {a}.",
			"Há de aquecer outra vez, é ter paciência."
		]
	}],
	hora_manha: [{
		id: "hora-manha-comeco-dia",
		topic: "Manhã cedo",
		openers: [
			"Bom dia, {b}! Dormiste bem?",
			"A manhã está fresquinha, sabe bem começar assim.",
			"Já tomei o pequeno-almoço e sinto-me com energia.",
			"Cedo assim, {aldeia} ainda está a acordar.",
			"Gosto desta calma antes de o dia arrancar a sério.",
			"Hoje acordei antes do despertador, imagina.",
			"O primeiro café do dia é sagrado para mim.",
			"Tenho o dia todo pela frente, quero aproveitá-lo bem."
		],
		replies: [
			"Bom dia! Dormi bem, agradeço a pergunta. E tu?",
			"Esta frescura da manhã é do melhor que há.",
			"Com energia logo cedo, o dia corre melhor.",
			"A terra a acordar tem um encanto especial.",
			"Acordar sem despertador é uma sorte rara.",
			"Esse primeiro café sabe sempre a recomeço.",
			"Bom dia para ti também, {a}."
		]
	}],
	hora_tarde: [{
		id: "hora-tarde-meio-dia",
		topic: "Durante a tarde",
		openers: [
			"A tarde está a passar depressa hoje, {b}.",
			"Depois do almoço custa sempre retomar o ritmo.",
			"Ainda tenho umas coisas para despachar esta tarde.",
			"A luz da tarde em {aldeia} é muito bonita.",
			"Um café a meio da tarde dá-me outro ânimo.",
			"O dia já vai a meio e ainda há tanto para fazer.",
			"Gosto de aproveitar a tarde para tratar do que falta.",
			"Esta hora pede um bocadinho de calma, não achas?"
		],
		replies: [
			"Passa a correr, é bem verdade.",
			"Depois do almoço o corpo pede descanso.",
			"Com calma despacha-se o que falta.",
			"A luz desta hora é mesmo especial.",
			"Esse café da tarde é quase obrigatório.",
			"Um bocadinho de calma faz maravilhas.",
			"Força aí, {a}, o dia já vai a meio."
		]
	}],
	hora_entardecer: [{
		id: "hora-entardecer-fim-dia",
		topic: "Entardecer",
		openers: [
			"O entardecer de hoje está qualquer coisa de bonito, {b}.",
			"A luz dourada desta hora muda tudo.",
			"É a minha hora preferida do dia, sem dúvida.",
			"O céu sobre {aldeia} está pintado de cores quentes.",
			"Depois de um dia cheio, este sossego sabe a prémio.",
			"Gosto de ver o dia a fechar-se devagarinho.",
			"As sombras compridas dão outra vida às ruas.",
			"Um passeio ao entardecer é o melhor remédio."
		],
		replies: [
			"Está lindo, sim, vale a pena parar para ver.",
			"Essa luz dourada é mágica.",
			"Também é a minha hora preferida.",
			"O céu assim parece uma pintura.",
			"Este sossego fecha o dia em beleza.",
			"Ver o dia acabar devagar acalma a cabeça.",
			"Um passeio agora sabe mesmo bem, {a}."
		]
	}],
	hora_noite: [{
		id: "hora-noite-descanso",
		topic: "À noite",
		openers: [
			"Boa noite, {b}. O dia já vai longo, não vai?",
			"A noite em {aldeia} é tão calma que se ouve tudo.",
			"Estava a pensar no dia de hoje antes de dormir.",
			"As estrelas estão bem visíveis esta noite.",
			"Depois do jantar, gosto de um bocadinho de sossego.",
			"Amanhã é outro dia, convém descansar bem.",
			"A rua está deserta e silenciosa a esta hora.",
			"Um chá quente antes de dormir sabe-me sempre bem."
		],
		replies: [
			"Boa noite! Longo, mas correu bem.",
			"Esse silêncio da noite é um descanso.",
			"Pensar no dia ajuda a arrumar a cabeça.",
			"Noite estrelada é sempre um espetáculo.",
			"Sossego depois do jantar é sagrado.",
			"Descansar bem é meio caminho para amanhã.",
			"Dorme bem, {a}, até amanhã."
		]
	}],
	local_cafe: [{
		id: "local-cafe-balcao",
		topic: "No café",
		openers: [
			"Este café sabe sempre bem, {b}. O costume?",
			"O café aqui de {local} tem o melhor ambiente da terra.",
			"Vim só beber um café rápido e já estou há meia hora à conversa.",
			"O cheiro a café acabado de fazer é irresistível.",
			"Gosto de me sentar junto à janela e ver quem passa.",
			"Aqui põe-se a conversa em dia com toda a gente.",
			"Um café e um bocadinho de conversa, não peço mais nada.",
			"Este é o meu cantinho preferido em {aldeia}."
		],
		replies: [
			"O costume, sim, já nem preciso de pedir.",
			"O ambiente aqui é mesmo acolhedor.",
			"Café rápido aqui nunca é rápido, pois não?",
			"Esse cheiro abre logo o apetite.",
			"Junto à janela vê-se a terra inteira a passar.",
			"Pôr a conversa em dia faz parte do ritual.",
			"Concordo, {a}, este cantinho é especial."
		]
	}],
	local_padaria: [{
		id: "local-padaria-pao-quente",
		topic: "Na padaria",
		openers: [
			"O pão acabado de sair do forno é outra coisa, {b}.",
			"Vim buscar pão para o pequeno-almoço, ainda está quente.",
			"O cheiro desta padaria sente-se da rua.",
			"Os bolos daqui de {local} são uma tentação diária.",
			"Hoje levo também um docinho, só porque sim.",
			"Pão fresco de manhã muda logo o dia.",
			"A fila aqui anda depressa, o atendimento é ótimo.",
			"Guardo sempre um pãozinho extra para o lanche."
		],
		replies: [
			"Pão quente com manteiga é um clássico imbatível.",
			"Esse cheiro chama qualquer um da rua.",
			"Os bolos daqui são mesmo difíceis de resistir.",
			"Um docinho de vez em quando sabe bem.",
			"Começar o dia com pão fresco é meio caminho andado.",
			"Atendimento rápido e simpático, concordo.",
			"Boa ideia, {a}, pão extra nunca é demais."
		]
	}],
	local_mercado: [{
		id: "local-mercado-bancas",
		topic: "No mercado",
		openers: [
			"O mercado está cheio de vida hoje, {b}.",
			"A fruta aqui de {local} tem outro sabor.",
			"Gosto de escolher os legumes um a um, com calma.",
			"Os produtos locais são os melhores, sem comparação.",
			"Hoje encontrei umas pechinchas ótimas nas bancas.",
			"O ambiente do mercado anima logo a manhã.",
			"Trago sempre a lista, mas acabo a comprar extras.",
			"Falar com quem vende faz parte do prazer de vir aqui."
		],
		replies: [
			"Está animado, sim, é dia de mercado a sério.",
			"Fruta da terra sabe sempre melhor.",
			"Escolher com calma evita desperdício.",
			"Produto local é qualidade garantida.",
			"Uma boa pechincha alegra qualquer um.",
			"Extras na lista acontecem a toda a gente.",
			"Essa conversa nas bancas é meio mercado, {a}."
		]
	}],
	local_praca: [{
		id: "local-praca-banco",
		topic: "Na praça",
		openers: [
			"A praça é o coração de {aldeia}, não achas, {b}?",
			"Sentei-me aqui um bocadinho só a ver o movimento.",
			"À sombra destas árvores está-se mesmo bem.",
			"É aqui que toda a gente se encontra, mais cedo ou mais tarde.",
			"A praça ao fim da tarde enche-se de vida.",
			"Gosto do som da fonte, acalma qualquer um.",
			"Este banco já ouviu conversas sem fim.",
			"Quando há festa, é aqui que tudo acontece."
		],
		replies: [
			"É mesmo o coração da terra, concordo.",
			"Ver o movimento daqui é um passatempo perfeito.",
			"À sombra sabe ainda melhor.",
			"Quem quer encontrar alguém vem à praça.",
			"Ao fim da tarde a praça ganha outra vida.",
			"O som da água é muito repousante.",
			"Este banco guarda histórias de {anos} anos, {a}."
		]
	}],
	local_praia: [{
		id: "local-praia-areia",
		topic: "Na praia",
		openers: [
			"Que bem se está aqui na praia, {b}.",
			"O som das ondas é a melhor banda sonora que há.",
			"A areia está quentinha, apetece ficar até tarde.",
			"Um mergulho agora sabia mesmo bem.",
			"A brisa do mar refresca sem arrefecer.",
			"Gosto de caminhar junto à água, com os pés na espuma.",
			"O horizonte aqui parece não ter fim.",
			"Dias de praia recarregam as baterias como nenhuns outros."
		],
		replies: [
			"Está-se mesmo bem, não apetece sair daqui.",
			"O som do mar acalma tudo.",
			"Areia quente e sol, combinação perfeita.",
			"Um mergulho era mesmo o que faltava.",
			"Esta brisa é uma delícia.",
			"Caminhar na espuma é um prazer simples.",
			"Baterias recarregadas, {a}, garantido."
		]
	}],
	local_igreja: [{
		id: "local-igreja-sino",
		topic: "Junto à igreja",
		openers: [
			"O sino da igreja marca as horas de {aldeia} inteira.",
			"Este largo junto à igreja é tão sossegado, {b}.",
			"A igreja é dos edifícios mais antigos da terra.",
			"Gosto da pedra antiga e dos detalhes da fachada.",
			"Em dias de festa, este largo enche-se de gente.",
			"O silêncio aqui dentro tem um peso especial.",
			"As flores junto à porta estão sempre bem tratadas.",
			"Passar por aqui faz parte do meu caminho diário."
		],
		replies: [
			"O sino ouve-se em toda a terra, é verdade.",
			"Este sossego sabe muito bem.",
			"Edifícios antigos guardam a memória do lugar.",
			"A fachada tem detalhes lindíssimos.",
			"Em festa, o largo ganha outra alegria.",
			"Há silêncios que dizem muito.",
			"Quem trata das flores faz um belo trabalho, {a}."
		]
	}],
	local_pesca: [{
		id: "local-pesca-cana",
		topic: "Na pesca",
		openers: [
			"Hoje o peixe está a picar bem, {b}?",
			"Pescar pede paciência, mas a espera compensa.",
			"O silêncio aqui junto à água é metade do prazer.",
			"Trouxe a cana e um lanche, estou com tudo para esperar.",
			"Cada pescador tem os seus truques e segredos.",
			"O nascer do sol visto daqui é um espetáculo.",
			"Mesmo sem apanhar nada, o tempo aqui sabe bem.",
			"A água está calma, perfeita para pescar."
		],
		replies: [
			"Está a picar, sim, hoje promete.",
			"Paciência é a alma da pesca.",
			"Esse silêncio vale tanto como o peixe.",
			"Com lanche e calma, espera-se bem.",
			"Segredos de pescador não se contam, pois não?",
			"O nascer do sol aqui é inesquecível.",
			"O importante é o tempo bem passado, {a}."
		]
	}],
	local_escola: [{
		id: "local-escola-recreio",
		topic: "Junto à escola",
		openers: [
			"O recreio está cheio de algazarra hoje, {b}.",
			"Ouvir a criançada a brincar traz boas memórias.",
			"A escola é onde {aldeia} guarda o seu futuro.",
			"À hora da saída, esta rua enche-se de vida.",
			"Aprender aqui, perto de casa, tem outro valor.",
			"Os trabalhos expostos nas janelas estão giríssimos.",
			"Quem ensina tem um papel enorme na terra.",
			"Lembro-me dos meus tempos de escola sempre que passo aqui."
		],
		replies: [
			"Algazarra de recreio é sinal de saúde.",
			"Essas memórias acompanham-nos a vida toda.",
			"O futuro da terra passa mesmo por aqui.",
			"À saída é uma festa, todos os dias.",
			"Perto de casa aprende-se com mais gosto.",
			"Os trabalhos das crianças têm uma graça única.",
			"Ensinar é uma missão bonita, {a}."
		]
	}],
	local_centro_saude: [{
		id: "local-centro-saude-consulta",
		topic: "No centro de saúde",
		openers: [
			"Vim a uma consulta de rotina, {b}, nada de grave.",
			"A sala de espera está cheia hoje.",
			"Ter {servico} aqui perto de casa dá outra tranquilidade.",
			"É importante fazer os rastreios a tempo e horas.",
			"O atendimento aqui costuma ser muito atencioso.",
			"Esperar pela vez pede paciência, mas faz parte.",
			"Cuidar da saúde é o melhor investimento que há.",
			"Trouxe os exames todos organizados numa pastinha."
		],
		replies: [
			"Rotina é bom sinal, ainda bem.",
			"Sala cheia é sinal de que o serviço é procurado.",
			"Perto de casa faz toda a diferença.",
			"Rastreios a tempo evitam problemas maiores.",
			"Atendimento atencioso acalma qualquer um.",
			"Saúde em primeiro lugar, sempre.",
			"Organização assim facilita tudo, {a}."
		]
	}],
	local_oficina_grafica: [{
		id: "local-oficina-grafica-impressao",
		topic: "Na oficina gráfica",
		openers: [
			"O cheiro a tinta e papel desta oficina é inconfundível, {b}.",
			"Ver uma impressão a sair da máquina é hipnotizante.",
			"Aqui fazem-se trabalhos com um rigor enorme.",
			"As cores têm de sair certinhas, nem um tom ao lado.",
			"Um cartaz bem impresso chama logo a atenção na rua.",
			"O trabalho de {profissao} pede olho e paciência.",
			"Cada folha conta, o desperdício aqui é levado a sério.",
			"Gosto de ver o antes e o depois de cada trabalho."
		],
		replies: [
			"Esse cheiro é a alma da oficina.",
			"A máquina a trabalhar prende o olhar, sim.",
			"Rigor aqui é palavra de ordem.",
			"Cores certas fazem toda a diferença.",
			"Um bom cartaz vê-se ao longe.",
			"Olho e paciência, bem dito, {a}.",
			"Aproveitar cada folha é sinal de bom ofício."
		]
	}],
	local_paragem_autocarro: [{
		id: "local-paragem-autocarro-espera",
		topic: "Na paragem do autocarro",
		openers: [
			"O autocarro está atrasado outra vez, {b}?",
			"Esperar aqui dá tempo para pôr a conversa em dia.",
			"Tenho o passe pronto, é só entrar quando ele chegar.",
			"Esta paragem serve {aldeia} inteira, é essencial.",
			"De manhã a fila aqui é sempre grande.",
			"Prefiro ir de autocarro a conduzir, vou muito mais à vontade.",
			"O horário novo até está bem pensado.",
			"Quando chove, esta cobertura sabe a pouco."
		],
		replies: [
			"Um bocadinho atrasado, mas já deve vir a caminho.",
			"A espera partilhada passa mais depressa.",
			"Com passe pronto é só entrar e sentar.",
			"Sem esta paragem, muita gente ficava apeada.",
			"De manhã é sempre uma animação aqui.",
			"Ir sem conduzir sabe mesmo bem.",
			"Uma cobertura maior fazia falta, {a}."
		]
	}],
	local_estacao_comboio: [{
		id: "local-estacao-comboio-plataforma",
		topic: "Na estação de comboio",
		openers: [
			"O comboio está quase a chegar, {b}, ouve-se ao longe.",
			"As estações têm um encanto próprio, de partidas e chegadas.",
			"Viajar de comboio é ver a paisagem a passar sem pressas.",
			"Esta estação liga {aldeia} ao resto do país.",
			"Gosto do som dos carris e do apito ao longe.",
			"Na plataforma há sempre abraços de despedida e de chegada.",
			"O bilhete já está comprado, é só esperar.",
			"Antigamente a estação era o centro de tudo por aqui."
		],
		replies: [
			"Já se ouve, sim, está a aproximar-se.",
			"Partidas e chegadas mexem sempre connosco.",
			"A paisagem da janela é meio viagem.",
			"Esta ligação é vital para a terra.",
			"O apito ao longe traz boas memórias.",
			"Abraços na plataforma dizem tudo sem palavras.",
			"Esperar com bilhete na mão é outra calma, {a}."
		]
	}],
	local_cais: [{
		id: "local-cais-barcos",
		topic: "No cais",
		openers: [
			"Os barcos aqui no cais balançam com uma calma bonita, {b}.",
			"O cheiro a maresia sente-se logo ao chegar.",
			"Ver os barcos a entrar e sair nunca cansa.",
			"O cais é onde {aldeia} se encontra com o mar.",
			"As redes estendidas a secar fazem parte da paisagem.",
			"Ao fim do dia, a luz sobre a água é um espetáculo.",
			"Quem trabalha no mar conhece cada maré de cor.",
			"Gosto de me sentar aqui só a ouvir a água nas pedras."
		],
		replies: [
			"Esse balanço dos barcos acalma qualquer um.",
			"Maresia é o perfume deste lugar.",
			"O movimento do cais nunca aborrece.",
			"Terra e mar encontram-se mesmo aqui.",
			"As redes a secar contam histórias de trabalho.",
			"A luz ao fim do dia é inesquecível.",
			"Ouvir a água nas pedras é terapia pura, {a}."
		]
	}],
	local_cemiterio: [{
		id: "local-cemiterio-memoria",
		topic: "No cemitério",
		openers: [
			"Vim deixar umas flores e ficar um bocadinho em silêncio.",
			"Este lugar guarda a memória de {aldeia}, {b}.",
			"Há nomes aqui que contam a história da terra inteira.",
			"O sossego daqui faz pensar no que realmente importa.",
			"Trazer flores é uma forma simples de não esquecer.",
			"Os ciprestes dão a este lugar uma solenidade própria.",
			"De vez em quando faz bem vir cá, sem pressas.",
			"Recordar quem cá esteve mantém as raízes vivas."
		],
		replies: [
			"Um momento de silêncio faz bem à alma.",
			"A memória da terra vive mesmo aqui.",
			"Cada nome tem uma história para contar.",
			"Pensar no essencial nunca é tempo perdido.",
			"Flores simples dizem muito.",
			"Este sossego tem uma dignidade própria.",
			"Raízes vivas mantêm a terra de pé, {a}."
		]
	}],
	local_casa: [{
		id: "local-casa-lar",
		topic: "Em casa",
		openers: [
			"Não há sítio como a nossa casa, {b}.",
			"Hoje apetece-me ficar por casa, sem sair para nada.",
			"Uma casa arranjada dá logo outra paz de espírito.",
			"O meu cantinho preferido é junto à janela.",
			"Receber visitas em casa sabe sempre bem.",
			"Pequenos toques mudam o ambiente de uma divisão.",
			"Em casa, o tempo passa de outra maneira.",
			"Gosto do silêncio bom das manhãs em casa."
		],
		replies: [
			"Casa é casa, não há comparação.",
			"Ficar por casa também é um plano ótimo.",
			"Arrumação traz mesmo outra paz.",
			"Um cantinho junto à janela é um tesouro.",
			"Receber bem é uma arte bonita.",
			"Pequenos toques, grande diferença.",
			"Esse silêncio da manhã é precioso, {a}."
		]
	}],
	local_agua: [{
		id: "local-agua-fonte",
		topic: "Junto à água",
		openers: [
			"A água daqui está fresquíssima, {b}.",
			"Ouvir a água a correr acalma logo a cabeça.",
			"Este ponto de água serve {aldeia} há muitos anos.",
			"Em dias de calor, parar aqui sabe a prémio.",
			"A água é um bem precioso, convém não desperdiçar.",
			"Gosto de encher a garrafa aqui antes de seguir caminho.",
			"O reflexo na água ao fim do dia é lindíssimo.",
			"Quem cuida deste sítio faz um trabalho importante."
		],
		replies: [
			"Água fresca assim sabe mesmo bem.",
			"O som da água é um calmante natural.",
			"Há lugares que servem a terra há gerações.",
			"Parar aqui refresca corpo e cabeça.",
			"Não desperdiçar água é dever de todos.",
			"Garrafa cheia e caminho feito.",
			"Esse reflexo merece uma fotografia, {a}."
		]
	}],
	local_luz: [{
		id: "local-luz-poste",
		topic: "Junto à luz da rua",
		openers: [
			"Esta luz nova ilumina a rua toda, {b}.",
			"Com boa iluminação, andar à noite é outra segurança.",
			"A luz amarelada dos postes antigos tinha o seu encanto.",
			"Reparaste como {aldeia} fica bonita iluminada à noite?",
			"Quando falta a luz, percebe-se logo a falta que faz.",
			"Luzes eficientes poupam energia e dinheiro.",
			"Este candeeiro marca o ponto de encontro da malta.",
			"A claridade aqui ajuda quem volta tarde para casa."
		],
		replies: [
			"Ilumina mesmo bem, nota-se a diferença.",
			"Segurança à noite é fundamental.",
			"A luz antiga tinha um charme próprio.",
			"A terra iluminada fica mesmo bonita.",
			"Sem luz, tudo fica mais difícil.",
			"Poupar energia é bom para todos.",
			"Pontos de encontro assim criam memórias, {a}."
		]
	}],
	bioma_costa: [{
		id: "bioma-costa-maresia",
		topic: "Vida na costa",
		openers: [
			"Viver junto ao mar muda a maneira de ver os dias, {b}.",
			"A maresia faz parte do ar que respiramos aqui.",
			"O ritmo das marés manda em muita coisa por cá.",
			"Quem nasce na costa nunca se afasta do mar por muito tempo.",
			"O horizonte aberto dá uma sensação de liberdade enorme.",
			"Em {aldeia}, o mar é vizinho, trabalho e paisagem.",
			"Os dias de vento forte lembram a força do oceano.",
			"Não trocava esta costa por nada deste mundo."
		],
		replies: [
			"O mar molda mesmo quem vive junto dele.",
			"Maresia no ar é sinal de casa.",
			"As marés mandam e nós obedecemos.",
			"Quem é da costa volta sempre.",
			"Horizonte aberto liberta a cabeça.",
			"Mar como vizinho é um privilégio raro.",
			"Esta costa é um tesouro, {a}."
		]
	}],
	bioma_montanha: [{
		id: "bioma-montanha-altura",
		topic: "Vida na montanha",
		openers: [
			"Daqui de cima, {aldeia} vê-se inteirinha, {b}.",
			"O ar da montanha é mais puro e mais fresco.",
			"Subir estas encostas mantém qualquer um em forma.",
			"As vistas daqui compensam cada passo da subida.",
			"Na montanha, o tempo muda num instante.",
			"O silêncio das alturas é difícil de encontrar noutro sítio.",
			"Quem vive cá em cima conhece cada trilho de cor.",
			"A pedra e o verde dominam esta paisagem."
		],
		replies: [
			"A vista daqui de cima é de cortar a respiração.",
			"Ar puro assim não tem preço.",
			"Encostas destas são um ginásio natural.",
			"Cada subida tem a sua recompensa.",
			"Na montanha convém estar sempre com atenção ao céu.",
			"Esse silêncio das alturas é único.",
			"Conhecer os trilhos é conhecer a terra, {a}."
		]
	}],
	bioma_planicie: [{
		id: "bioma-planicie-campos",
		topic: "Vida na planície",
		openers: [
			"Estes campos a perder de vista dão uma calma enorme, {b}.",
			"Na planície, o céu parece maior do que em qualquer sítio.",
			"A terra plana é generosa para quem a trabalha.",
			"Ver o sol nascer sobre os campos é um ritual bonito.",
			"Aqui em {aldeia}, o horizonte nunca se fecha.",
			"Os caminhos direitos entre campos convidam a passear.",
			"Cada estação pinta a planície de uma cor nova.",
			"O vento corre livre por estes campos abertos."
		],
		replies: [
			"Campos assim acalmam só de olhar.",
			"Céu grande, cabeça leve.",
			"Terra generosa recompensa quem a cuida.",
			"Nascer do sol nos campos é inesquecível.",
			"Horizonte aberto é liberdade pura.",
			"Passear por estes caminhos sabe muito bem.",
			"A planície muda de cor e nunca cansa, {a}."
		]
	}],
	bioma_floresta: [{
		id: "bioma-floresta-arvoredo",
		topic: "Vida na floresta",
		openers: [
			"Entrar neste arvoredo é entrar noutro mundo, {b}.",
			"O cheiro a terra e folhas é inconfundível.",
			"À sombra das árvores, o calor nunca aperta tanto.",
			"Ouvir os pássaros aqui dentro é um concerto diário.",
			"A floresta protege {aldeia} e dá-lhe vida.",
			"Cada trilho entre as árvores guarda uma surpresa.",
			"Cuidar da floresta é cuidar do futuro de todos.",
			"A luz filtrada pelas copas faz desenhos no chão."
		],
		replies: [
			"É mesmo outro mundo, mais calmo.",
			"Esse cheiro a floresta é único.",
			"Sombra de árvore é o melhor ar condicionado.",
			"Concerto de pássaros não tem preço.",
			"Floresta viva, terra viva.",
			"Trilhos assim convidam a explorar.",
			"Proteger a floresta é proteger-nos, {a}."
		]
	}],
	estacao_primavera: [{
		id: "estacao-primavera-flores",
		topic: "Primavera",
		openers: [
			"A primavera chegou e {aldeia} encheu-se de flores, {b}.",
			"Os dias estão a crescer, nota-se bem a diferença.",
			"Este cheiro a flores novas anima qualquer um.",
			"É tempo de semear e de cuidar das hortas.",
			"As andorinhas já voltaram, reparaste?",
			"Com {temperatura}, apetece estar na rua o dia todo.",
			"A luz da primavera tem uma leveza especial.",
			"Tudo renasce nesta altura do ano."
		],
		replies: [
			"Flores por todo o lado, está lindo.",
			"Dias maiores sabem mesmo bem.",
			"Esse perfume de primavera é inconfundível.",
			"Semear agora é colher mais tarde.",
			"Andorinhas de volta são sinal de bom tempo.",
			"Rua e sol, combinação perfeita.",
			"Renascimento é a palavra certa, {a}."
		]
	}],
	estacao_verao: [{
		id: "estacao-verao-dias-longos",
		topic: "Verão",
		openers: [
			"O verão traz dias longos e noites amenas, {b}.",
			"Com {temperatura}, só apetece sombra e bebidas frescas.",
			"As festas de verão animam {aldeia} inteira.",
			"É a estação de estar na rua até tarde.",
			"A fruta de verão é a mais saborosa do ano.",
			"Noites de verão pedem conversa ao fresco.",
			"O sol põe-se tarde e o dia rende o dobro.",
			"Verão é sinónimo de liberdade, não achas?"
		],
		replies: [
			"Dias longos são o melhor do verão.",
			"Sombra e frescura, é o plano.",
			"Festas de verão juntam a terra toda.",
			"Estar na rua até tarde sabe a férias.",
			"Fruta de verão não tem rival.",
			"Conversa ao fresco fecha o dia em beleza.",
			"Liberdade é mesmo a palavra, {a}."
		]
	}],
	estacao_outono: [{
		id: "estacao-outono-folhas",
		topic: "Outono",
		openers: [
			"As folhas a cair anunciam o outono em {aldeia}, {b}.",
			"As cores desta estação são as mais bonitas do ano.",
			"É tempo de castanhas e de serões mais caseiros.",
			"Os dias encurtam e a luz fica mais dourada.",
			"Com {temperatura}, já apetece um casaco leve.",
			"O cheiro a terra molhada é típico desta altura.",
			"A vindima e as colheitas marcam o ritmo do outono.",
			"Há uma melancolia boa nesta estação, não achas?"
		],
		replies: [
			"Folhas no chão, outono confirmado.",
			"Dourados e vermelhos por todo o lado, lindo.",
			"Castanhas e serão caseiro, combinação perfeita.",
			"Luz dourada de outono é especial.",
			"Casaco leve já faz falta, sim.",
			"Terra molhada cheira a recomeço.",
			"Essa melancolia boa faz parte, {a}."
		]
	}],
	estacao_inverno: [{
		id: "estacao-inverno-seroes",
		topic: "Inverno",
		openers: [
			"O inverno pede serões em casa e bebidas quentes, {b}.",
			"Com {temperatura}, sair à rua custa um bocadinho.",
			"Os dias curtos fazem a noite chegar cedo a {aldeia}.",
			"Uma lareira acesa muda logo o ambiente.",
			"É a estação das sopas bem apuradas.",
			"O frio lá fora faz a casa parecer ainda mais acolhedora.",
			"Gosto do sossego próprio desta altura do ano.",
			"Cobertor, livro e chá: o meu inverno ideal."
		],
		replies: [
			"Serões caseiros são o melhor do inverno.",
			"Com este frio, rua só por necessidade.",
			"Noite cedo convida ao descanso.",
			"Lareira acesa é meio abraço.",
			"Sopa apurada aquece corpo e alma.",
			"Casa acolhedora sabe ainda melhor no inverno.",
			"Esse trio é perfeito, {a}."
		]
	}]
};
// src/agents/dialogueLibraryB.ts
var DIALOGUE_SCENES_B = {
	trabalho: [
		{
			id: "trabalho-dia-cheio",
			topic: "Dia de trabalho",
			openers: [
				"Hoje o trabalho não deu descanso, {b}.",
				"Tive um dia cheio, mas consegui despachar quase tudo.",
				"A lista de tarefas parecia não ter fim esta manhã.",
				"Há dias em que mal levanto a cabeça e já é hora de sair.",
				"O ritmo hoje foi puxado do princípio ao fim.",
				"Ainda tenho duas coisas pendentes para amanhã.",
				"Quando o dia corre bem, até o cansaço sabe a pouco."
			],
			replies: [
				"Amanhã tenta começar pelo mais difícil, costuma aliviar.",
				"Isso merece uma pausa a sério ao fim do dia.",
				"Pelo menos ficou o essencial tratado.",
				"Há semanas assim, depois acalma.",
				"Não deixes que o trabalho te coma o resto do dia.",
				"Se precisares de ajuda com alguma tarefa, diz.",
				"Um dia de cada vez, {a}."
			]
		},
		{
			id: "trabalho-orgulho",
			topic: "Orgulho no trabalho",
			openers: [
				"Hoje correu tudo como eu queria no trabalho.",
				"Recebi um elogio que me soube mesmo bem.",
				"Finalmente terminei aquela tarefa que andava a arrastar-se.",
				"Gosto de ver o resultado do meu esforço no fim do dia.",
				"Houve um problema complicado e consegui resolvê-lo.",
				"Sinto que estou a ficar melhor naquilo que faço.",
				"Trabalhar com gosto faz toda a diferença."
			],
			replies: [
				"Mereces esse reconhecimento, tens-te esforçado.",
				"É bom ver-te com esse ânimo.",
				"Conta lá como resolveste isso.",
				"Quem faz bem feito não precisa de apregoar.",
				"Isso também inspira quem trabalha contigo.",
				"Guarda esse dia na memória para os dias maus.",
				"Continua assim, {a}."
			]
		},
		{
			id: "trabalho-dificuldades",
			topic: "Dificuldades no trabalho",
			openers: [
				"No trabalho anda tudo atrasado e ninguém sabe porquê.",
				"Falta material outra vez, assim não há quem avance.",
				"Tive uma conversa difícil com um colega hoje.",
				"Às vezes sinto que faço o dobro e ninguém repara.",
				"As instruções mudam a toda a hora, é uma confusão.",
				"Hoje quase desisti a meio de uma tarefa.",
				"Há dias em que o trabalho pesa mais do que devia."
			],
			replies: [
				"Respira, isso resolve-se passo a passo.",
				"Falar com calma costuma desbloquear metade dos problemas.",
				"Não carregues sem ajuda o que é de todos.",
				"Amanhã pode ser bem diferente, vais ver.",
				"Se a carga é injusta, vale a pena dizê-lo.",
				"Pede ajuda antes de chegares ao limite.",
				"Estou aqui se precisares de desabafar, {a}."
			]
		},
		{
			id: "trabalho-planos",
			topic: "Planos de trabalho",
			openers: [
				"Quero organizar melhor a semana que vem.",
				"Ando a pensar em aprender uma tarefa nova.",
				"Se pudesse, mudava a ordem das minhas tarefas.",
				"Tenho uma ideia para pouparmos tempo no trabalho.",
				"O meu objetivo é {objetivo}, nem que demore.",
				"Preciso de pôr as prioridades no papel.",
				"Amanhã começo cedo para adiantar serviço."
			],
			replies: [
				"Boa, um plano simples já ajuda imenso.",
				"Aprender coisas novas mantém a cabeça fresca.",
				"Partilha a ideia, pode resultar.",
				"Com calma chegas lá.",
				"Não tentes fazer tudo no mesmo dia.",
				"Se começares cedo, avisa-me e faço-te companhia no caminho.",
				"Gosto de te ver com planos, {a}."
			]
		},
		{
			id: "trabalho-colegas",
			topic: "Colegas de trabalho",
			openers: [
				"Os colegas hoje estavam bem-dispostos.",
				"Trabalhar em equipa corre melhor do que eu esperava.",
				"Há um colega novo que ainda está a ambientar-se.",
				"Às vezes uma boa conversa resolve mais que uma reunião.",
				"Aprendi um truque novo com um colega mais experiente.",
				"Quando todos puxam para o mesmo lado, nota-se.",
				"Gosto do ambiente onde trabalho, na maior parte dos dias."
			],
			replies: [
				"Um bom ambiente vale ouro.",
				"Ajuda o colega novo, todos já passámos por isso.",
				"Esses truques aprendem-se é com quem sabe.",
				"Equipa que se entende faz o dobro.",
				"Isso também é mérito teu.",
				"Que continue assim por muito tempo.",
				"Conta-me mais, {a}."
			]
		}
	],
	profissao_pesca: [{
		id: "pesca-mar-madrugada",
		topic: "Pesca e mar",
		openers: [
			"Saí ainda de noite, o mar estava calmo como um espelho.",
			"Hoje a pesca rendeu pouco, mas o nascer do sol compensou.",
			"O vento virou a meio da manhã e tivemos de voltar.",
			"As redes precisam de remendo antes da próxima saída.",
			"Há dias em que o peixe simplesmente não aparece.",
			"O cheiro a maré fica na roupa o dia inteiro.",
			"Quem vive da pesca aprende a ler o céu."
		],
		replies: [
			"O mar dá e o mar tira, já se sabe.",
			"Tem cuidado lá fora, o tempo muda depressa.",
			"Um dia fraco hoje, amanhã pode ser farto.",
			"Remendar redes também é trabalho de paciência.",
			"Deve ser bonito ver o dia nascer da água.",
			"{aldeia} deve muito a quem sai para o mar.",
			"Descansa agora, mereces."
		]
	}],
	profissao_padaria: [{
		id: "padaria-forno-madrugada",
		topic: "Padaria e forno",
		openers: [
			"O forno acende-se ainda a aldeia dorme.",
			"Hoje a massa levedou mesmo no ponto.",
			"O cheiro a pão quente atrai gente de longe.",
			"Farinha nas mãos e farinha no ar, é o meu dia a dia.",
			"Há quem venha só pelo pão ainda morno.",
			"Se o forno falha, falha o pequeno-almoço de muita gente.",
			"Cada fornada tem o seu feitio, por mais igual que pareça."
		],
		replies: [
			"Acordar com cheiro a pão é meio caminho andado.",
			"Nota-se o cuidado em cada fornada.",
			"A madrugada deve custar, mas o resultado vê-se.",
			"Pão morno não espera por ninguém.",
			"É um ofício antigo e bonito.",
			"Guarda-me um pão bem cozido um dia destes.",
			"{aldeia} agradece esse esforço diário."
		]
	}],
	profissao_cafe: [{
		id: "cafe-balcao-conversas",
		topic: "Café e balcão",
		openers: [
			"Ao balcão ouve-se de tudo um pouco.",
			"Há clientes que vêm mais pela conversa do que pelo café.",
			"A máquina hoje portou-se bem, sem birras.",
			"O movimento da manhã é sempre o mais apressado.",
			"Sei de cor o pedido de metade da aldeia.",
			"Um café bem tirado tem o seu segredo.",
			"Entre um pedido e outro, vou sabendo as novidades."
		],
		replies: [
			"Quem está ao balcão conhece a aldeia toda.",
			"Uma boa conversa também se serve à chávena.",
			"Isso é memória de quem gosta do que faz.",
			"A pressa da manhã deve ser um corrupio.",
			"Um dia destes passo por lá com calma.",
			"És meio anfitrião, meio ouvinte.",
			"Que nunca falte clientela bem-disposta."
		]
	}],
	profissao_mercado: [{
		id: "mercado-banca-frescos",
		topic: "Mercado e banca",
		openers: [
			"Montei a banca cedo para apanhar os primeiros clientes.",
			"Hoje os produtos frescos voaram num instante.",
			"Quem regateia com um sorriso costuma levar vantagem.",
			"Arrumar a banca com gosto atrai o olhar de quem passa.",
			"Há dias de muito movimento e dias de olhar para o relógio.",
			"Conheço os gostos de quem cá vem todas as semanas.",
			"O mercado é onde a aldeia se encontra sem combinar."
		],
		replies: [
			"Uma banca bonita vende metade sozinha.",
			"Isso de conhecer os clientes faz a diferença.",
			"Regatear faz parte do ritual.",
			"Nos dias fracos, aproveita para conversar.",
			"Produtos frescos sabem a outro nível.",
			"O mercado dá vida a {aldeia}.",
			"Boas vendas para amanhã também."
		]
	}],
	profissao_saude: [{
		id: "saude-cuidar-pessoas",
		topic: "Saúde e cuidar",
		openers: [
			"Hoje foi um dia de muito cuidar e pouca pausa.",
			"Às vezes uma palavra calma ajuda tanto como o remédio.",
			"Há casos que ficam na cabeça depois de sair.",
			"Prevenir continua a ser o melhor tratamento.",
			"Quem procura ajuda merece ser ouvido sem pressa.",
			"O corpo avisa, é preciso aprender a escutá-lo.",
			"Cuidar dos outros também exige cuidar de nós."
		],
		replies: [
			"É um trabalho de enorme responsabilidade.",
			"A tua calma transmite confiança.",
			"Não esqueças de descansar também.",
			"Quem é bem atendido não esquece.",
			"{aldeia} tem sorte em contar contigo.",
			"Ouvir sem pressa já é meio tratamento.",
			"Agradeço-te por cuidares de todos nós."
		]
	}],
	profissao_ensino: [{
		id: "ensino-sala-aula",
		topic: "Ensino e alunos",
		openers: [
			"Hoje a turma estava cheia de perguntas boas.",
			"Ver um aluno perceber finalmente a matéria não tem preço.",
			"Preparei uma atividade nova, vamos ver como corre.",
			"Há dias em que ensinar é mais ouvir do que falar.",
			"Cada criança aprende ao seu ritmo.",
			"A paciência é a minha ferramenta principal.",
			"No fim do dia, a cabeça vem cheia de vozes."
		],
		replies: [
			"Ensinar é semear para o futuro.",
			"Esses momentos devem saber muito bem.",
			"A tua paciência nota-se de longe.",
			"Os alunos têm sorte contigo.",
			"Uma boa pergunta vale meia aula.",
			"Descansa a voz e a cabeça hoje.",
			"{aldeia} cresce com o teu trabalho."
		]
	}],
	profissao_grafica: [{
		id: "grafica-tinta-papel",
		topic: "Gráfica e impressão",
		openers: [
			"Hoje acertei as cores à primeira, coisa rara.",
			"O cheiro a tinta fresca já faz parte de mim.",
			"Um milímetro fora do sítio estraga o trabalho todo.",
			"Há encomendas que pedem um cuidado redobrado.",
			"Ver a folha sair impressa continua a dar-me gosto.",
			"A máquina hoje trabalhou sem um queixume.",
			"Papel, tinta e paciência: é a receita do ofício."
		],
		replies: [
			"Esse rigor nota-se no resultado final.",
			"Acertar cores é arte e técnica.",
			"Deve ser satisfatório ver o trabalho pronto.",
			"Um milímetro faz mesmo a diferença.",
			"É um ofício de olhos atentos.",
			"Que as encomendas nunca faltem.",
			"Mostra-me um dia um trabalho teu."
		]
	}],
	profissao_construcao: [{
		id: "construcao-obra-parede",
		topic: "Construção e obra",
		openers: [
			"Hoje levantámos mais uma parede, está a ganhar forma.",
			"O trabalho na obra começa com o sol e acaba com ele.",
			"Medir duas vezes para cortar uma, é a regra.",
			"O pó da obra acompanha-me até casa.",
			"Ver uma casa nascer do chão é uma coisa bonita.",
			"Há dias em que o corpo pede descanso à força.",
			"Cada tijolo no sítio certo conta."
		],
		replies: [
			"É trabalho duro e essencial.",
			"A obra a crescer dá gosto de ver.",
			"Tem cuidado com as costas e com as alturas.",
			"Essa regra evita muitos dissabores.",
			"Quem constrói deixa marca em {aldeia}.",
			"Descansa bem logo à noite.",
			"Um dia mostras-me o resultado final."
		]
	}],
	profissao_agricultura: [{
		id: "agricultura-terra-estacoes",
		topic: "Agricultura e terra",
		openers: [
			"A terra pede água, o céu é que decide.",
			"Hoje semeei a pensar na colheita daqui a meses.",
			"Quem trabalha a terra vive ao ritmo das estações.",
			"As mãos na terra acalmam a cabeça.",
			"Há pragas que aparecem sem avisar e dão cabo de tudo.",
			"O que colho sabe melhor por ser fruto do meu esforço.",
			"Madrugar para o campo já é hábito antigo."
		],
		replies: [
			"A paciência de quem semeia é uma lição.",
			"Que o tempo ajude este ano.",
			"Comer do que se cultiva não tem comparação.",
			"A terra retribui a quem a trata bem.",
			"Deve ser duro quando a colheita falha.",
			"{aldeia} vive também do teu trabalho.",
			"Descansa à sombra quando o sol apertar."
		]
	}],
	profissao_transportes: [{
		id: "transportes-estrada-horarios",
		topic: "Transportes e estrada",
		openers: [
			"Hoje fiz o percurso todo sem um atraso.",
			"A estrada ensina a ter paciência.",
			"Há passageiros que já conheço pelo nome.",
			"O trânsito à saída da aldeia anda cada vez pior.",
			"Cumprir horários com mau tempo é um desafio.",
			"Gosto de ver a paisagem mudar ao longo do caminho.",
			"Um veículo bem tratado raramente deixa ficar mal."
		],
		replies: [
			"Quem depende de ti agradece a pontualidade.",
			"Conduzir com calma é meio caminho.",
			"Essas caras conhecidas fazem companhia.",
			"Tem cuidado nos dias de chuva.",
			"A estrada também cansa, descansa quando puderes.",
			"Ligas a {aldeia} ao resto do mundo.",
			"Boa viagem na próxima saída."
		]
	}],
	profissao_agua_luz: [{
		id: "agua-luz-reparacoes",
		topic: "Água, luz e reparações",
		openers: [
			"Hoje reparei uma fuga que andava a dar dores de cabeça.",
			"Quando falta a luz, o telefone não pára de tocar.",
			"Trabalhar com eletricidade pede respeito e atenção.",
			"Há avarias que se resolvem em minutos, outras levam o dia.",
			"A água e a luz são coisas que só se notam quando faltam.",
			"Levo sempre ferramentas a mais, nunca se sabe.",
			"Deixar tudo a funcionar dá uma satisfação enorme."
		],
		replies: [
			"És a pessoa a quem todos recorrem na aflição.",
			"Segurança primeiro, sempre.",
			"Uma fuga resolvida poupa muita água.",
			"Deve ser ingrato só ser lembrado nas avarias.",
			"{aldeia} funciona melhor contigo por perto.",
			"Agradeço-te a rapidez de sempre.",
			"Que hoje não haja emergências."
		]
	}],
	profissao_comercio: [{
		id: "comercio-loja-clientes",
		topic: "Comércio e loja",
		openers: [
			"Hoje a loja teve um movimento acima do habitual.",
			"Arrumar as prateleiras com gosto faz vender melhor.",
			"Há clientes que vêm só para conversar um bocadinho.",
			"As contas do fim do mês pedem sempre atenção.",
			"Conhecer quem entra pelo nome muda tudo.",
			"Uma montra bonita chama quem passa na rua.",
			"Vender bem é também saber aconselhar."
		],
		replies: [
			"Um bom atendimento faz voltar.",
			"A montra é o cartão de visita da loja.",
			"Essas conversas também fazem parte do negócio.",
			"Que o movimento continue assim.",
			"Aconselhar bem cria confiança.",
			"O comércio dá vida às ruas de {aldeia}.",
			"Boas contas no fim do mês."
		]
	}],
	profissao_estudante: [{
		id: "estudante-estudo-exames",
		topic: "Estudo e exames",
		openers: [
			"Tenho um exame a aproximar-se e a matéria é muita.",
			"Estudar em grupo rende mais do que estudar sem companhia.",
			"Há matérias que me prendem e outras que custam a entrar.",
			"Organizei os apontamentos, já me sinto com mais descanso.",
			"O futuro ainda está em aberto, e isso tanto assusta como anima.",
			"Hoje aprendi uma coisa que me deixou a pensar.",
			"Entre aulas e estudo, sobra pouco tempo livre."
		],
		replies: [
			"Estuda com calma, um tema de cada vez.",
			"Vais sair-te bem, tens-te aplicado.",
			"O futuro constrói-se aos poucos.",
			"Aprender coisas novas é um privilégio.",
			"Não esqueças de descansar a cabeça.",
			"Se precisares de silêncio para estudar, diz.",
			"{aldeia} orgulha-se de quem estuda."
		]
	}],
	profissao_reformado: [{
		id: "reformado-ritmo-calmo",
		topic: "Reforma e ritmo calmo",
		openers: [
			"Agora o relógio já não manda em mim.",
			"Trabalhei muitos anos, agora colho o descanso.",
			"As manhãs sem pressa sabem a liberdade.",
			"Tenho tempo para o que antes ficava sempre para depois.",
			"A reforma não é parar, é mudar de ritmo.",
			"Gosto de ver a aldeia acordar sem ter de correr.",
			"Há dias em que sinto falta do bulício do trabalho."
		],
		replies: [
			"Mereces esse descanso, foram muitos anos.",
			"Um ritmo calmo faz bem à saúde.",
			"Aproveita o tempo para o que te dá gosto.",
			"A tua experiência continua a valer muito.",
			"Essa liberdade soube a conquista.",
			"Conta-me histórias desses tempos um dia.",
			"{aldeia} gosta de te ver por aí sem pressas."
		]
	}],
	profissao_sem_trabalho: [{
		id: "sem-trabalho-procura",
		topic: "À procura de trabalho",
		openers: [
			"Continuo à procura de trabalho, sem baixar os braços.",
			"Enviei mais uma candidatura hoje de manhã.",
			"Os dias sem rotina custam a passar.",
			"Quero muito voltar a sentir-me útil.",
			"Há momentos de desânimo, mas não desisto.",
			"Ando a aprender coisas novas enquanto espero.",
			"Uma oportunidade pequena já mudava muita coisa."
		],
		replies: [
			"Não desistas, a tua vez há de chegar.",
			"Se souber de alguma vaga, aviso-te logo.",
			"Aprender enquanto esperas é uma boa aposta.",
			"O teu valor não depende de um emprego.",
			"Conta comigo para o que precisares.",
			"Dias melhores virão, {a}.",
			"{aldeia} está do teu lado."
		]
	}],
	temperamento_calmo: [{
		id: "calmo-sem-pressas",
		topic: "Calma e paciência",
		openers: [
			"Prefiro fazer as coisas sem pressas, sai melhor.",
			"Quando há confusão, respiro fundo e espero.",
			"A pressa raramente ajuda em alguma coisa.",
			"Gosto de ouvir até ao fim antes de responder.",
			"Um passo de cada vez e chega-se lá.",
			"O silêncio também faz parte da conversa.",
			"Não vale a pena perder a cabeça por pouco."
		],
		replies: [
			"A tua calma contagia quem está perto.",
			"Tens razão, a pressa só atrapalha.",
			"Ouvir até ao fim é raro e valioso.",
			"Contigo as conversas correm melhor.",
			"Vou tentar seguir esse exemplo.",
			"Essa paciência resolve metade dos problemas.",
			"É bom estar na tua companhia, {a}."
		]
	}],
	temperamento_impulsivo: [{
		id: "impulsivo-agir-ja",
		topic: "Agir sem pensar",
		openers: [
			"Quando me dá na cabeça, faço logo.",
			"Pensar demais só me trava, prefiro avançar.",
			"Ontem falei sem pensar e arrependi-me logo a seguir.",
			"A paciência não é o meu forte, confesso.",
			"Se é para fazer, que seja já.",
			"Às vezes a minha impulsividade mete-me em sarilhos.",
			"Esperar custa-me mais do que errar."
		],
		replies: [
			"Um bocadinho de pausa não te fazia mal.",
			"Pelo menos reconheces quando exageras.",
			"A tua energia também empurra os outros.",
			"Respira antes de responder, ajuda.",
			"Errar depressa também ensina.",
			"Conta até dez da próxima vez.",
			"Gosto da tua franqueza, {a}."
		]
	}],
	temperamento_melancolico: [{
		id: "melancolico-dias-cinzentos",
		topic: "Dias cinzentos",
		openers: [
			"Há dias em que acordo com um peso no peito.",
			"Penso muito no que já passou e não volta.",
			"A saudade aperta sem avisar.",
			"Nem sempre consigo explicar esta tristeza mansa.",
			"Olho para a paisagem e fico a divagar.",
			"Há memórias que me visitam sem serem chamadas.",
			"Às vezes só preciso de um pouco de silêncio."
		],
		replies: [
			"Estou aqui, sem pressa de te animar à força.",
			"A saudade também é uma forma de amor.",
			"Falar ajuda, quando quiseres.",
			"Esses dias também fazem parte da vida.",
			"Queres dar uma volta comigo para arejar?",
			"Não tens de carregar isso em silêncio.",
			"A tua sensibilidade é uma qualidade, {a}."
		]
	}],
	temperamento_alegre: [{
		id: "alegre-boa-disposicao",
		topic: "Boa disposição",
		openers: [
			"Hoje acordei com vontade de rir de tudo.",
			"Uma boa gargalhada resolve meio dia.",
			"Gosto de espalhar boa disposição por onde passo.",
			"Até nos dias maus procuro um motivo para sorrir.",
			"A vida é curta para andar sempre de cara fechada.",
			"Contar uma piada e ver os outros rir sabe-me bem.",
			"O sol a nascer já me põe de bom humor."
		],
		replies: [
			"O teu riso é contagiante.",
			"Contigo o dia fica mais leve.",
			"Essa alegria faz falta a muita gente.",
			"Conta lá essa piada outra vez.",
			"É bom ver-te assim.",
			"{aldeia} fica mais alegre contigo.",
			"Nunca percas esse brilho, {a}."
		]
	}],
	temperamento_reservado: [{
		id: "reservado-poucas-palavras",
		topic: "Poucas palavras",
		openers: [
			"Não sou de grandes conversas, prefiro ouvir.",
			"Guardo muito para mim, é o meu feitio.",
			"Falo pouco, mas quando falo é a sério.",
			"Multidões cansam-me, prefiro grupos pequenos.",
			"O meu silêncio não é distância, é só o meu jeito.",
			"Demoro a confiar, mas depois é para valer.",
			"Gosto da minha companhia e do meu canto."
		],
		replies: [
			"Respeito o teu ritmo, sem forçar.",
			"Quem te conhece sabe o teu valor.",
			"Ouvir bem também é uma virtude.",
			"Não precisas de falar muito para seres boa companhia.",
			"A confiança constrói-se devagar.",
			"Estou aqui quando quiseres conversar.",
			"Gosto de ti assim mesmo, {a}."
		]
	}],
	temperamento_sociavel: [{
		id: "sociavel-gente-nova",
		topic: "Gostar de gente",
		openers: [
			"Adoro conhecer gente nova e ouvir histórias.",
			"Uma mesa cheia de amigos é o meu programa ideal.",
			"Não consigo passar por alguém sem cumprimentar.",
			"Conversar dá-me energia para o resto do dia.",
			"Gosto de juntar pessoas que ainda não se conhecem.",
			"Sem companhia em casa fico logo com tédio.",
			"Cada pessoa tem uma história que vale a pena ouvir."
		],
		replies: [
			"Contigo ninguém fica de fora.",
			"Essa facilidade com pessoas é um dom.",
			"{aldeia} junta-se à tua volta.",
			"És o elo que liga muita gente.",
			"As tuas mesas são sempre as mais animadas.",
			"Um cumprimento teu alegra o dia de qualquer um.",
			"Continua a juntar-nos, {a}."
		]
	}],
	relacao_nova: [{
		id: "nova-conhecer-melhor",
		topic: "Conhecer alguém",
		openers: [
			"Ainda nos estamos a conhecer, {b}, conta-me de ti.",
			"O que te trouxe até {aldeia}?",
			"Gosto de {gosto}, e tu, do que gostas?",
			"É bom cruzar-me contigo por aqui.",
			"Há quanto tempo vives por estas bandas?",
			"O que fazes nos teus tempos livres?",
			"Espero que sintas boa receção por cá."
		],
		replies: [
			"Também quero conhecer-te melhor.",
			"Vim por {motivo} e acabei por ficar.",
			"Partilhamos esse gosto, pelos vistos.",
			"A aldeia tem-me acolhido bem.",
			"Ainda estou a descobrir os cantos todos.",
			"Nos tempos livres dedico-me a {gostoB}.",
			"Agradeço a simpatia, {a}."
		]
	}, {
		id: "nova-primeiras-impressoes",
		topic: "Primeiras impressões",
		openers: [
			"Confesso que me causaste boa impressão.",
			"Ainda não sei bem o que pensar de ti, no bom sentido.",
			"Tens um jeito calmo que me agrada.",
			"Pareces conhecer bem toda a gente por aqui.",
			"Gostava de conversar contigo mais vezes.",
			"O que achas de {aldeia} até agora?",
			"Se precisares de alguma coisa, já sabes onde me encontrar."
		],
		replies: [
			"A impressão foi mútua.",
			"Com o tempo vais conhecendo-me.",
			"A calma ajuda a pensar melhor.",
			"Conheço alguns, outros ainda vou conhecendo.",
			"Combinamos uma conversa com calma um dia destes.",
			"Estou a gostar mais do que esperava.",
			"Agradeço a disponibilidade."
		]
	}],
	relacao_amizade: [{
		id: "amizade-confianca-antiga",
		topic: "Amizade de confiança",
		openers: [
			"Contigo posso falar de tudo, {b}.",
			"Já passámos por tanta coisa juntos.",
			"A tua amizade é das melhores coisas que tenho.",
			"Quando preciso, sei que posso contar contigo.",
			"Lembraste daquela vez em que nos rimos até doer a barriga?",
			"Um amigo a sério aparece nos dias maus.",
			"Agradeço-te estares sempre por perto."
		],
		replies: [
			"A confiança é recíproca.",
			"Essas memórias guardam-se para sempre.",
			"Amigos assim são raros.",
			"Podes contar comigo, sempre.",
			"Como esquecer? Foi um dia e tanto.",
			"Nos dias maus e nos bons, cá estou.",
			"Não tens de agradecer, {a}."
		]
	}, {
		id: "amizade-planos-juntos",
		topic: "Planos entre amigos",
		openers: [
			"Temos de combinar qualquer coisa este fim de semana.",
			"Que tal um passeio sem destino marcado?",
			"Há muito que não fazemos nada juntos.",
			"Podíamos juntar mais gente e fazer um piquenique.",
			"Apetece-me uma tarde de conversa e boa disposição.",
			"Se o tempo ajudar, saímos logo de manhã.",
			"Escolhe tu o programa desta vez."
		],
		replies: [
			"Combinado, conta comigo.",
			"Um passeio sem pressas sabe sempre bem.",
			"Já tinha saudades desses programas.",
			"Eu trato de avisar o resto do pessoal.",
			"Conversa boa é o melhor programa.",
			"Vemos o tempo e decidimos.",
			"Então fica por minha conta desta vez."
		]
	}],
	relacao_familia: [{
		id: "familia-lacos-sangue",
		topic: "Laços de família",
		openers: [
			"A família é o nosso primeiro porto seguro.",
			"Em casa aprendemos quase tudo o que importa.",
			"Há discussões em família, mas o amor fica.",
			"Gosto de reunir todos à volta da mesa.",
			"Os mais velhos guardam histórias que não estão nos livros.",
			"Cuidar uns dos outros é o que nos mantém unidos.",
			"Mesmo longe, a família está sempre presente."
		],
		replies: [
			"É verdade, a família sustenta-nos.",
			"Essas reuniões à mesa são preciosas.",
			"Ouvir os mais velhos é uma riqueza.",
			"Discussões passam, os laços ficam.",
			"Quem tem família unida tem muito.",
			"Cuidar uns dos outros é o essencial.",
			"A distância não apaga o que nos liga."
		]
	}, {
		id: "familia-preocupacoes",
		topic: "Preocupações de família",
		openers: [
			"Ando com preocupação por um familiar que não anda bem.",
			"Às vezes é difícil ajudar quem mais amamos.",
			"A saúde dos nossos tira-nos o sono.",
			"Queria ter mais tempo para estar com a família.",
			"Há decisões em família que custam a tomar.",
			"Quando um sofre, sofremos todos um pouco.",
			"Preciso de ligar para casa mais vezes."
		],
		replies: [
			"Espero que corra tudo pelo melhor.",
			"Estar presente já é uma grande ajuda.",
			"Não carregues essa preocupação sem partilhar.",
			"Um telefonema pode fazer muita diferença.",
			"Decisões difíceis pedem calma e conversa.",
			"A família apoia-se nestes momentos.",
			"Conta comigo se precisares de alguma coisa."
		]
	}],
	relacao_casal: [{
		id: "casal-carinho-diario",
		topic: "Carinho a dois",
		openers: [
			"Gosto de acordar ao teu lado, {b}.",
			"Os pequenos gestos são os que mais contam.",
			"Hoje apetece-me um passeio de mão dada.",
			"Contigo até os dias cinzentos têm cor.",
			"Agradeço-te cuidares de mim como cuidas.",
			"A nossa cumplicidade cresce com o tempo.",
			"És a minha pessoa preferida, sem dúvida."
		],
		replies: [
			"Também gosto de te ter por perto.",
			"Os gestos pequenos dizem tudo.",
			"Vamos a esse passeio, então.",
			"Contigo tudo fica mais leve.",
			"Cuidar de ti é um gosto, não um dever.",
			"Que continue a crescer, ano após ano.",
			"E tu és a minha, {a}."
		]
	}, {
		id: "casal-conversa-seria",
		topic: "Conversa a dois",
		openers: [
			"Precisamos de falar sobre os nossos planos.",
			"Há uma coisa que me tem andado na cabeça.",
			"Quero que decidamos isto em conjunto.",
			"Às vezes discordamos, mas acabamos por nos entender.",
			"O futuro constrói-se a dois, passo a passo.",
			"Diz-me com sinceridade o que pensas.",
			"Ouvir-te é tão importante como falar."
		],
		replies: [
			"Vamos falar com calma, sem pressas.",
			"Conta-me o que te preocupa.",
			"Decidir em conjunto é o caminho.",
			"Discordar faz parte, respeitar também.",
			"Passo a passo chegamos lá.",
			"Sinceridade sempre, prometido.",
			"Agradeço que me ouças assim."
		]
	}],
	relacao_rivalidade: [{
		id: "rivalidade-picardia",
		topic: "Picardia e rivalidade",
		openers: [
			"Da próxima vez ganho eu, vais ver.",
			"Andas sempre a tentar passar-me a perna.",
			"Não penses que me intimidas com isso.",
			"A nossa rivalidade já é conhecida na aldeia.",
			"Hoje levaste a melhor, mas não te habitues.",
			"Competir contigo obriga-me a dar o meu melhor.",
			"Um dia destes acertamos contas, a brincar."
		],
		replies: [
			"Sonha, que sonhar é grátis.",
			"Quem anda distraído perde, é a lei.",
			"Não intimido ninguém, só sou melhor nisto.",
			"A aldeia até se diverte connosco.",
			"Habituar-me? Já é hábito.",
			"No fundo, puxamos um pelo outro.",
			"Fico à espera desse dia."
		]
	}, {
		id: "rivalidade-tensao",
		topic: "Tensão entre vizinhos",
		openers: [
			"Não gostei nada da forma como falaste comigo.",
			"Há coisas entre nós que precisam de ser esclarecidas.",
			"Evito-te para não haver confusão.",
			"O respeito tem de ser dos dois lados.",
			"Não quero guerra, mas também não baixo a cabeça.",
			"As tuas atitudes têm-me magoado.",
			"Talvez devêssemos conversar como pessoas adultas."
		],
		replies: [
			"Se exagerei, reconheço-o.",
			"Esclarecer é melhor do que guardar rancor.",
			"Evitar não resolve nada.",
			"Respeito mútuo, concordo contigo nisso.",
			"Ninguém aqui quer guerra.",
			"Não foi minha intenção magoar-te.",
			"Vamos conversar com calma, então."
		]
	}],
	idade_crianca: [{
		id: "crianca-brincadeiras",
		topic: "Brincadeiras de criança",
		openers: [
			"Quero brincar lá fora até ao jantar!",
			"Olha o que eu consigo fazer, sem mãos!",
			"O meu brinquedo preferido é o que faz mais barulho.",
			"Posso ir brincar com os meus amigos?",
			"Quando for grande quero ser muita coisa ao mesmo tempo.",
			"Esconde-esconde é o melhor jogo de todos.",
			"Conta-me uma história antes de dormir?"
		],
		replies: [
			"Brinca, mas volta quando te chamarem.",
			"Muito bem, que habilidade!",
			"Esse barulho ouve-se na rua toda.",
			"Podes, mas fica por perto.",
			"Tens tempo para seres tudo isso.",
			"Esconde-te bem, que eu conto até dez.",
			"Conto, escolhe tu a história."
		]
	}],
	idade_adolescente: [{
		id: "adolescente-descobertas",
		topic: "Descobertas da adolescência",
		openers: [
			"Ninguém percebe o que eu sinto, às vezes.",
			"Quero decidir mais coisas por mim.",
			"Os meus amigos são tudo para mim agora.",
			"Ando a pensar no que quero fazer da vida.",
			"Há dias em que só quero estar no meu canto.",
			"A música ajuda-me a pensar melhor.",
			"Sinto que estou a mudar depressa demais."
		],
		replies: [
			"Essa fase é mesmo assim, intensa.",
			"Autonomia conquista-se aos poucos.",
			"Amizades dessa idade marcam para sempre.",
			"Tens tempo para descobrir o teu caminho.",
			"Respeito o teu espaço, estou por perto.",
			"A música é boa companhia.",
			"Mudar faz parte de crescer."
		]
	}],
	idade_jovem: [{
		id: "jovem-primeiros-passos",
		topic: "Primeiros passos de adulto",
		openers: [
			"Estou a começar a minha vida a sério.",
			"Quero sair, ver mundo e depois voltar.",
			"As primeiras responsabilidades assustam um bocadinho.",
			"Tenho planos grandes e pouca paciência para esperar.",
			"Ganhar o meu próprio dinheiro sabe a liberdade.",
			"Ainda estou a descobrir quem sou.",
			"O futuro parece enorme e cheio de portas."
		],
		replies: [
			"Aproveita essa energia toda.",
			"Viajar abre a cabeça como poucas coisas.",
			"As responsabilidades aprendem-se a lidar.",
			"Planos grandes pedem passos firmes.",
			"Essa liberdade conquista-se com esforço.",
			"Descobrir-se leva a vida inteira.",
			"Escolhe as portas com calma, {a}."
		]
	}],
	idade_adulto: [{
		id: "adulto-responsabilidades",
		topic: "Vida adulta",
		openers: [
			"Entre trabalho e casa, o tempo voa.",
			"As contas não esperam, é preciso organizar.",
			"Aprendi a valorizar as coisas simples.",
			"Há decisões que só a experiência ensina.",
			"Quero dar aos meus o que eu não tive.",
			"O equilíbrio entre tudo é o maior desafio.",
			"Já não corro atrás de tudo, escolho melhor."
		],
		replies: [
			"O tempo passa depressa nesta fase.",
			"Organização é meio caminho andado.",
			"As coisas simples são as que ficam.",
			"A experiência é uma grande mestra.",
			"Esse desejo diz muito de ti.",
			"Equilíbrio procura-se todos os dias.",
			"Escolher melhor é sinal de maturidade."
		]
	}],
	idade_idoso: [{
		id: "idoso-memorias-longas",
		topic: "Memórias de uma vida",
		openers: [
			"Já vi esta aldeia mudar muitas vezes.",
			"No meu tempo, as coisas faziam-se de outra maneira.",
			"A memória guarda o que o corpo já não acompanha.",
			"Gosto de contar como era antigamente.",
			"Os anos ensinam o que os livros não dizem.",
			"Valorizo cada dia com saúde e companhia.",
			"A saudade dos que partiram acompanha-me sempre."
		],
		replies: [
			"As tuas histórias são um tesouro.",
			"Conta mais, gosto de ouvir.",
			"A experiência vale ouro.",
			"Quem ouve os mais velhos aprende o dobro.",
			"Saúde e companhia são o essencial.",
			"A saudade guarda quem amámos.",
			"{aldeia} deve muito à tua geração."
		]
	}],
	idade_intergeracional: [{
		id: "intergeracional-aprender-juntos",
		topic: "Aprender entre gerações",
		openers: [
			"Os mais novos ensinam-me coisas que eu nem imaginava.",
			"Gosto de ouvir histórias de outros tempos.",
			"Cada geração vê o mundo à sua maneira.",
			"Aprender não tem idade, disso tenho a certeza.",
			"Quando juntamos idades diferentes, a conversa enriquece.",
			"O respeito entre gerações faz a aldeia mais forte.",
			"Há sabedoria tanto na juventude como na velhice."
		],
		replies: [
			"Trocar experiências enriquece todos.",
			"Ouvir outras gerações abre horizontes.",
			"Ver o mundo de várias maneiras é uma riqueza.",
			"Aprender sempre, sem exceção.",
			"Conversas assim deviam ser mais frequentes.",
			"Respeito mútuo é a base de tudo.",
			"Cada idade tem o seu saber."
		]
	}],
	familia: [
		{
			id: "familia-mesa-reunida",
			topic: "Família à mesa",
			openers: [
				"Nada como a família reunida à volta da mesa.",
				"A comida sabe melhor com a casa cheia.",
				"Há receitas que passam de geração em geração.",
				"Nas refeições contam-se as novidades do dia.",
				"Um almoço em família pode durar a tarde toda.",
				"Gosto do barulho bom de uma casa cheia.",
				"À mesa, as diferenças ficam mais pequenas."
			],
			replies: [
				"Casa cheia é casa feliz.",
				"Essas receitas guardam memórias.",
				"Contar o dia à mesa aproxima todos.",
				"Almoços longos são os melhores.",
				"Esse barulho bom sabe a lar.",
				"À mesa resolve-se quase tudo.",
				"Que nunca faltem esses momentos."
			]
		},
		{
			id: "familia-criar-filhos",
			topic: "Criar filhos",
			openers: [
				"Criar filhos é a tarefa mais exigente e mais bonita.",
				"Cada criança tem o seu feitio, não há receitas.",
				"Ver os filhos crescer enche-me o coração.",
				"Há noites sem dormir que valem por tudo.",
				"Educar é dar raízes e também asas.",
				"Preocupo-me com o futuro deles todos os dias.",
				"Um abraço dos filhos cura quase tudo."
			],
			replies: [
				"É um amor que não se explica.",
				"Cada criança é um mundo.",
				"Crescem depressa demais, não é?",
				"Essas noites ficam na memória.",
				"Raízes e asas, disseste tudo.",
				"Preocupar-se faz parte de amar.",
				"Abraços assim não têm preço."
			]
		},
		{
			id: "familia-tradicoes-casa",
			topic: "Tradições de família",
			openers: [
				"Em nossa casa há tradições que não se quebram.",
				"Guardamos fotografias de família como um tesouro.",
				"As histórias dos avós contam-se vezes sem conta.",
				"Cada família tem as suas manias e os seus rituais.",
				"Celebrar juntos mantém os laços vivos.",
				"Há objetos em casa que contam a nossa história.",
				"Passar tradições aos mais novos é uma responsabilidade bonita."
			],
			replies: [
				"Tradições dão identidade à família.",
				"Fotografias guardam o tempo.",
				"Histórias repetidas tornam-se lenda.",
				"Manias de família são das melhores.",
				"Celebrar juntos fortalece tudo.",
				"Objetos com história valem mais que ouro.",
				"Os mais novos vão agradecer um dia."
			]
		}
	],
	necessidade_fome: [{
		id: "fome-barriga-vazia",
		topic: "Fome e comida",
		openers: [
			"Estou com uma fome que nem te conto.",
			"A barriga já está a dar horas.",
			"Preciso de comer qualquer coisa antes de continuar.",
			"O cheiro a comida está a deixar-me com água na boca.",
			"Saltei uma refeição e agora pago a fatura.",
			"Um prato quente era mesmo o que me apetecia.",
			"Com fome não consigo pensar direito."
		],
		replies: [
			"Vamos tratar disso já.",
			"Comer a horas faz toda a diferença.",
			"Um prato quente resolve metade dos problemas.",
			"Não saltes refeições, faz-te mal.",
			"Partilho contigo o que tiver.",
			"Primeiro come-se, depois conversa-se.",
			"A fome torna tudo mais difícil."
		]
	}],
	necessidade_sono: [{
		id: "sono-noite-mal-dormida",
		topic: "Sono e descanso",
		openers: [
			"Dormi mal e hoje arrasto-me.",
			"Preciso de uma sesta, nem que seja curta.",
			"Os olhos pesam-me desde que acordei.",
			"Uma noite bem dormida muda tudo.",
			"Ando a deitar-me tarde demais.",
			"O sono acumulado cobra-se sempre.",
			"Hoje só penso em chegar a casa e descansar."
		],
		replies: [
			"Descansa, o corpo pede.",
			"Uma sesta curta renova as energias.",
			"Deitar cedo hoje é boa ideia.",
			"Dormir bem é meio remédio.",
			"Não forces o corpo sem necessidade.",
			"Amanhã acordas com outra disposição.",
			"Cuida do teu descanso, {a}."
		]
	}],
	necessidade_energia: [{
		id: "energia-sem-baterias",
		topic: "Falta de energia",
		openers: [
			"Sinto as baterias completamente vazias.",
			"Hoje tudo me custa o dobro.",
			"Preciso de recarregar, seja como for.",
			"A energia não chega para tudo o que tenho de fazer.",
			"Um passeio ao ar livre costuma ajudar-me.",
			"Há dias em que o corpo simplesmente não responde.",
			"Quero voltar a sentir-me com força."
		],
		replies: [
			"Pára um pouco, sem culpas.",
			"Ar livre e sol fazem milagres.",
			"Prioriza o essencial hoje.",
			"O corpo avisa quando precisa de pausa.",
			"Recarregar também é produtivo.",
			"Amanhã a energia volta.",
			"Cuida de ti primeiro, {a}."
		]
	}],
	necessidade_saude: [{
		id: "saude-cuidar-corpo",
		topic: "Cuidar da saúde",
		openers: [
			"Preciso de cuidar melhor da minha saúde.",
			"Ando a adiar uma ida ao médico há demasiado tempo.",
			"O corpo dá sinais que não devo ignorar.",
			"Quero mexer-me mais e comer melhor.",
			"A saúde é o bem mais precioso que temos.",
			"Há hábitos meus que sei que me fazem mal.",
			"Prevenir é sempre melhor do que remediar."
		],
		replies: [
			"Marca essa consulta sem adiar mais.",
			"Ouvir o corpo é sabedoria.",
			"Pequenas mudanças fazem grande diferença.",
			"Sem saúde, o resto pouco vale.",
			"Um hábito de cada vez.",
			"Cuida de ti como cuidas dos outros.",
			"Estou aqui para te apoiar nisso."
		]
	}],
	necessidade_dinheiro: [{
		id: "dinheiro-contas-apertadas",
		topic: "Contas apertadas",
		openers: [
			"Este mês as contas estão apertadas.",
			"Preciso de poupar mais e gastar menos.",
			"O dinheiro não estica, por mais que tente.",
			"Há despesas que aparecem sempre na pior altura.",
			"Quero juntar um pé-de-meia para imprevistos.",
			"Fazer contas ao fim do mês tira-me o sono.",
			"Um rendimento extra fazia-me muita falta."
		],
		replies: [
			"Organizar as contas ajuda a respirar.",
			"Poupar pouco a pouco também conta.",
			"Imprevistos acontecem a todos.",
			"Não tenhas vergonha de pedir conselhos.",
			"Um pé-de-meia dá muita tranquilidade.",
			"Corta no supérfluo primeiro.",
			"Vais dar a volta a isso, {a}."
		]
	}],
	necessidade_socializacao: [{
		id: "socializacao-preciso-gente",
		topic: "Precisar de companhia",
		openers: [
			"Preciso de estar com gente, ando muito só.",
			"Uma boa conversa fazia-me falta hoje.",
			"Sinto falta de rir com amigos.",
			"A solidão pesa mais ao fim do dia.",
			"Quero juntar-me a alguma atividade com outras pessoas.",
			"Falar com alguém renova-me as energias.",
			"Estar sem companhia demasiado tempo não me faz bem."
		],
		replies: [
			"Então fiquemos a conversar um bocado.",
			"Companhia boa é um remédio.",
			"Junta-te a nós quando quiseres.",
			"Ninguém devia sentir-se só por muito tempo.",
			"Há sempre lugar para mais um.",
			"Rir em conjunto sabe melhor.",
			"Conta comigo para companhia, {a}."
		]
	}],
	necessidade_diversao: [{
		id: "diversao-preciso-descontrair",
		topic: "Precisar de diversão",
		openers: [
			"Preciso de me divertir, ando com demasiada seriedade.",
			"Um programa leve era mesmo o que me apetecia.",
			"Rir faz-me falta, confesso.",
			"Quero um dia sem obrigações nem horários.",
			"A diversão também faz parte da saúde.",
			"Há muito que não faço nada só por prazer.",
			"Apetece-me música, conversa e boa disposição."
		],
		replies: [
			"Então tratemos de arranjar um programa.",
			"Diversão não é luxo, é necessidade.",
			"Rir é o melhor remédio, dizem.",
			"Um dia livre renova qualquer pessoa.",
			"Prazer sem culpa, de vez em quando.",
			"Junto-me a esse plano com gosto.",
			"Mereces descontrair, {a}."
		]
	}],
	necessidade_proposito: [{
		id: "proposito-sentido-vida",
		topic: "Procurar sentido",
		openers: [
			"Às vezes pergunto-me qual é o meu propósito.",
			"Quero sentir que o que faço tem sentido.",
			"Preciso de um objetivo que me puxe para a frente.",
			"Ajudar os outros dá-me um sentido especial.",
			"Há dias em que tudo parece vazio.",
			"Quero deixar algo de bom nesta aldeia.",
			"O meu objetivo é {objetivo}, e isso orienta-me."
		],
		replies: [
			"Procurar sentido já é meio caminho.",
			"O que fazes importa, mesmo que nem sempre se veja.",
			"Um objetivo claro muda os dias.",
			"Ajudar os outros enriquece quem ajuda.",
			"Dias vazios também passam.",
			"{aldeia} já guarda muito de ti.",
			"Segue esse objetivo com calma."
		]
	}],
	estado_bem: [{
		id: "bem-dia-bom",
		topic: "Sentir-se bem",
		openers: [
			"Hoje sinto-me mesmo bem, com energia de sobra.",
			"Acordei com o pé direito, está visto.",
			"Há dias em que tudo parece no sítio.",
			"Sinto-me leve, como há muito não sentia.",
			"O corpo e a cabeça estão em sintonia hoje.",
			"É bom sentir-me assim, sem dores nem preocupações.",
			"Que este bem-estar dure muito tempo."
		],
		replies: [
			"Ver-te com esse ânimo alegra-me o dia.",
			"Aproveita bem esse dia.",
			"Bem-estar contagia quem está perto.",
			"Que dure, sim senhor.",
			"Dias assim guardam-se na memória.",
			"A tua energia nota-se de longe.",
			"Continua a cuidar de ti, {a}."
		]
	}],
	estado_cansado: [{
		id: "cansado-corpo-pesado",
		topic: "Cansaço",
		openers: [
			"Estou com um cansaço que não passa.",
			"O corpo pesa-me como se fosse de chumbo.",
			"Preciso de parar antes de cair para o lado.",
			"O cansaço acumula-se semana após semana.",
			"Hoje mal consigo manter os olhos abertos.",
			"Descansar deixou de ser luxo, é necessidade.",
			"A cabeça também cansa, não é só o corpo."
		],
		replies: [
			"Pára e descansa, sem desculpas.",
			"O corpo está a pedir-te pausa.",
			"Uma boa noite de sono ajuda imenso.",
			"Não tentes fazer tudo hoje.",
			"Cansaço ignorado cobra-se depois.",
			"Senta-te um bocado aqui comigo.",
			"Cuida de ti, {a}."
		]
	}],
	estado_doente: [{
		id: "doente-recuperacao",
		topic: "Doença e recuperação",
		openers: [
			"Não me sinto nada bem hoje.",
			"Apanhei uma constipação que me deitou abaixo.",
			"Preciso de repouso e de muitos líquidos.",
			"Estar doente obriga-me a abrandar à força.",
			"A febre não me deixa descansar como deve ser.",
			"Quero recuperar depressa e voltar à rotina.",
			"Agradeço quem me tem trazido sopa e companhia."
		],
		replies: [
			"As melhoras, descansa bem.",
			"Repouso é o melhor remédio agora.",
			"Se precisares de alguma coisa, chama.",
			"Não forces a recuperação.",
			"Bebe água e dorme o que puderes.",
			"Vais recuperar em breve, vais ver.",
			"{aldeia} está a torcer por ti."
		]
	}],
	estado_triste: [{
		id: "triste-dia-pesado",
		topic: "Tristeza",
		openers: [
			"Hoje a tristeza apertou sem razão aparente.",
			"Há dias em que tudo parece mais pesado.",
			"Preciso de chorar um bocadinho, talvez ajude.",
			"Não me apetece falar muito, só ter companhia.",
			"A tristeza também faz parte da vida.",
			"Sinto um vazio difícil de explicar.",
			"Amanhã pode ser melhor, agarro-me a isso."
		],
		replies: [
			"Estou aqui, sem pressa nem julgamentos.",
			"Chorar também alivia.",
			"Não precisas de explicar nada.",
			"A companhia silenciosa também ajuda.",
			"Dias pesados passam, mesmo que demorem.",
			"Agarra-te a essa esperança.",
			"Conta comigo, {a}."
		]
	}],
	estado_luto: [{
		id: "luto-perda-recente",
		topic: "Luto e perda",
		openers: [
			"A perda ainda está muito presente em mim.",
			"Há um lugar vazio que ninguém consegue preencher.",
			"A saudade de quem partiu acompanha-me todos os dias.",
			"O luto tem o seu tempo, não se apressa.",
			"Guardo as memórias boas como um tesouro.",
			"Há dias em que a dor volta com força.",
			"Falar de quem partiu ajuda-me a sentir essa presença perto."
		],
		replies: [
			"Os meus sentimentos, de coração.",
			"O luto não tem prazo, respeita o teu tempo.",
			"As memórias boas ficam para sempre.",
			"Estou aqui para ouvir quando quiseres.",
			"Quem amámos nunca parte de todo.",
			"Não tens de ser forte o tempo todo.",
			"{aldeia} está contigo neste momento."
		]
	}],
	estado_gravidez: [{
		id: "gravidez-bebe-caminho",
		topic: "Bebé a caminho",
		openers: [
			"Há um bebé a caminho e a alegria é enorme.",
			"A gravidez muda tudo, para melhor.",
			"Ando a preparar o cantinho do bebé com tanto gosto.",
			"Sinto os primeiros movimentos, é uma emoção única.",
			"O corpo muda e a cabeça acompanha.",
			"Imagino como será o primeiro encontro.",
			"Cada semana traz uma novidade diferente."
		],
		replies: [
			"Que notícia maravilhosa, parabéns!",
			"Um bebé traz uma alegria nova à casa.",
			"Preparar esse cantinho deve ser especial.",
			"Esses primeiros movimentos são inesquecíveis.",
			"Cuida bem de ti nesta fase.",
			"{aldeia} vai ganhar mais um habitante.",
			"Se precisares de apoio nisso, estou por perto."
		]
	}]
};
// src/agents/dialogueLibraryC.ts
var DIALOGUE_SCENES_C = {
	aldeia: [
		{
			id: "aldeia-encanto-inicial",
			topic: "O encanto da aldeia",
			openers: [
				"{b}, há dias em que {aldeia} parece feita à medida de quem cá vive.",
				"Sabes o que mais me prende a {aldeia}? A maneira como tudo fica perto.",
				"Às vezes paro um instante e penso: que sorte viver em {aldeia}.",
				"Não trocava esta calma de {aldeia} por grande agitação nenhuma.",
				"{b}, já reparaste como {aldeia} muda de cor ao longo do dia?",
				"Há qualquer coisa em {aldeia} que faz as pessoas ficarem.",
				"Quem chega a {aldeia} percebe depressa porque é que cá ficamos.",
				"Gosto de como {aldeia} é pequena sem nunca parecer vazia."
			],
			replies: [
				"É verdade, {a}. Aqui o tempo anda a outro ritmo, e sabe bem.",
				"Também sinto isso. Há um conforto raro nesta terra.",
				"E o melhor é conhecer quase toda a gente pelo nome.",
				"Concordo. Pequena no tamanho, grande no que oferece.",
				"Sim, e cada rua guarda uma história diferente.",
				"Quem cá vive acaba por criar raízes sem dar por isso.",
				"É esse equilíbrio que me faz gostar tanto daqui."
			]
		},
		{
			id: "aldeia-ritmo-dos-dias",
			topic: "O ritmo dos dias",
			openers: [
				"{b}, o teu dia também começa sempre da mesma maneira?",
				"Aqui em {aldeia} os dias têm um ritmo próprio, não achas?",
				"Há uma hora certa para tudo nesta aldeia, até para conversar.",
				"Gosto de ver {aldeia} a acordar aos poucos, sem pressas.",
				"Quando o dia abranda, {aldeia} fica ainda mais agradável.",
				"{b}, também notas que aqui ninguém anda sempre a correr?",
				"O quotidiano em {aldeia} tem uma cadência que me acalma.",
				"Entre o trabalho e os recados, o dia passa sem se dar conta."
			],
			replies: [
				"Sim, {a}, e essa rotina dá-me uma sensação de ordem.",
				"É verdade. Há pressa quando é preciso, mas sem exageros.",
				"Gosto disso: sabe-se sempre onde encontrar cada pessoa.",
				"Também prefiro assim, sem o relógio sempre a mandar.",
				"E ao fim do dia ainda sobra tempo para uma conversa.",
				"Concordo. O ritmo daqui ajuda a cabeça a descansar.",
				"É um ritmo simples, mas nunca aborrecido."
			]
		},
		{
			id: "aldeia-cantos-preferidos",
			topic: "Cantos preferidos",
			openers: [
				"{b}, se tivesses de escolher um canto de {aldeia}, qual era?",
				"Para mim, {local} é dos sítios mais agradáveis da aldeia.",
				"Há sempre um recanto em {aldeia} que nos chama de volta.",
				"Quando quero pensar, vou até {local} e fico por lá um bocado.",
				"Cada pessoa tem o seu lugar especial em {aldeia}, não é?",
				"{b}, já descobriste algum canto novo por aqui ultimamente?",
				"Gosto de passar por {local} nem que seja só por uns minutos.",
				"Os melhores sítios de {aldeia} nem sempre são os mais conhecidos."
			],
			replies: [
				"O meu é {local}, {a}. Nunca me canso de lá estar.",
				"Também tenho um cantinho desses, guarda-se para os dias maus.",
				"É verdade, cada recanto tem o seu encanto próprio.",
				"Gosto de sítios calmos, onde se ouve a aldeia ao longe.",
				"Sim, e às vezes basta mudar de rua para ver tudo de outra maneira.",
				"Concordo. {local} tem qualquer coisa de especial.",
				"Há lugares que parecem guardar as nossas memórias."
			]
		},
		{
			id: "aldeia-mudancas-e-tempo",
			topic: "Mudanças na aldeia",
			openers: [
				"{b}, tens notado como {aldeia} tem mudado nos últimos tempos?",
				"Cada ano que passa, {aldeia} ganha uma cara um bocadinho nova.",
				"Há mudanças boas e outras que custam a aceitar, não achas?",
				"Quem esteve fora algum tempo estranha {aldeia} quando regressa.",
				"Gosto de ver {aldeia} a crescer sem perder a sua alma.",
				"{b}, o que é que mais mudou por aqui, na tua opinião?",
				"Às vezes dou por mim a comparar {aldeia} de agora com a de antes.",
				"O tempo passa, mas há coisas em {aldeia} que ficam iguais."
			],
			replies: [
				"Sim, {a}. Mudou bastante, mas continua a ser a nossa terra.",
				"É o equilíbrio difícil: crescer sem deixar de ser aldeia.",
				"Algumas mudanças custam, outras trazem vida nova.",
				"Também reparo nisso quando passo por ruas antigas.",
				"O essencial mantém-se, e isso é o mais importante.",
				"Concordo. Há novidades que vieram mesmo a calhar.",
				"E ainda bem que há quem queira ficar e construir cá."
			]
		}
	],
	governo: [
		{
			id: "governo-contas-da-junta",
			topic: "Contas da Junta",
			openers: [
				"{b}, já viste como andam as contas da Junta este ano?",
				"Gosto quando a Junta mostra as contas sem rodeios.",
				"O dinheiro da aldeia tem de ser bem gerido, não achas?",
				"Entre impostos e despesas, a Junta tem muito com que se preocupar.",
				"{b}, achas que o orçamento chega para tudo o que é preciso?",
				"Transparência nas contas devia ser regra cá em {aldeia}.",
				"Quando há boa gestão, nota-se nas ruas e nos serviços.",
				"Preocupa-me quando as despesas crescem mais depressa que as receitas."
			],
			replies: [
				"Sim, {a}, e fico com mais descanso quando os números são claros.",
				"Concordo. Quem paga impostos tem direito a saber onde vão parar.",
				"É um equilíbrio apertado, mas tem de se fazer o melhor possível.",
				"Também acho. Sem contas certas, nada do resto funciona.",
				"Há prioridades que não podem esperar, mesmo com pouco dinheiro.",
				"E quando sobra algum, devia investir-se no que falta à aldeia.",
				"A boa gestão vê-se nos pormenores do dia a dia."
			]
		},
		{
			id: "governo-pedidos-dos-moradores",
			topic: "Pedidos à Junta",
			openers: [
				"{b}, já alguma vez levaste um pedido à Junta?",
				"Quando os moradores falam, a Junta devia ouvir com atenção.",
				"Há pedidos simples que fazem uma diferença enorme cá na aldeia.",
				"Gosto de ver a Junta a responder depressa a quem cá vive.",
				"{b}, achas que as nossas preocupações chegam a quem decide?",
				"Uma aldeia funciona melhor quando toda a gente pode dar opinião.",
				"Às vezes basta uma conversa franca para resolver um problema antigo.",
				"Os pedidos dos moradores dizem muito sobre o que {aldeia} precisa."
			],
			replies: [
				"Já, {a}, e correu melhor do que eu esperava.",
				"Concordo. Ouvir primeiro poupa muitos mal-entendidos.",
				"É verdade, há coisas pequenas que mudam o dia a dia.",
				"E quando respondem depressa, ganha-se confiança.",
				"Nem sempre, mas vale a pena insistir com calma.",
				"Sim, quem cá vive conhece os problemas de perto.",
				"Uma boa conversa resolve mais do que muita papelada."
			]
		},
		{
			id: "governo-prioridades-e-votos",
			topic: "Prioridades da aldeia",
			openers: [
				"{b}, se pudesses escolher uma prioridade para {aldeia}, qual era?",
				"Quando há votação, gosto de pensar bem antes de decidir.",
				"As prioridades da Junta deviam nascer das necessidades reais.",
				"Há sempre mais ideias do que dinheiro, esse é o problema.",
				"{b}, achas que se ouve toda a gente antes das decisões grandes?",
				"Decidir em conjunto demora mais, mas costuma correr melhor.",
				"O que {aldeia} mais precisa nem sempre é o mais vistoso.",
				"Gosto quando as decisões são explicadas a toda a gente."
			],
			replies: [
				"Eu começava pelo essencial, {a}, o resto vem depois.",
				"Também penso antes de votar, é uma responsabilidade.",
				"Concordo. Primeiro o que faz falta, depois o que enfeita.",
				"É verdade, escolher é também saber dizer não.",
				"Devia ouvir-se mais, sobretudo quem cá vive o ano todo.",
				"Sim, decisões partilhadas têm outra força.",
				"E explicar as escolhas evita muita desconfiança."
			]
		}
	],
	economia: [
		{
			id: "economia-precos-do-dia-a-dia",
			topic: "Preços e compras",
			openers: [
				"{b}, também tens notado os preços a subir cá na aldeia?",
				"Fazer compras exige cada vez mais contas de cabeça.",
				"Há coisas que valem a pena comprar cá, outras nem por isso.",
				"Gosto de comparar preços antes de decidir onde compro.",
				"{b}, onde é que costumas encontrar melhores preços?",
				"O cabaz do dia a dia pesa mais na carteira do que pesava.",
				"Quando há promoções boas, toda a aldeia fica a saber.",
				"Comprar com calma poupa mais do que comprar com pressa."
			],
			replies: [
				"Sim, {a}, nota-se bem no fim do mês.",
				"É verdade. Agora penso duas vezes antes de encher o saco.",
				"Concordo, há produtos em que a diferença é grande.",
				"Também comparo. Um euro aqui, outro ali, faz diferença.",
				"Depende do produto, mas cá na aldeia há boas surpresas.",
				"E ainda bem que há quem venda a preços justos.",
				"Comprar o essencial primeiro ajuda a não gastar demais."
			]
		},
		{
			id: "economia-trabalho-e-rendimento",
			topic: "Trabalho e rendimento",
			openers: [
				"{b}, como tem corrido o trabalho por estes lados?",
				"Trabalhar como {profissao} dá-me gosto, mesmo nos dias difíceis.",
				"Há semanas em que o rendimento não chega para tudo.",
				"Quem trabalha cá em {aldeia} sabe o valor de cada euro.",
				"{b}, achas que há trabalho suficiente para quem cá quer ficar?",
				"Um rendimento estável muda logo a tranquilidade de uma casa.",
				"Gosto de ver gente nova a encontrar trabalho na aldeia.",
				"Entre {profissao} e {profissaoB}, há muito saber cá na terra."
			],
			replies: [
				"Vai correndo, {a}, com dias melhores e dias piores.",
				"Nota-se que gostas do que fazes, e isso conta muito.",
				"É verdade. Há meses em que é preciso apertar o cinto.",
				"Concordo. Quem cá trabalha sustenta a aldeia inteira.",
				"Podia haver mais, mas já se vê algum movimento.",
				"Sim, a estabilidade traz uma paz que não tem preço.",
				"E cada posto de trabalho novo ajuda várias famílias."
			]
		},
		{
			id: "economia-poupar-e-planear",
			topic: "Poupança e planos",
			openers: [
				"{b}, consegues pôr algum de parte todos os meses?",
				"Poupar um bocadinho de cada vez é o meu método.",
				"Há despesas inesperadas que estragam qualquer plano.",
				"Gosto de ter uma reserva para os imprevistos da vida.",
				"{b}, tens algum truque para gastar menos sem passar mal?",
				"Planear as compras da semana ajuda-me imenso a poupar.",
				"Um objetivo claro torna a poupança muito mais fácil.",
				"Às vezes o mais difícil é começar a poupar, não é?"
			],
			replies: [
				"Nem sempre, {a}, mas tento não falhar.",
				"É o método certo: pouco e com regularidade.",
				"Verdade. Basta uma avaria para baralhar tudo.",
				"Também gosto. Dormir com descanso não tem preço.",
				"Faço listas e evito compras por impulso.",
				"Sim, planear evita metade dos desperdícios.",
				"Quando se sabe para quê, custa menos guardar."
			]
		},
		{
			id: "economia-negocios-da-terra",
			topic: "Negócios locais",
			openers: [
				"{b}, gosto de ver os negócios de {aldeia} com as portas abertas.",
				"Comprar cá na terra ajuda quem cá vive, não achas?",
				"Um negócio novo traz sempre vida às ruas da aldeia.",
				"Há quem tenha ideias boas e só precise de uma oportunidade.",
				"{b}, achas que os negócios locais têm futuro em {aldeia}?",
				"Quando um negócio fecha, a aldeia inteira sente falta.",
				"O comércio de proximidade tem um valor que vai além do preço.",
				"Ver montras arranjadas dá logo outro ar a {aldeia}."
			],
			replies: [
				"Sim, {a}, uma rua com comércio é uma rua viva.",
				"Concordo. O dinheiro que fica cá ajuda toda a gente.",
				"É verdade, e cria trabalho para quem cá mora.",
				"E quando a ideia é boa, a aldeia apoia depressa.",
				"Acredito que sim, se houver clientes e boas ideias.",
				"Faz falta, sim. Cada porta fechada é uma perda.",
				"E o atendimento de quem nos conhece não tem comparação."
			]
		}
	],
	servicos: [
		{
			id: "servicos-agua-e-energia",
			topic: "Água e energia",
			openers: [
				"{b}, a água e a luz têm andado sem falhas por tua casa?",
				"Quando falta água ou luz, percebe-se logo o valor desses serviços.",
				"Gosto de serviços que funcionam sem darmos por eles.",
				"As faturas da água e da energia merecem sempre uma leitura atenta.",
				"{b}, achas que pagamos um preço justo pelo que recebemos?",
				"Poupar água e energia faz bem à carteira e à aldeia.",
				"Uma avaria bem resolvida evita muita dor de cabeça.",
				"Há dias em que um serviço básico faz toda a diferença."
			],
			replies: [
				"Por cá tem estado tudo normal, {a}, felizmente.",
				"É verdade. Só damos valor quando falha.",
				"Concordo, o melhor serviço é o que não dá nas vistas.",
				"Também leio as faturas com calma, há sempre surpresas.",
				"Podia ser mais barato, mas o essencial é não falhar.",
				"Sim, pequenos gestos em casa somam muito no fim.",
				"E quando resolvem depressa, ganha-se confiança."
			]
		},
		{
			id: "servicos-saude-e-aprendizagem",
			topic: "Saúde e aprendizagem",
			openers: [
				"{b}, ter cuidados de saúde perto de casa muda tudo, não muda?",
				"Aprender ao longo da vida devia ser possível em qualquer aldeia.",
				"Quando há apoio para quem mais precisa, {aldeia} fica mais forte.",
				"Gosto de saber que há quem cuide da saúde de quem cá vive.",
				"{b}, achas que as crianças da aldeia têm boas condições para aprender?",
				"Um bom atendimento faz metade do caminho para a recuperação.",
				"A saúde e a educação são a base de qualquer comunidade.",
				"Há serviços que valem mais do que aquilo que custam."
			],
			replies: [
				"Muda mesmo, {a}. A proximidade traz tranquilidade.",
				"Concordo. Nunca é tarde para aprender coisas novas.",
				"É verdade, cuidar de quem precisa é sinal de boa terra.",
				"E quem trata bem as pessoas merece reconhecimento.",
				"Acredito que sim, e isso segura as famílias cá.",
				"Sim, ser bem atendido também ajuda a sarar.",
				"São mesmo a base. Sem isso, o resto fraqueja."
			]
		},
		{
			id: "servicos-atendimento-e-esperas",
			topic: "Atendimento e esperas",
			openers: [
				"{b}, também detestas esperas longas quando precisas de um serviço?",
				"Um atendimento simpático transforma logo a experiência.",
				"Há filas que parecem não andar, por mais paciência que se tenha.",
				"Gosto quando explicam as coisas sem linguagem complicada.",
				"{b}, achas que os serviços da aldeia atendem bem quem cá vive?",
				"Marcar hora e ser atendido a horas devia ser o normal.",
				"Quando há organização, ninguém perde tempo à toa.",
				"Um sorriso no atendimento vale quase tanto como a rapidez."
			],
			replies: [
				"Detesto, {a}, sobretudo quando tenho o dia contado.",
				"É verdade. A simpatia desarma qualquer aborrecimento.",
				"Há dias assim, resta respirar fundo e esperar.",
				"Concordo, explicar com clareza é meio caminho andado.",
				"No geral sim, e nota-se esforço de quem atende.",
				"Devia ser, sim. O tempo de cada pessoa conta.",
				"E quando corre bem, até apetece elogiar."
			]
		}
	],
	noticias: [
		{
			id: "noticias-novidade-do-dia",
			topic: "Notícia do dia",
			openers: [
				"{b}, já ouviste a notícia de hoje: {noticia}?",
				"Chegou-me aos ouvidos isto: {noticia}. Que achas?",
				"Toda a aldeia fala do mesmo: {noticia}.",
				"{b}, há novidades a circular por {aldeia} outra vez.",
				"Sabes da última? {noticia}.",
				"Entre uma conversa e outra, lá vem a notícia: {noticia}.",
				"Hoje o assunto do dia é um só, já reparaste?",
				"{b}, contaram-me uma coisa que tens de ouvir."
			],
			replies: [
				"Já ouvi, {a}, e ainda estou a pensar no assunto.",
				"Isso é novidade para mim. Conta-me mais.",
				"É verdade, não se fala de outra coisa cá na aldeia.",
				"Há sempre alguma coisa a acontecer por aqui.",
				"Essa não esperava. E depois, como ficou?",
				"As notícias correm depressa numa terra pequena.",
				"Conta, conta. Fiquei com curiosidade."
			]
		},
		{
			id: "noticias-reagir-ao-que-se-ouve",
			topic: "Reagir às notícias",
			openers: [
				"{b}, quando ouves uma notícia forte, acreditas logo?",
				"Prefiro confirmar as coisas antes de as repetir.",
				"Há notícias que mudam logo o ambiente da aldeia.",
				"A notícia de hoje deixou-me a pensar: {noticia}.",
				"{b}, achas que se exagera muito no que se conta por aí?",
				"Nem tudo o que se ouve em {aldeia} é verdade inteira.",
				"Uma boa notícia espalha-se depressa, uma má ainda mais.",
				"Gosto de ouvir vários lados antes de formar opinião."
			],
			replies: [
				"Não logo, {a}. Prefiro esperar e confirmar.",
				"Fazes bem. Repetir sem saber cria confusões.",
				"É verdade, o ambiente muda de um dia para o outro.",
				"Também fiquei a pensar nisso durante um bom bocado.",
				"Exagera-se, sim. Cada pessoa acrescenta um bocadinho.",
				"Concordo. A verdade costuma estar no meio.",
				"E ouvir vários lados ajuda a perceber melhor."
			]
		},
		{
			id: "noticias-boas-e-mas",
			topic: "Boas e más notícias",
			openers: [
				"{b}, hoje prefiro só ouvir boas notícias, pode ser?",
				"Há dias em que as notícias pesam mais do que o costume.",
				"Uma boa notícia logo de manhã muda o dia inteiro.",
				"Ouvi isto e fiquei contente: {noticia}.",
				"{b}, qual foi a melhor notícia que ouviste ultimamente?",
				"Nem sempre é fácil manter o ânimo com o que se ouve.",
				"Gosto de partilhar boas notícias, faz bem a toda a gente.",
				"Quando a notícia é má, prefiro saber por quem confio."
			],
			replies: [
				"Pode, {a}. Hoje só coisas boas, combinado.",
				"É verdade, há dias em que tudo parece pesado.",
				"Concordo. Começar bem ajuda a aguentar o resto.",
				"Que bom ouvir isso. Fazia falta uma assim.",
				"Tive uma alegria recente que ainda me faz sorrir.",
				"Mas vamos conseguindo, um dia de cada vez.",
				"Partilhar o bom também é uma forma de cuidar."
			]
		}
	],
	evento: [
		{
			id: "evento-preparativos",
			topic: "Preparar o evento",
			openers: [
				"{b}, já sabes como vão os preparativos para {evento}?",
				"Falta pouco para {evento} e há ainda tanto para fazer.",
				"Gosto desta azáfama antes de {evento}, tem uma energia própria.",
				"Quem organiza {evento} merece uma palavra de agradecimento.",
				"{b}, vais ajudar em alguma coisa para {evento}?",
				"Cada pormenor conta quando se prepara {evento}.",
				"Há sempre uma lista de tarefas maior do que o tempo disponível.",
				"Se {evento} correr bem, {aldeia} fica a ganhar."
			],
			replies: [
				"Vai andando, {a}, com o esforço de muita gente.",
				"É verdade, mas no fim costuma encaixar tudo.",
				"Também gosto. A aldeia inteira parece acordar.",
				"Merece mesmo. Organizar dá um trabalho enorme.",
				"Vou ajudar no que puder, nem que seja um bocadinho.",
				"Concordo, os pormenores fazem a diferença.",
				"E mesmo assim há sempre quem arranje tempo."
			]
		},
		{
			id: "evento-expectativas",
			topic: "Expectativas do evento",
			openers: [
				"{b}, estás com vontade de participar em {evento}?",
				"Acho que {evento} vai juntar muita gente de {aldeia}.",
				"Há eventos que ficam na memória durante anos.",
				"Espero que o tempo ajude no dia de {evento}.",
				"{b}, o que esperas encontrar em {evento} este ano?",
				"Quando {aldeia} se junta, o ambiente é sempre especial.",
				"Já estou a imaginar a animação de {evento}.",
				"Um bom evento faz a aldeia sentir-se mais unida."
			],
			replies: [
				"Estou, {a}. Não quero perder isso por nada.",
				"Também acho. Vai ser um dia de casa cheia.",
				"É verdade, há dias que ficam para sempre.",
				"Com bom tempo, tudo corre ainda melhor.",
				"Espero boa companhia e um ambiente tranquilo.",
				"Concordo, junta-se toda a gente e sabe bem.",
				"E depois ainda ficam as histórias para contar."
			]
		},
		{
			id: "evento-depois-da-animacao",
			topic: "Depois do evento",
			openers: [
				"{b}, o que achaste de {evento}? Correu como esperavas?",
				"Depois de {evento}, {aldeia} fica sempre com outra energia.",
				"Ainda se fala de {evento} em todas as conversas.",
				"Há momentos de {evento} que vou guardar com carinho.",
				"{b}, qual foi a parte de {evento} de que mais gostaste?",
				"Quando um evento corre bem, apetece logo repetir.",
				"A arrumação depois de {evento} também faz parte da festa.",
				"Gosto de ver toda a gente a ajudar no fim de {evento}."
			],
			replies: [
				"Correu muito bem, {a}, melhor do que eu pensava.",
				"É verdade, fica uma alegria no ar durante dias.",
				"E vai falar-se durante bastante tempo, vais ver.",
				"Também guardo alguns momentos bem bonitos.",
				"A parte em que toda a gente se juntou, sem dúvida.",
				"Concordo. Que venha o próximo, então.",
				"E com ajuda de todos, arruma-se num instante."
			]
		}
	],
	festa: [
		{
			id: "festa-chegar-a-festa",
			topic: "Dia de festa",
			openers: [
				"{b}, hoje é dia de {festa} e nota-se logo no ar.",
				"Adoro quando {aldeia} se veste para {festa}.",
				"{festa} traz sempre gente que já não víamos há tempos.",
				"{b}, já tens planos para {festa}?",
				"Há um brilho diferente nas ruas quando é {festa}.",
				"{festa} é das melhores desculpas para juntar toda a gente.",
				"Espero que {festa} deste ano seja das boas.",
				"Quando chega esta época, até o tempo parece colaborar."
			],
			replies: [
				"Nota-se mesmo, {a}. A aldeia acorda diferente.",
				"Também adoro. Há uma alegria que se contagia.",
				"É verdade, reencontram-se caras conhecidas.",
				"Tenho, e espero aproveitar cada momento.",
				"Sim, as ruas ganham outra vida nestes dias.",
				"Concordo, juntar toda a gente é o melhor da festa.",
				"Que seja uma festa tranquila e cheia de boa disposição."
			]
		},
		{
			id: "festa-comida-e-convivio",
			topic: "Convívio da festa",
			openers: [
				"{b}, nesta época festiva o que não pode faltar à mesa?",
				"O convívio de {festa} vale mais do que qualquer programa.",
				"Há sabores que só aparecem quando é {festa}.",
				"Gosto de ver as mesas cheias nesta época.",
				"{b}, quem cozinha melhor cá em {aldeia} para {festa}?",
				"Entre petiscos e conversas, {festa} passa num instante.",
				"{festa} sabe melhor quando se partilha com vizinhos.",
				"Cada família tem o seu prato especial para {festa}."
			],
			replies: [
				"Não pode faltar boa companhia, {a}, o resto arranja-se.",
				"É verdade. O convívio é a alma da festa.",
				"E esses sabores trazem logo memórias boas.",
				"Também gosto. Mesa cheia é sinal de alegria.",
				"Há mãos de fada cá na terra, isso é certo.",
				"Passa depressa, sim, por isso há que aproveitar.",
				"Partilhar com vizinhos torna tudo mais saboroso."
			]
		},
		{
			id: "festa-tradicoes-e-memoria",
			topic: "Tradições da festa",
			openers: [
				"{b}, {festa} faz-me sempre lembrar tempos antigos.",
				"Há tradições de {festa} que não devíamos deixar perder.",
				"Cada geração vive {festa} à sua maneira.",
				"Gosto de ouvir as histórias antigas de {festa}.",
				"{b}, qual é a tua memória mais antiga de {festa}?",
				"{festa} liga quem cá vive a quem cá viveu antes.",
				"Manter esta tradição viva é também cuidar da nossa história.",
				"Há gestos de {festa} que se repetem há muitos anos."
			],
			replies: [
				"A mim também, {a}. É uma viagem no tempo.",
				"Concordo. As tradições guardam quem somos.",
				"É verdade, e cada maneira tem o seu encanto.",
				"Também gosto. Aprende-se muito a ouvir os mais velhos.",
				"Lembro-me de uma festa cheia de risos e de gente.",
				"Sim, cria uma ligação bonita entre gerações.",
				"E enquanto houver quem participe, ela continua."
			]
		}
	],
	ajuda: [
		{
			id: "ajuda-mao-nas-tarefas",
			topic: "Dar uma mão",
			openers: [
				"{b}, precisas de uma mão com alguma tarefa hoje?",
				"Se precisares de ajuda cá em casa, é só dizeres.",
				"Há trabalhos que a dois se fazem num instante.",
				"Gosto de ajudar quando vejo alguém com as mãos cheias.",
				"{b}, queres que te ajude a arrumar isto antes que anoiteça?",
				"Uma mão extra nunca fez mal a ninguém, não é?",
				"Quando a tarefa é pesada, peço ajuda sem vergonha nenhuma.",
				"Ajudar um vizinho é das melhores coisas de viver em {aldeia}."
			],
			replies: [
				"Agradeço imenso, {a}. Uma mão vinha mesmo a calhar.",
				"Fico com isso em mente, agradeço a disponibilidade.",
				"É verdade, a dois até o trabalho sabe melhor.",
				"E quem ajuda também fica de coração cheio.",
				"Quero sim, assim terminamos antes do jantar.",
				"Nunca fez, e ainda cria boa vizinhança.",
				"Pedir ajuda também é uma forma de confiança."
			]
		},
		{
			id: "ajuda-ferramentas-e-reparacoes",
			topic: "Ferramentas e arranjos",
			openers: [
				"{b}, tens uma ferramenta que me possas emprestar por umas horas?",
				"Há arranjos pequenos que evitam problemas grandes.",
				"Gosto de reparar as coisas antes de pensar em comprar novas.",
				"Quem percebe de arranjos cá em {aldeia} vale ouro.",
				"{b}, sabes quem me pode ajudar com esta reparação?",
				"Uma ferramenta emprestada deve voltar limpa e a horas.",
				"Às vezes basta uma chave certa para resolver o problema.",
				"Prefiro pedir conselho antes de mexer no que não percebo."
			],
			replies: [
				"Tenho, {a}. Passa lá por casa e levas o que precisares.",
				"É verdade, tratar cedo poupa dinheiro e paciência.",
				"Também prefiro. Reparar é quase sempre melhor.",
				"Vale mesmo, e ainda ensina quem quer aprender.",
				"Sei de quem percebe disso, posso indicar-te.",
				"Concordo, assim empresta-se outra vez sem hesitar.",
				"E com calma, quase tudo tem arranjo."
			]
		},
		{
			id: "ajuda-cuidar-na-ausencia",
			topic: "Cuidar na ausência",
			openers: [
				"{b}, quando sais por uns dias, quem fica de olho na tua casa?",
				"Posso regar as tuas plantas enquanto estiveres fora, se quiseres.",
				"Ter um vizinho de confiança vale mais do que qualquer fechadura.",
				"Gosto de deixar tudo tratado antes de sair de {aldeia}.",
				"{b}, queres que recolha a tua correspondência na tua ausência?",
				"Cuidar da casa uns dos outros é tradição cá na terra.",
				"Uma luz acesa de vez em quando afasta más intenções.",
				"Quando volto, gosto de encontrar tudo como deixei."
			],
			replies: [
				"Costumo pedir a quem mora perto, {a}, e corre sempre bem.",
				"Agradeço muito, as plantas iam sentir a minha falta.",
				"É verdade, a confiança entre vizinhos não tem preço.",
				"Também deixo tudo arranjado, dá-me descanso.",
				"Quero sim, assim não se acumula nada à porta.",
				"E é uma tradição que vale a pena manter.",
				"Pequenos cuidados fazem uma grande diferença."
			]
		},
		{
			id: "ajuda-companhia-e-tempo",
			topic: "Companhia e tempo",
			openers: [
				"{b}, às vezes a melhor ajuda é só fazer companhia.",
				"Há dias em que uma conversa vale mais do que qualquer tarefa.",
				"Gosto de passar por casa de quem anda mais só.",
				"Dar tempo a alguém é das ajudas mais generosas.",
				"{b}, queres vir dar uma volta comigo sem pressas?",
				"Ouvir com atenção também é uma forma de ajudar.",
				"Quando alguém está em baixo, um gesto simples levanta o ânimo.",
				"Em {aldeia} ninguém devia sentir-se sem apoio."
			],
			replies: [
				"É verdade, {a}. A presença conta muito.",
				"Concordo, conversar alivia pesos que não se veem.",
				"E quem recebe a visita fica logo mais animado.",
				"Sim, tempo é o que temos de mais precioso.",
				"Quero sim, uma volta calma faz-me bem.",
				"Ouvir sem interromper é um dom raro.",
				"E esses gestos ficam na memória de quem os recebe."
			]
		}
	],
	humor: [
		{
			id: "humor-pequenas-confusoes",
			topic: "Pequenas confusões",
			openers: [
				"{b}, hoje procurei as chaves com elas na mão. Outra vez.",
				"Há dias em que a cabeça anda a passear sem mim.",
				"Entrei numa divisão e esqueci-me logo do que ia fazer.",
				"Gosto de rir das minhas próprias confusões, poupa-me aborrecimentos.",
				"{b}, também falas com os objetos quando eles desaparecem?",
				"A minha memória tem dias em que tira folga sem avisar.",
				"Já me aconteceu cumprimentar a mesma pessoa três vezes no mesmo dia.",
				"Se o esquecimento fosse desporto, eu já tinha medalha."
			],
			replies: [
				"Isso acontece-me todas as semanas, {a}.",
				"A minha também passeia, sobretudo de manhã cedo.",
				"Clássico. E depois volta-se atrás e lembra-se tudo.",
				"Rir de nós é meio caminho para o bom humor.",
				"Falo, e o pior é quando parece que respondem.",
				"A minha tira folga e nem deixa recado.",
				"Três vezes é sinal de muita simpatia, vá."
			]
		},
		{
			id: "humor-palavras-trocadas",
			topic: "Palavras trocadas",
			openers: [
				"{b}, ontem troquei duas palavras e saiu uma frase impossível.",
				"Há nomes que me fogem sempre na pior altura.",
				"Quando estou com pressa, a língua tropeça nas palavras.",
				"Gosto de inventar alcunhas carinhosas para as coisas do dia a dia.",
				"{b}, já disseste uma palavra a pensar noutra completamente diferente?",
				"Os trocadilhos maus são a minha especialidade assumida.",
				"Há expressões cá de {aldeia} que só quem cá vive percebe.",
				"Às vezes a frase sai tão torta que até eu fico a olhar."
			],
			replies: [
				"Conta lá isso, {a}, preciso de rir um bocado.",
				"A mim fogem-me os nomes e ficam as caras.",
				"A pressa é inimiga das frases bem ditas.",
				"E algumas alcunhas acabam por ficar para sempre.",
				"Já, e a cara de quem ouviu foi impagável.",
				"Os maus são os que fazem rir mais, curiosamente.",
				"É verdade, há um dialeto próprio cá da terra."
			]
		},
		{
			id: "humor-pequenos-desastres",
			topic: "Pequenos desastres",
			openers: [
				"{b}, hoje entornei o café antes do primeiro gole. Um talento.",
				"Há manhãs em que tudo cai, tropeça ou desaparece.",
				"A torrada cai sempre do lado da manteiga, já reparaste?",
				"Gosto de transformar desastres pequenos em histórias engraçadas.",
				"{b}, qual foi o teu desastre doméstico mais ridículo?",
				"Quando algo corre mal logo cedo, o dia fica logo marcado.",
				"Já perdi uma meia no cesto e encontrei-a uma semana depois.",
				"Se houver um objeto para tropeçar, os meus pés encontram-no."
			],
			replies: [
				"Isso é começar o dia com estilo, {a}.",
				"Há manhãs assim, resta rir e seguir em frente.",
				"É uma lei da natureza, tenho a certeza.",
				"E as histórias ficam melhores com o tempo.",
				"Uma vez fechei a porta com a chave do lado errado.",
				"Marcado, mas às vezes ainda se salva o dia.",
				"As meias têm vida própria, já desisti de perceber."
			]
		},
		{
			id: "humor-horta-e-animais",
			topic: "Horta e bicharada",
			openers: [
				"{b}, as minhas plantas têm mais personalidade do que muita gente.",
				"Há quem fale com as plantas, eu já lhes peço desculpa.",
				"Os pássaros cá de {aldeia} acordam antes de toda a gente.",
				"Gosto de ver os gatos da vizinhança a patrulhar as ruas.",
				"{b}, achas que os animais percebem quando estamos a rir deles?",
				"A minha horta decide sozinha o que quer dar cada ano.",
				"Há cães cá na aldeia que conhecem toda a gente pelo cheiro.",
				"Quando chove, os caracóis fazem festa nos caminhos."
			],
			replies: [
				"As minhas também, {a}, e algumas são teimosas.",
				"Pedir desculpa às plantas é sinal de bom coração.",
				"Acordam e ainda fazem questão de avisar toda a gente.",
				"Patrulham com uma seriedade que mete respeito.",
				"Percebem, e ainda fazem ar de ofendidos.",
				"A horta manda e nós obedecemos, é assim.",
				"Conhecem e ainda escolhem quem merece festa."
			]
		}
	],
	gostos: [
		{
			id: "gostos-descobrir-preferencias",
			topic: "Descobrir gostos",
			openers: [
				"{b}, ultimamente tenho andado a pensar em «{gosto}». Também gostas?",
				"Há qualquer coisa em «{gosto}» que me prende a atenção.",
				"Descobri há pouco o gosto por «{gosto}» e não quero outra coisa.",
				"{b}, entre «{gosto}» e «{gostoB}», qual preferes?",
				"Gosto de experimentar coisas novas, como «{gosto}».",
				"Quem me conhece sabe que «{gosto}» me faz feliz.",
				"Às vezes um gosto simples, como «{gosto}», muda o dia inteiro.",
				"{b}, conta-me um gosto teu que quase ninguém conhece."
			],
			replies: [
				"Gosto sim, {a}, «{gostoB}» também me diz muito.",
				"Percebo-te bem. «{gosto}» tem um encanto próprio.",
				"Que bom descobrir um gosto novo já em adulto.",
				"Entre os dois, fico com «{gostoB}», sem hesitar.",
				"Experimentar coisas novas mantém a cabeça jovem.",
				"Nota-se quando falas disso, os olhos brilham.",
				"É verdade, os gostos simples são os que duram."
			]
		},
		{
			id: "gostos-tempo-livre",
			topic: "Tempo livre",
			openers: [
				"{b}, no tempo livre dedico-me a «{gosto}» sempre que posso.",
				"Há dias em que só me apetece «{gosto}» e mais nada.",
				"O meu descanso ideal envolve «{gosto}» e boa companhia.",
				"{b}, como costumas passar o teu tempo livre cá em {aldeia}?",
				"Entre «{gosto}» e «{gostoB}», o fim de semana fica completo.",
				"Gosto de reservar umas horas só para «{gosto}».",
				"Quem tem um passatempo nunca está verdadeiramente sem nada para fazer.",
				"Às vezes troco «{gosto}» por «{gostoB}» só para variar."
			],
			replies: [
				"Isso soa a descanso a sério, {a}.",
				"Também tenho dias assim, e sabem-me muito bem.",
				"Boa companhia melhora qualquer passatempo.",
				"Costumo aproveitar para «{gostoB}», é o meu refúgio.",
				"Com esses dois, o fim de semana fica mesmo completo.",
				"Reservar tempo para nós devia ser regra.",
				"É verdade, um passatempo enche os dias vazios."
			]
		},
		{
			id: "gostos-partilhar-o-que-se-ama",
			topic: "Partilhar gostos",
			openers: [
				"{b}, um dia destes tens de experimentar «{gosto}» comigo.",
				"Partilhar «{gosto}» com quem gosto torna tudo melhor.",
				"Gosto de ensinar «{gosto}» a quem tem curiosidade.",
				"{b}, já tentaste «{gostoB}»? Acho que ias adorar.",
				"Há gostos que crescem quando são partilhados.",
				"Se um dia quiseres, mostro-te como faço «{gosto}».",
				"Entre amigos, «{gosto}» e «{gostoB}» rendem boas tardes.",
				"Aprendi «{gosto}» com alguém cá de {aldeia} e nunca mais larguei."
			],
			replies: [
				"Aceito o convite, {a}. Marca lá o dia.",
				"É verdade, partilhado sabe sempre melhor.",
				"E quem ensina também aprende pelo caminho.",
				"Ainda não tentei, mas fiquei com curiosidade.",
				"Concordo, há alegrias que pedem companhia.",
				"Quero sim, gosto de aprender com quem percebe.",
				"Boas tardes e boas conversas, é o que interessa."
			]
		}
	],
	objetivos: [
		{
			id: "objetivos-planos-para-o-ano",
			topic: "Planos e objetivos",
			openers: [
				"{b}, este ano quero mesmo conseguir «{objetivo}».",
				"Tenho um objetivo que me anda na cabeça: «{objetivo}».",
				"Gosto de definir metas claras, como «{objetivo}».",
				"{b}, tens algum plano grande para os próximos tempos?",
				"Se conseguir «{objetivo}», fico muito contente comigo.",
				"Um passo de cada vez e chego a «{objetivo}», espero eu.",
				"Há objetivos que pedem paciência, como «{objetivo}».",
				"Contar o meu objetivo em voz alta ajuda-me a não desistir."
			],
			replies: [
				"Acredito que consegues, {a}. Tens jeito para isso.",
				"É um bom objetivo, daqueles que valem o esforço.",
				"Metas claras ajudam a não perder o rumo.",
				"Tenho um plano em mente, ainda a amadurecer.",
				"E mereces essa alegria, pelo empenho que mostras.",
				"Passo a passo chega-se longe, é verdade.",
				"Paciência e constância fazem milagres."
			]
		},
		{
			id: "objetivos-superar-dificuldades",
			topic: "Superar dificuldades",
			openers: [
				"{b}, «{objetivo}» tem sido mais difícil do que eu imaginava.",
				"Há dias em que penso em desistir de «{objetivo}».",
				"Quando as coisas emperram, lembro-me de porque comecei.",
				"{b}, como fazes para não perder a motivação?",
				"Cada pequeno avanço em «{objetivo}» sabe a vitória.",
				"Aprendi que falhar faz parte do caminho para «{objetivo}».",
				"Gosto de celebrar as etapas, mesmo as mais pequenas.",
				"Se «{objetivo}» demorar, que demore, mas não desisto."
			],
			replies: [
				"Não desistas, {a}. Já avançaste mais do que pensas.",
				"Esses dias passam, o importante é continuar.",
				"Lembrar o porquê ajuda a aguentar o como.",
				"Divido tudo em passos pequenos e vou andando.",
				"E cada vitória pequena dá força para a próxima.",
				"Falhar ensina o que o sucesso esconde.",
				"Celebrar as etapas mantém o ânimo vivo."
			]
		},
		{
			id: "objetivos-sonhos-de-futuro",
			topic: "Sonhos de futuro",
			openers: [
				"{b}, se pudesses escolher, qual era o teu maior sonho?",
				"Sonho um dia conseguir «{objetivo}», sem pressas mas sem parar.",
				"Há sonhos que guardamos só para nós durante anos.",
				"Gosto de imaginar como será a vida depois de «{objetivo}».",
				"{b}, achas que ainda vou a tempo de «{objetivo}»?",
				"Um sonho partilhado ganha força, não achas?",
				"Mesmo que «{objetivo}» pareça longe, vale a pena tentar.",
				"O futuro constrói-se com os sonhos de hoje."
			],
			replies: [
				"O meu maior sonho ainda está a ganhar forma, {a}.",
				"Sem pressas mas sem parar é a fórmula certa.",
				"E quando finalmente se contam, ganham vida.",
				"Imaginar o depois ajuda a aguentar o agora.",
				"Vais a tempo, sim. Nunca é tarde para tentar.",
				"Ganha força e também testemunhas que nos apoiam.",
				"Vale sempre a pena tentar o que nos faz vibrar."
			]
		}
	],
	valores: [{
		id: "valores-o-que-conta",
		topic: "O que mais conta",
		openers: [
			"{b}, para mim, {valor} conta mais do que quase tudo.",
			"Há valores que não se negoceiam, como {valor}.",
			"Cresci a ouvir que {valor} vem sempre primeiro.",
			"{b}, o que é que mais valorizas numa pessoa?",
			"Quando há {valor}, as relações ficam mais sólidas.",
			"Gosto de gente que vive aquilo em que acredita.",
			"Em {aldeia}, {valor} ainda se vê no dia a dia.",
			"Às vezes é preciso defender {valor} mesmo quando custa."
		],
		replies: [
			"Concordo contigo, {a}. Sem isso, pouco resta.",
			"É verdade, há coisas que não têm preço.",
			"E essa lição fica para a vida inteira.",
			"Valorizo a coerência entre palavras e gestos.",
			"Sim, a confiança nasce desses alicerces.",
			"Também gosto. A coerência nota-se ao longe.",
			"E ainda bem que assim é cá na nossa terra."
		]
	}, {
		id: "valores-viver-com-coerencia",
		topic: "Viver com coerência",
		openers: [
			"{b}, tento viver de acordo com {valor}, nem sempre é fácil.",
			"Há escolhas difíceis em que {valor} aponta o caminho.",
			"Prefiro perder uma vantagem a faltar a {valor}.",
			"{b}, já tiveste de escolher entre o fácil e o certo?",
			"Quem preza {valor} dorme com mais descanso, acho eu.",
			"Os valores mostram-se nas pequenas decisões do dia a dia.",
			"Gosto de pensar que {valor} se aprende pelo exemplo.",
			"Em tempos difíceis, {valor} é uma âncora importante."
		],
		replies: [
			"Nem sempre é fácil, {a}, mas vale a pena.",
			"É nessas escolhas que se vê o carácter.",
			"Também prefiro. Há ganhos que saem caros.",
			"Já, e escolher o certo nem sempre foi simples.",
			"Concordo, a consciência tranquila não tem preço.",
			"É verdade, o dia a dia revela quem somos.",
			"O exemplo ensina mais do que mil palavras."
		]
	}],
	medos: [{
		id: "medos-receios-confessados",
		topic: "Receios confessados",
		openers: [
			"{b}, posso confessar-te uma coisa? Tenho receio de «{medo}».",
			"Há medos que guardamos calados, como «{medo}».",
			"Às vezes «{medo}» aparece-me na cabeça sem avisar.",
			"{b}, tens algum receio que te acompanhe há muito tempo?",
			"Falar de «{medo}» já me ajuda a lidar melhor com isso.",
			"Nem sempre é fácil admitir que «{medo}» me assusta.",
			"Gosto de pensar que os medos diminuem quando são partilhados.",
			"Há dias em que «{medo}» pesa mais do que o costume."
		],
		replies: [
			"Agradeço a confiança, {a}. Todos temos receios assim.",
			"Guardados calados, os medos crescem. Fazes bem em falar.",
			"Isso acontece a muita gente, não estás só nisso.",
			"Tenho um ou dois, sim, e aprendi a viver com eles.",
			"Falar alivia mesmo, é o primeiro passo.",
			"Admitir já é um ato de coragem, acredita.",
			"Partilhados, os medos perdem metade da força."
		]
	}, {
		id: "medos-enfrentar-com-calma",
		topic: "Enfrentar receios",
		openers: [
			"{b}, estou a tentar enfrentar «{medo}» um passo de cada vez.",
			"Respirar fundo ajuda quando «{medo}» aperta.",
			"Há receios que se vencem com prática e paciência.",
			"{b}, o que fazes quando um medo te visita?",
			"Não quero que «{medo}» decida por mim.",
			"Pedir apoio também é uma forma de enfrentar «{medo}».",
			"Cada vez que encaro «{medo}», fico um bocadinho mais forte.",
			"Gosto de me lembrar de que já superei coisas difíceis."
		],
		replies: [
			"Um passo de cada vez é o caminho certo, {a}.",
			"Respirar fundo parece simples, mas ajuda imenso.",
			"É verdade, a prática transforma o medo em hábito.",
			"Procuro companhia e falo sobre o assunto.",
			"E não vai decidir. Tu és mais forte do que isso.",
			"Pedir apoio é sinal de força, não de fraqueza.",
			"E essa força acumula-se, vais ver."
		]
	}],
	visitante_generico: [
		{
			id: "visitante-generico-primeiro-encontro",
			topic: "Conhecer um visitante",
			openers: [
				"Olá, {visitante}! É a primeira vez em {aldeia}?",
				"Que bom ver caras novas por {aldeia}, {visitante}. De onde vens?",
				"{visitante}, já tinhas ouvido falar da nossa aldeia?",
				"Olá! Sou {a} e vivo cá em {aldeia}. Como te chamas?",
				"{visitante}, vieste de {origem} até cá? Que viagem!",
				"Se precisares de alguma indicação, {visitante}, é só pedires.",
				"O que te trouxe a {aldeia}, {visitante}?",
				"{visitante}, espero que estejas a gostar de cá estar."
			],
			replies: [
				"Olá, {a}! É a minha primeira vez cá e estou a adorar.",
				"Vim de {origem} e a viagem correu muito bem.",
				"Já tinha ouvido falar, mas ao vivo é ainda melhor.",
				"Prazer em conhecer-te, {a}. {motivo}",
				"A viagem foi longa, mas valeu bem a pena.",
				"Agradeço a simpatia. Por agora estou a orientar-me bem.",
				"Estou a gostar muito, a aldeia tem um encanto raro."
			]
		},
		{
			id: "visitante-generico-mostrar-a-aldeia",
			topic: "Mostrar a aldeia",
			openers: [
				"{visitante}, já passaste por {local}? É dos meus sítios preferidos.",
				"Se quiseres, mostro-te os cantos mais bonitos de {aldeia}.",
				"{visitante}, não saias de cá sem conheceres {local}.",
				"Há recantos em {aldeia} que só quem cá vive conhece.",
				"{visitante}, o que já viste da aldeia até agora?",
				"Uma volta calma por {aldeia} é o melhor programa, acredita.",
				"{visitante}, queres que te indique onde se come bem cá?",
				"Ao fim do dia, {local} fica especialmente agradável."
			],
			replies: [
				"Ainda não passei, {a}, mas fica já na minha lista.",
				"Aceito com gosto. Nada como quem conhece a terra.",
				"Então tenho mesmo de lá ir antes de partir.",
				"São esses recantos que eu mais gosto de descobrir.",
				"Vi pouco ainda, mas tudo me tem agradado.",
				"Uma volta calma era mesmo o que eu procurava.",
				"Quero sim, aceito todas as boas recomendações."
			]
		},
		{
			id: "visitante-generico-despedida-e-regresso",
			topic: "Despedida e regresso",
			openers: [
				"{visitante}, já estás de partida? Passou depressa.",
				"Espero que leves boas memórias de {aldeia}, {visitante}.",
				"{visitante}, quando voltares, a porta está aberta.",
				"Foi um prazer conhecer-te cá na aldeia, {visitante}.",
				"{visitante}, o que vais contar de {aldeia} quando voltares para {origem}?",
				"Se um dia pensares em ficar mais tempo, {aldeia} recebe-te bem.",
				"{visitante}, levas contigo alguma coisa da nossa terra?",
				"Que a viagem de regresso corra bem, {visitante}."
			],
			replies: [
				"Passou depressa demais, {a}. Fiquei com vontade de ficar.",
				"Levo memórias ótimas e muita vontade de voltar.",
				"Agradeço imenso a hospitalidade de toda a gente.",
				"O prazer foi meu. Receberam-me muito bem cá.",
				"Vou contar que {aldeia} é pequena mas cheia de alma.",
				"Quem sabe um dia. A ideia não me sai da cabeça.",
				"Levo boas histórias e alguns sabores na bagagem."
			]
		}
	],
	visitante_anfitriao: [{
		id: "visitante-anfitriao-receber-em-casa",
		topic: "Receber em casa",
		openers: [
			"{visitante}, entra e fica à vontade, a casa é tua.",
			"Preparei tudo para a tua visita, {visitante}. Espero que gostes.",
			"{visitante}, descansa um bocado da viagem de {origem} até cá.",
			"Que bom ter-te cá em casa outra vez, {visitante}.",
			"{visitante}, se precisares de alguma coisa, diz sem cerimónia.",
			"A tua visita era mesmo o que faltava a esta casa, {visitante}.",
			"{visitante}, queres que te mostre onde fica tudo?",
			"Fica o tempo que quiseres, {visitante}, sem pressas."
		],
		replies: [
			"Agradeço muito, {a}. Sinto-me logo em casa.",
			"Está tudo ótimo, nota-se o carinho nos pormenores.",
			"A viagem foi longa, um descanso vem mesmo a calhar.",
			"Também tinha saudades de cá estar contigo.",
			"Está tudo perfeito, não me falta nada.",
			"E a mim faltava-me esta calma de {aldeia}.",
			"Mostra-me só o essencial, o resto vou descobrindo."
		]
	}, {
		id: "visitante-anfitriao-planos-da-visita",
		topic: "Planos da visita",
		openers: [
			"{visitante}, o que te apetece fazer enquanto cá estiveres?",
			"Pensei em mostrar-te {local} e mais uns cantos de {aldeia}.",
			"{visitante}, vamos tratar do motivo da visita com calma, sem pressas.",
			"Há tempo para tudo: descansar, passear e conversar, {visitante}.",
			"{visitante}, queres conhecer mais gente cá da aldeia?",
			"Se o tempo ajudar, fazemos uma volta grande por {aldeia}.",
			"{visitante}, há algum sítio que tenhas mesmo vontade de ver?",
			"O plano é simples, {visitante}: aproveitar sem pressas."
		],
		replies: [
			"Apetece-me sobretudo descansar e conversar contigo, {a}.",
			"Adoro a ideia. Quero conhecer a aldeia pelos teus olhos.",
			"Com calma é como as coisas correm melhor. {motivo}",
			"Esse plano soa-me perfeito, sem correrias.",
			"Quero sim, toda a gente cá parece muito acolhedora.",
			"Uma volta grande era mesmo o que me apetecia.",
			"Tenho curiosidade por {local}, ouvi falar bem daí."
		]
	}],
	visitante_turista: [{
		id: "visitante-turista-descobrir-a-terra",
		topic: "Visitante de passagem",
		openers: [
			"{visitante}, vieste conhecer {aldeia} por uns dias?",
			"Quem vem de {origem} costuma surpreender-se com a nossa calma.",
			"{visitante}, já tens um sítio preferido cá na aldeia?",
			"Se procuras descanso, {visitante}, escolheste bem o destino.",
			"{visitante}, o que te fez escolher {aldeia} para esta viagem?",
			"Não deixes de passar por {local}, {visitante}, vale a visita.",
			"{visitante}, quantos dias pensas ficar por cá?",
			"Espero que leves daqui vontade de voltar, {visitante}."
		],
		replies: [
			"Vim por uns dias, {a}, e já estou a pensar em prolongar.",
			"A calma daqui é mesmo o que eu procurava.",
			"Ainda estou a descobrir, mas {local} encantou-me.",
			"Escolhi bem, sim. Dorme-se aqui como em poucos sítios.",
			"Ouvi falar da aldeia e fiquei com curiosidade.",
			"Fica prometido, vou lá ainda hoje.",
			"Fico pouco tempo, infelizmente, mas volto de certeza."
		]
	}],
	visitante_parente: [{
		id: "visitante-parente-visita-de-familia",
		topic: "Visita de família",
		openers: [
			"{visitante}, que alegria ver-te cá em {aldeia} outra vez!",
			"A família junta é sempre motivo de festa, {visitante}.",
			"{visitante}, a viagem desde {origem} correu bem?",
			"Há quanto tempo não nos víamos, {visitante}? Tempo demais.",
			"{visitante}, a casa enche-se de vida quando cá estás.",
			"Conta-me as novidades da família, {visitante}, quero saber tudo.",
			"{visitante}, ficas cá quantos dias desta vez?",
			"Quando a família se junta em {aldeia}, sabe sempre a pouco."
		],
		replies: [
			"A alegria é minha, {a}. Tinha muitas saudades disto.",
			"É verdade, família junta aquece qualquer casa.",
			"Correu bem, e a chegada a {aldeia} soube ainda melhor.",
			"Tempo demais, sim. Temos de nos ver mais vezes.",
			"E eu encho-me de energia quando cá venho.",
			"Há novidades boas para contar, prepara-te.",
			"Fico poucos dias, mas vou aproveitar cada um."
		]
	}],
	visitante_circo: [{
		id: "visitante-circo-chegada-do-espetaculo",
		topic: "Chegada do circo",
		openers: [
			"{visitante}, a aldeia inteira está curiosa com o vosso espetáculo!",
			"Há muito tempo que {aldeia} não recebia um circo, {visitante}.",
			"{visitante}, vieste de {origem} com a companhia toda?",
			"As crianças cá da terra não falam de outra coisa, {visitante}.",
			"{visitante}, quanto tempo pensam ficar por {aldeia}?",
			"Se precisarem de alguma coisa para montar tudo, é só dizer, {visitante}.",
			"{visitante}, qual é o número de que mais te orgulhas?",
			"Um circo em {aldeia} é um acontecimento raro, {visitante}."
		],
		replies: [
			"Fico contente, {a}. Preparamos um espetáculo especial.",
			"Então vamos dar o nosso melhor para esta terra.",
			"Viemos de {origem} com a companhia quase toda.",
			"As crianças são o melhor público que existe.",
			"Ficamos poucos dias, mas intensos, prometo.",
			"Agradeço a disponibilidade, pode vir a calhar.",
			"Há um número novo que ainda me deixa com borboletas na barriga."
		]
	}],
	visitante_feirante: [{
		id: "visitante-feirante-dia-de-feira",
		topic: "Dia de feira",
		openers: [
			"{visitante}, a tua banca já está montada para a feira?",
			"Nos dias de feira, {aldeia} enche-se de movimento, {visitante}.",
			"{visitante}, vieste de {origem} só para a feira cá da terra?",
			"O que trazes de bom para vender hoje, {visitante}?",
			"{visitante}, as vendas cá em {aldeia} costumam correr bem?",
			"Gosto do cheiro e das cores das bancas da feira, {visitante}.",
			"{visitante}, se precisares de ajuda a montar, conta comigo.",
			"A feira traz vida a {aldeia}, {visitante}, toda a gente gosta."
		],
		replies: [
			"Quase montada, {a}, faltam só os últimos pormenores.",
			"É verdade, a feira muda logo o ambiente da aldeia.",
			"Vim de {origem}, sim, esta feira vale a viagem.",
			"Trago produtos frescos e algumas novidades para mostrar.",
			"Costumam correr bem, o povo cá é fiel.",
			"E eu gosto de ver a aldeia a passear entre bancas.",
			"Agradeço, uma ajuda extra vem sempre a calhar."
		]
	}],
	visitante_musico: [{
		id: "visitante-musico-musica-na-aldeia",
		topic: "Música na aldeia",
		openers: [
			"{visitante}, a tua música vai encher {aldeia} de alegria.",
			"Há muito tempo que não tínhamos música ao vivo cá, {visitante}.",
			"{visitante}, vieste de {origem} para tocar para nós?",
			"Que instrumento trazes contigo, {visitante}?",
			"{visitante}, a aldeia inteira está curiosa para te ouvir.",
			"Se precisares de um canto para ensaiar, arranja-se, {visitante}.",
			"{visitante}, tocas também pedidos de quem cá vive?",
			"Uma noite de música aqui ia ser memorável, {visitante}."
		],
		replies: [
			"Espero que sim, {a}. Toco com muito gosto para esta terra.",
			"Então vou caprichar, prometo uma noite especial.",
			"Vim de {origem}, sim, e a viagem valeu a pena.",
			"Trago o meu instrumento de sempre, já com muitas histórias.",
			"Essa curiosidade dá-me ainda mais vontade de tocar.",
			"Agradeço, um canto calmo para ensaiar ajuda muito.",
			"Toco pedidos sim, sobretudo os que trazem memórias."
		]
	}],
	visitante_emigrante: [{
		id: "visitante-emigrante-regresso-a-terra",
		topic: "Regresso à terra",
		openers: [
			"{visitante}, que bom ver-te de volta a {aldeia}!",
			"Quem partiu nunca esquece a terra, não é, {visitante}?",
			"{visitante}, como está a vida lá por {origem}?",
			"A aldeia mudou um bocadinho desde que partiste, {visitante}.",
			"{visitante}, desta vez ficas mais tempo cá?",
			"Há sempre um lugar à mesa para quem regressa, {visitante}.",
			"{visitante}, o que é que mais te faz falta de {aldeia}?",
			"Conta-me como têm sido os teus dias longe daqui, {visitante}."
		],
		replies: [
			"Que bom estar de volta, {a}. Sinto-me logo em casa.",
			"Nunca se esquece. A terra fica sempre cá dentro.",
			"A vida por {origem} vai andando, com saudades à mistura.",
			"Mudou, sim, mas o essencial continua igual.",
			"Desta vez fico mais uns dias, quero aproveitar.",
			"Esse lugar à mesa sabe-me melhor do que imaginas.",
			"Faz-me falta a calma e as caras conhecidas."
		]
	}],
	visitante_tecnico: [{
		id: "visitante-tecnico-trabalho-na-aldeia",
		topic: "Trabalho técnico",
		openers: [
			"{visitante}, vieste tratar de alguma reparação cá em {aldeia}?",
			"Quando algo avaria, quem percebe do assunto vale ouro, {visitante}.",
			"{visitante}, vieste de {origem} só para este trabalho?",
			"Se precisares de alguma coisa durante o serviço, diz, {visitante}.",
			"{visitante}, o problema parece-te complicado de resolver?",
			"A aldeia agradece quem vem arranjar o que está avariado, {visitante}.",
			"{visitante}, quanto tempo achas que demora o arranjo?",
			"Gosto de aprender a olhar para quem sabe trabalhar, {visitante}."
		],
		replies: [
			"Vim sim, {a}, e já tenho uma ideia do problema.",
			"Faço o melhor que posso, com calma e cuidado.",
			"Vim de {origem}, sim, o trabalho chamou-me cá.",
			"Agradeço. Por agora tenho tudo o que preciso.",
			"É trabalhoso, mas tem solução, sem preocupação.",
			"E eu gosto de deixar tudo a funcionar como deve ser.",
			"Se correr bem, fica resolvido ainda hoje."
		]
	}],
	visitante_noivo: [{
		id: "visitante-noivo-antes-do-casamento",
		topic: "Antes do casamento",
		openers: [
			"{visitante}, o grande dia está quase a chegar, não está?",
			"A aldeia inteira anda animada com o casamento, {visitante}.",
			"{visitante}, vieste de {origem} para preparar tudo com calma?",
			"Como andam os nervos antes do casamento, {visitante}?",
			"{visitante}, se precisares de ajuda com os preparativos, conta comigo.",
			"É bonito ver duas vidas a juntarem-se cá em {aldeia}, {visitante}.",
			"{visitante}, já está tudo tratado para o grande dia?",
			"Espero que o dia do casamento seja inesquecível, {visitante}."
		],
		replies: [
			"Está quase, {a}, e a emoção cresce todos os dias.",
			"Sinto esse carinho da aldeia e fico muito contente.",
			"Vim de {origem} com tempo, para não deixar nada ao acaso.",
			"Os nervos andam cá, mas são dos bons.",
			"Agradeço imenso, toda a ajuda é bem-vinda.",
			"É bonito mesmo, e {aldeia} torna tudo mais especial.",
			"Quase tudo tratado, faltam só pequenos pormenores."
		]
	}],
	especial_casamento: [{
		id: "especial-casamento-pedido",
		topic: "Pedido de casamento",
		openers: [
			"{b}, tenho pensado muito em nós e no futuro que quero construir contigo.",
			"Há uma pergunta que ando a guardar há algum tempo, {b}.",
			"{b}, contigo, até os dias comuns se tornam especiais.",
			"Quero passar o resto dos meus dias ao teu lado, {b}.",
			"{b}, aceitas casar comigo e partilhar a vida inteira?",
			"Desde que te conheci, {b}, tudo ganhou outro sentido.",
			"{b}, imagino a nossa casa, as nossas rotinas, a nossa história.",
			"Não quero imaginar o futuro sem ti, {b}. Casas comigo?"
		],
		replies: [
			"Sim, {a}! Sim, com todo o meu coração.",
			"Estava à espera desta pergunta há tanto tempo.",
			"Aceito, e quero construir esse futuro contigo.",
			"Fizeste-me a pessoa mais feliz de {aldeia} hoje.",
			"Sim! Vamos contar a toda a gente cá da terra.",
			"Também não imagino a vida sem ti. Aceito.",
			"Que alegria, {a}. Este é o começo de tudo."
		]
	}],
	especial_reconciliacao: [{
		id: "especial-reconciliacao-fazer-as-pazes",
		topic: "Fazer as pazes",
		openers: [
			"{b}, podemos conversar com calma? Não gosto de estar assim contigo.",
			"Pensei muito no que aconteceu e quero pedir-te desculpa, {b}.",
			"{b}, a nossa amizade vale mais do que este mal-entendido.",
			"Se te magoei, {b}, lamento mesmo. Não era a minha intenção.",
			"{b}, fazemos as pazes? Sinto falta das nossas conversas.",
			"Prefiro resolver isto a falar, {b}, do que deixar crescer o silêncio.",
			"{b}, reconheço a minha parte no que correu mal.",
			"Gostava que voltássemos a estar bem, {b}, como antes."
		],
		replies: [
			"Também quero fazer as pazes, {a}. Senti a tua falta.",
			"Agradeço as tuas palavras. Está desculpado o que houve.",
			"Tens razão, a amizade vale mais do que isto.",
			"Ouvir isso ajuda-me muito. Vamos recomeçar.",
			"Fazemos as pazes, sim. E sem guardar mágoas.",
			"Conversar foi a melhor decisão, agradeço teres vindo.",
			"Reconheço também a minha parte. Estamos bem agora."
		]
	}],
	especial_zanga: [{
		id: "especial-zanga-dizer-o-que-magoa",
		topic: "Dizer o que magoa",
		openers: [
			"{b}, preciso de te dizer uma coisa que me tem magoado.",
			"Não gostei da maneira como as coisas correram, {b}.",
			"{b}, quando falas assim comigo, fico mesmo triste.",
			"Há limites que não quero ver ultrapassados, {b}.",
			"{b}, esperava outra atitude da tua parte, sinceramente.",
			"Prefiro dizer-te isto na cara, {b}, do que guardar ressentimento.",
			"{b}, o que aconteceu não pode voltar a repetir-se.",
			"Tenho uma zanga contigo, {b}, e preciso que percebas porquê."
		],
		replies: [
			"Ouço-te, {a}. Conta-me o que te magoou.",
			"Lamento que tenhas ficado assim. Não foi minha intenção.",
			"Tens razão em dizer-mo. Vou ter mais cuidado.",
			"Percebo os teus limites e vou respeitá-los.",
			"Desculpa ter-te desiludido. Quero corrigir isto.",
			"Prefiro também a franqueza, mesmo quando custa ouvir.",
			"Não se vai repetir, tens a minha palavra."
		]
	}],
	especial_romance: [{
		id: "especial-romance-primeiro-passo",
		topic: "Primeiro passo",
		openers: [
			"{b}, gosto muito da tua companhia, mais do que consigo disfarçar.",
			"Há qualquer coisa entre nós que me faz sorrir, {b}.",
			"{b}, queres encontrar-te comigo um dia destes, só nós dois?",
			"Quando estás perto, {b}, o dia fica logo mais leve.",
			"{b}, penso em ti mais vezes do que devia confessar.",
			"Gostava de te conhecer melhor, {b}, sem pressas.",
			"{b}, aceitas um passeio comigo ao fim do dia?",
			"O teu sorriso tem um efeito estranho em mim, {b}."
		],
		replies: [
			"Também gosto da tua companhia, {a}, e muito.",
			"Sinto o mesmo. Há aqui qualquer coisa especial.",
			"Quero sim. Marca o dia que eu apareço.",
			"E o meu dia também fica mais leve contigo.",
			"Confesso que também penso em ti muitas vezes.",
			"Sem pressas é perfeito. Vamos conhecendo-nos.",
			"Aceito o passeio e a companhia, com gosto."
		]
	}],
	especial_rumor_resposta: [{
		id: "especial-rumor-ouvir-e-responder",
		topic: "Ouvir um rumor",
		openers: [
			"{b}, já ouviste o que andam a dizer por aí?",
			"Chegou-me um rumor aos ouvidos, {b}, queres ouvir?",
			"{b}, dizem por {aldeia} uma coisa curiosa...",
			"Não sei se é verdade, {b}, mas contam que..."
		],
		replies: [
			"Isso cheira-me a exagero, {a}. Prefiro confirmar antes de acreditar.",
			"Já ouvi versões diferentes, por isso desconfio um bocadinho.",
			"Se for verdade, é uma novidade e tanto cá para a aldeia.",
			"Quem conta um conto acrescenta um ponto, já se sabe.",
			"Não gosto de espalhar coisas sem saber se são verdade.",
			"Isso merece ser confirmado com quem sabe do assunto.",
			"Ouvindo-te, fico com mais curiosidade do que certeza.",
			"Vamos esperar pelos factos antes de tirar conclusões."
		]
	}],
	especial_memoria: [{
		id: "especial-memoria-recordar-juntos",
		topic: "Recordar juntos",
		openers: [
			"{b}, lembras-te disto: {memoria}?",
			"Hoje veio-me à cabeça uma memória: {memoria}.",
			"{b}, há momentos que nunca se esquecem, como este: {memoria}.",
			"Estava a recordar isto: {memoria}. E sorri para mim.",
			"{b}, há uma memória que ainda me faz rir: {memoria}.",
			"Guardo com carinho esta memória: {memoria}.",
			"{b}, o tempo passa, mas isto fica para sempre: {memoria}.",
			"Se fechar os olhos, ainda vejo isto: {memoria}."
		],
		replies: [
			"Lembro-me perfeitamente, {a}. Que tempos bons.",
			"Essa memória também me aquece o coração.",
			"Há momentos assim que valem uma vida inteira.",
			"E eu sorrio só de te ouvir contar.",
			"Foi mesmo engraçado, ainda hoje me rio disso.",
			"Guardar memórias assim é um tesouro.",
			"Fica para sempre, sim, e ainda bem."
		]
	}],
	especial_memoria_antiga: [{
		id: "especial-memoria-antiga-de-outros-tempos",
		topic: "Memória antiga",
		openers: [
			"{b}, há {anos} aconteceu isto: {memoria}. Lembras-te?",
			"Passaram {anos} desde isto: {memoria}. Custa a acreditar.",
			"{b}, naqueles tempos, há {anos}, {memoria}.",
			"Quem diria que isto já foi há {anos}: {memoria}?",
			"{b}, conto esta história há {anos}: {memoria}.",
			"Há {anos}, {aldeia} era outra. Lembro-me disto: {memoria}.",
			"{b}, isto acompanha-me há {anos}: {memoria}.",
			"Olho {anos} para trás e vejo isto: {memoria}."
		],
		replies: [
			"Lembro-me como se fosse ontem, {a}, apesar dos anos.",
			"O tempo voa, mas a memória fica bem viva.",
			"Naqueles tempos tudo parecia mais simples.",
			"Custa a acreditar, sim, passou num instante.",
			"E é uma história que merece continuar a ser contada.",
			"A aldeia mudou, mas essas memórias ficam.",
			"Há memórias que o tempo não consegue apagar."
		]
	}],
	especial_servico_fechado: [{
		id: "especial-servico-fechado-porta-fechada",
		topic: "Serviço fechado",
		openers: [
			"{b}, passei por {servico} e encontrei a porta fechada.",
			"Passei por {servico} para tratar de um assunto, {b}, mas encontrei tudo fechado.",
			"{b}, sabes a que horas abre {servico}? Encontrei a porta fechada.",
			"Hoje {servico} não abriu, {b}, e eu precisava mesmo de lá ir.",
			"{b}, outra vez a porta de {servico} fechada quando lá cheguei.",
			"Tive de voltar para trás, {b}: não havia atendimento em {servico}.",
			"{b}, achas que {servico} abre ainda hoje?",
			"Sem {servico} a funcionar, {b}, há coisas que ficam por tratar."
		],
		replies: [
			"Também já me aconteceu, {a}. É frustrante.",
			"Talvez abra mais tarde, vale a pena tentar outra vez.",
			"Não sei o horário certo, mas posso perguntar por aí.",
			"Quando um serviço fecha sem aviso, complica tudo.",
			"Acontece mais vezes do que devia, infelizmente.",
			"Volta amanhã cedo, costuma ser mais garantido.",
			"Espero que abra, há muita gente a precisar."
		]
	}]
};
// src/agents/dialogueLibrary.ts
var DIALOGUE_LIBRARY = {
	...DIALOGUE_SCENES_A,
	...DIALOGUE_SCENES_B,
	...DIALOGUE_SCENES_C
};
var MAX_RECENT_FRAGMENTS = 360;
var MAX_RECENT_TOPICS = 48;
function memoryOf(state) {
	if (!state.dialogueMemory) state.dialogueMemory = {
		recentFragments: [],
		recentTopics: []
	};
	state.dialogueMemory.recentFragments ??= [];
	state.dialogueMemory.recentTopics ??= [];
	return state.dialogueMemory;
}
function hash01(state, salt) {
	let h = 0x811c9dc5 ^ (state.seed | 0);
	const text = `${state.counters.dialogue}|${state.clock.totalTicks}|${salt}`;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	h ^= h >>> 15;
	h = Math.imul(h, 0x85ebca77);
	h ^= h >>> 13;
	return (h >>> 0) / 4294967296;
}
function pickLocal(state, items, salt) {
	return items[Math.min(items.length - 1, Math.floor(hash01(state, salt) * items.length))];
}
function weightedLocal(state, entries, salt) {
	const valid = entries.filter((e) => e.weight > 0);
	if (valid.length === 0) return entries[0].item;
	const total = valid.reduce((acc, e) => acc + e.weight, 0);
	let roll = hash01(state, salt) * total;
	for (const entry of valid) {
		roll -= entry.weight;
		if (roll <= 0) return entry.item;
	}
	return valid[valid.length - 1].item;
}
function render(template, vars) {
	return template.replace(/\{(\w+)\}/g, (_m, key) => vars[key] ?? "").replace(/\s+([,.!?;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
}
var normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function rotating(items, seed, fallback) {
	if (!items || items.length === 0) return fallback;
	return items[Math.abs(seed) % items.length];
}
function baseVars(state, a, b, locId, extra = {}) {
	const location = state.locations.find((l) => l.id === locId);
	const seed = state.clock.totalTicks + state.counters.dialogue * 7;
	return {
		a: a.firstName,
		b: b.firstName,
		aldeia: state.villageName,
		local: location?.name ?? state.villageName,
		profissao: (a.profession || "habitante").toLowerCase(),
		profissaoB: (b.profession || "habitante").toLowerCase(),
		gosto: rotating(a.likes, seed, "um passeio sem pressas"),
		gostoB: rotating(b.likes, seed + 3, "uma boa conversa"),
		medo: rotating(a.fears, seed + 1, "que a aldeia perca o seu ritmo"),
		objetivo: a.lifeGoal || "viver bem nesta aldeia",
		valor: rotating(a.values, seed + 2, "boa vizinhança").toLowerCase(),
		noticia: (state.recentNews[0] ?? "a vida da aldeia segue o seu ritmo").replace(/\.$/, ""),
		temperatura: `${Math.round(state.weather.temperature)}°C`,
		vento: `${Math.round(state.weather.windKmh)} km/h`,
		estacao: {
			primavera: "primavera",
			verao: "verão",
			outono: "outono",
			inverno: "inverno"
		}[state.clock.season] ?? state.clock.season,
		servico: "o serviço",
		origem: "longe daqui",
		visitante: b.firstName,
		motivo: "Vim conhecer a aldeia.",
		gentilico: demonymOf(state),
		festa: state.clock.activeHoliday ?? "a festa da aldeia",
		evento: state.activeEvents[0]?.title ?? "o que se passa na aldeia",
		memoria: "aquilo que vivemos juntos",
		anos: "alguns",
		...extra
	};
}
/**
* Escolhe um fragmento evitando os recentes. `pairKey` faz a mesma frase
* tardar ainda mais a voltar ao mesmo par de pessoas.
*/
function pickFragment(state, scene, kind, fragments, pairKey) {
	const mem = memoryOf(state);
	const recent = new Set(mem.recentFragments);
	const indexed = fragments.map((text, i) => ({
		text,
		id: `${scene.id}.${kind}${i}`
	}));
	const fresh = indexed.filter((f) => !recent.has(f.id) && !recent.has(`${pairKey}|${f.id}`));
	if (fresh.length > 0) return pickLocal(state, fresh, `${pairKey}|${scene.id}.${kind}`);
	const age = (id) => {
		const at = mem.recentFragments.lastIndexOf(id);
		return at === -1 ? -1 : at;
	};
	return [...indexed].sort((x, y) => age(x.id) - age(y.id))[0];
}
function remember(state, pairKey, topic, fragmentIds) {
	const mem = memoryOf(state);
	for (const id of fragmentIds) mem.recentFragments.push(id, `${pairKey}|${id}`);
	if (mem.recentFragments.length > MAX_RECENT_FRAGMENTS) mem.recentFragments.splice(0, mem.recentFragments.length - MAX_RECENT_FRAGMENTS);
	mem.recentTopics.push(topic);
	if (mem.recentTopics.length > MAX_RECENT_TOPICS) mem.recentTopics.splice(0, mem.recentTopics.length - MAX_RECENT_TOPICS);
}
function topicWeight(state, topic) {
	const recent = memoryOf(state).recentTopics;
	const last6 = recent.slice(-6);
	const last16 = recent.slice(-16);
	if (last6.includes(topic)) return .22;
	if (last16.includes(topic)) return .55;
	return 1;
}
function sceneFreshness(state, scene) {
	const recent = new Set(memoryOf(state).recentFragments);
	const total = scene.openers.length + scene.replies.length;
	if (total === 0) return .1;
	let fresh = 0;
	scene.openers.forEach((_t, i) => {
		if (!recent.has(`${scene.id}.o${i}`)) fresh += 1;
	});
	scene.replies.forEach((_t, i) => {
		if (!recent.has(`${scene.id}.r${i}`)) fresh += 1;
	});
	return .25 + fresh / total * 1.5;
}
var VOICE_CLOSINGS = {
	calmo: [
		"Vamos com calma, que tudo se compõe.",
		"Sem pressas: a aldeia tem o seu tempo.",
		"Respira-se melhor quando não se corre.",
		"Passo a passo, chega-se lá.",
		"Não vale a pena aquecer a cabeça com isto.",
		"O importante é manter a serenidade.",
		"Devagar também se vai ao longe.",
		"Há dias para correr e dias para abrandar."
	],
	impulsivo: [
		"E não fico à espera de ninguém!",
		"Se é para fazer, faz-se já!",
		"Quem hesita perde a vez.",
		"Prefiro arrepender-me de tentar.",
		"A vida não espera por indecisos.",
		"Vamos a isso, sem rodeios!",
		"Parado é que não fico.",
		"Hoje ainda trato disto, vais ver."
	],
	melancolico: [
		"Há dias em que tudo pesa um bocadinho mais.",
		"Às vezes bate uma saudade sem nome.",
		"O tempo passa e deixa marcas.",
		"Nem sempre o coração acompanha o calendário.",
		"Fica um silêncio cá dentro, sabes?",
		"A aldeia também tem os seus dias cinzentos.",
		"Recordar também é uma forma de ficar.",
		"Há memórias que nunca largam a gente."
	],
	alegre: [
		"E isso já me põe o dia a brilhar!",
		"Há sempre um motivo para sorrir.",
		"A boa disposição também se partilha.",
		"Quem ri por último, ri melhor — e eu rio cedo.",
		"Um dia assim até sabe a festa.",
		"Vamos aproveitar enquanto dura!",
		"Com boa companhia, tudo sabe melhor.",
		"A alegria mora nas coisas pequenas."
	],
	reservado: [
		"É só o que tinha para dizer.",
		"Não sou de grandes discursos.",
		"Fica entre nós.",
		"Prefiro observar primeiro.",
		"Poucas palavras, mas sinceras.",
		"Não gosto de fazer alarido."
	],
	sociavel: [
		"Temos de juntar mais gente a esta conversa!",
		"Adoro quando a aldeia se encontra assim.",
		"Conta-me tudo, sem saltar pormenores.",
		"Uma boa conversa vale por meio dia de trabalho.",
		"Quem tem vizinhos assim, tem tudo.",
		"Logo à tarde continuamos, combinado?",
		"A aldeia vive destas conversas.",
		"Não há nada como pôr a conversa em dia."
	]
};
function maybeVoiceClosing(state, temperament, line, pairKey, probability) {
	const pool = temperament ? VOICE_CLOSINGS[temperament] : void 0;
	if (!pool || pool.length === 0) return { text: line };
	if (!/[.!]$/.test(line.trim())) return { text: line };
	if (hash01(state, `${pairKey}|voz-${temperament}`) >= probability) return { text: line };
	const picked = pickFragment(state, {
		id: `voz-${temperament}`,
		topic: "",
		openers: pool,
		replies: []
	}, "o", pool, pairKey);
	return {
		text: `${line} ${picked.text}`,
		id: picked.id
	};
}
/** Escolhe uma cena de uma categoria concreta (ex.: especial_romance). */
function pickDialogueFromCategory(state, category, a, b, locId, extra = {}) {
	const scenes = DIALOGUE_LIBRARY[category] ?? DIALOGUE_LIBRARY.quotidiano;
	const pairKey = [a.id, b.id].sort().join("|");
	const scene = weightedLocal(state, scenes.map((s) => ({
		item: s,
		weight: sceneFreshness(state, s) * topicWeight(state, s.topic)
	})), `${pairKey}|cena|${category}`);
	const vars = baseVars(state, a, b, locId, extra);
	const opener = pickFragment(state, scene, "o", scene.openers, pairKey);
	const reply = pickFragment(state, scene, "r", scene.replies, pairKey);
	const ids = [opener.id, reply.id];
	let first = render(opener.text, vars);
	let second = render(reply.text, vars);
	const voiceA = maybeVoiceClosing(state, a.temperament, first, pairKey, .16);
	first = voiceA.text;
	if (voiceA.id) ids.push(voiceA.id);
	const voiceB = maybeVoiceClosing(state, b.temperament, second, pairKey, .12);
	second = voiceB.text;
	if (voiceB.id) ids.push(voiceB.id);
	remember(state, pairKey, scene.topic, ids);
	return {
		topic: scene.topic,
		category,
		lines: [first, second]
	};
}
function professionCategory(a) {
	const p = normalize(a.profession || "");
	if (/pescador|pescadora|marinheiro|peixe/.test(p)) return "profissao_pesca";
	if (/padeir|padaria/.test(p)) return "profissao_padaria";
	if (/cafe|barista/.test(p)) return "profissao_cafe";
	if (/merce|mercado|loja|comerciante/.test(p)) return "profissao_mercado";
	if (/medic|enfermeir|saude|farmaceut/.test(p)) return "profissao_saude";
	if (/professor|educador|ensino/.test(p)) return "profissao_ensino";
	if (/tipograf|grafica|impress|design/.test(p)) return "profissao_grafica";
	if (/pedreir|carpinteir|construc|canalizador|eletricista de obra/.test(p)) return "profissao_construcao";
	if (/agricultor|pastor|lenhador|horta|campo/.test(p)) return "profissao_agricultura";
	if (/motorista|autocarro|comboio|transport/.test(p)) return "profissao_transportes";
	if (/agua|eletricidade|luz|tecnico de rede/.test(p)) return "profissao_agua_luz";
	if (/comercial|vendedor|negocio/.test(p)) return "profissao_comercio";
	if (/estudante|aluno/.test(p)) return "profissao_estudante";
	if (/reformad|aposentad/.test(p)) return "profissao_reformado";
	if (/desempregad|a procurar|colono|habitante/.test(p)) return "profissao_sem_trabalho";
	return null;
}
function ageCategory(r) {
	if (r.age < 13) return "idade_crianca";
	if (r.age < 18) return "idade_adolescente";
	if (r.age < 30) return "idade_jovem";
	if (r.age >= 65) return "idade_idoso";
	return "idade_adulto";
}
/**
* Conversa contextual completa entre dois residentes: pondera dezenas de
* categorias pelo momento (hora, tempo, local, bioma, estação), pelas
* pessoas (temperamento, traços, idade, necessidades, estado, profissão,
* gostos e objetivos) e pela relação entre elas.
*/
function pickContextualDialogue(state, a, b, locId) {
	const rel = a.relationships[b.id];
	const location = state.locations.find((l) => l.id === locId);
	const biome = state.villageProfile?.biome ?? state.config.biome ?? "costa";
	const hour = state.clock.hour;
	const weights = /* @__PURE__ */ new Map();
	const add = (category, weight) => {
		if (weight <= 0 || !DIALOGUE_LIBRARY[category]?.length) return;
		weights.set(category, (weights.get(category) ?? 0) + weight);
	};
	add("quotidiano", 10);
	add("planos", 5 + a.personality.abertura * .04);
	add("humor", 2 + a.personality.extroversao * .07);
	add("ajuda", 3 + a.personality.amabilidade * .06);
	add("aldeia", 5 + a.personality.extroversao * .03);
	add("economia", 3 + a.personality.conscienciosidade * .04);
	add("gostos", a.likes.length ? 6 : 0);
	add("objetivos", a.lifeGoal ? 4 : 0);
	add("valores", a.values.length ? 3 : 0);
	add("medos", a.fears.length ? 1.5 + a.personality.neuroticismo * .04 : 0);
	add("familia", 3);
	add(`tempo_${state.weather.condition}`, 9);
	add(hour < 12 ? "hora_manha" : hour < 18 ? "hora_tarde" : hour < 21 ? "hora_entardecer" : "hora_noite", 7);
	if (location) add(`local_${location.type}`, 12);
	add(`bioma_${biome}`, 5);
	add(`estacao_${state.clock.season}`, 5);
	if (state.services.some((s) => !s.permanentlyClosed)) add("servicos", 5);
	if (state.government || state.pendingDecision) add("governo", state.pendingDecision ? 8 : 3.5);
	if (state.recentNews.length > 0) add("noticias", 6);
	if (state.activeEvents.length > 0) add("evento", 9);
	if (state.clock.activeHoliday && !state.clock.holidayPostponed) add("festa", 8);
	const profCat = professionCategory(a);
	if (profCat) add(profCat, 10);
	if (a.workplaceServiceId) add("trabalho", 8);
	else if (profCat && profCat !== "profissao_sem_trabalho") add("trabalho", 4);
	add(`temperamento_${a.temperament}`, 7);
	add(ageCategory(a), 5);
	if (Math.abs(a.age - b.age) >= 25) add("idade_intergeracional", 7);
	if (a.mood > 35 || b.mood > 45) add("estado_bem", 5);
	if (a.mood < -15) add("estado_triste", 7);
	if (a.needs.energia < 40 || a.needs.sono < 40) add("estado_cansado", 6);
	if (a.isSick || b.isSick) add("estado_doente", 8);
	if (a.griefTicksLeft > 0 || b.griefTicksLeft > 0) add("estado_luto", 7);
	if (a.pregnancy || b.pregnancy) add("estado_gravidez", 6);
	for (const [need, category] of [
		["fome", "necessidade_fome"],
		["sono", "necessidade_sono"],
		["energia", "necessidade_energia"],
		["saude", "necessidade_saude"],
		["dinheiro", "necessidade_dinheiro"],
		["socializacao", "necessidade_socializacao"],
		["diversao", "necessidade_diversao"],
		["proposito", "necessidade_proposito"]
	]) {
		const lowest = Math.min(a.needs[need], b.needs[need] + 12);
		if (lowest < 55) add(category, 2 + (55 - lowest) * .14);
	}
	const family = Boolean(rel?.familyRole) || a.partnerId === b.id || a.homeId === b.homeId || a.parentIds.includes(b.id) || a.childIds.includes(b.id);
	if (a.partnerId === b.id || rel?.familyRole === "conjuge") add("relacao_casal", 10);
	else if (family) add("relacao_familia", 9);
	if (rel && rel.friendship >= 35) add("relacao_amizade", 8);
	else if (!rel || rel.friendship < 12 && rel.romance < 10 && rel.rivalry < 10) add("relacao_nova", 7);
	if (rel && rel.rivalry >= 12) add("relacao_rivalidade", 6);
	if (family || a.childIds.length > 0 || b.childIds.length > 0) add("familia", 5);
	return pickDialogueFromCategory(state, weightedLocal(state, [...weights.entries()].map(([category, weight]) => {
		const scenes = DIALOGUE_LIBRARY[category];
		return {
			item: category,
			weight: weight * Math.max(...scenes.map((s) => topicWeight(state, s.topic)))
		};
	}), `${a.id}|${b.id}|categoria`), a, b, locId);
}
/** Conversa residente ↔ visitante, por tipo de visita e anfitrião ou não. */
function pickVisitorDialogue(state, a, v, locId) {
	const host = v.hostResidentId === a.id;
	return pickDialogueFromCategory(state, weightedLocal(state, [
		{
			item: "visitante_generico",
			weight: 6
		},
		{
			item: `visitante_${v.kind}`,
			weight: 11
		},
		...host ? [{
			item: "visitante_anfitriao",
			weight: 9
		}] : []
	].filter((e) => DIALOGUE_LIBRARY[e.item]?.length), `${a.id}|${v.id}|visitante`), a, {
		id: v.id,
		firstName: v.firstName,
		temperament: v.temperament
	}, locId, {
		visitante: v.firstName,
		b: v.firstName,
		origem: v.origin,
		motivo: v.reason
	});
}
// src/agents/dialogue.ts
var DISTORTION_SUFFIXES = [
	"— mas ouvi dizer que ainda é maior do que contam!",
	"— e parece que metade da vizinhança já comenta isto.",
	"— segundo consta, tudo começou por causa de uma aposta antiga.",
	"— dizem até que vai mudar a rotina da aldeia esta semana.",
	"— e há quem jure que viu tudo com os próprios olhos.",
	"— pelo menos é o que se sussurra de porta em porta.",
	"— mas cada pessoa acrescenta um bocadinho, já se sabe.",
	"— dizem que nem a Junta sabe ao certo o que se passou.",
	"— e parece que isto ainda vai dar que falar.",
	"— segundo uma fonte muito bem informada, claro.",
	"— há quem diga que foi tudo planeado ao pormenor.",
	"— e o melhor é que ninguém confirma nem desmente.",
	"— contam que até houve quem ficasse de boca aberta.",
	"— dizem que a história já chegou às aldeias vizinhas.",
	"— mas isto sou eu a ouvir, não a inventar.",
	"— e há versões para todos os gostos, imagina."
];
function createRumor(state, text, knowerId, subjectResidentId, importance = 4) {
	state.counters.rumor += 1;
	const rumor = {
		id: `rum_${state.counters.rumor}`,
		originTick: state.clock.totalTicks,
		subjectResidentId,
		originalText: text,
		currentText: text,
		distortionLevel: 0,
		knownByIds: [knowerId],
		importance
	};
	state.rumors.unshift(rumor);
	if (state.rumors.length > 24) state.rumors.pop();
	const knower = state.residents.find((r) => r.id === knowerId);
	if (knower && !knower.knownRumorIds.includes(rumor.id)) knower.knownRumorIds.push(rumor.id);
	return rumor;
}
/** Verifica promessas pendentes: cumpridas se se reencontrarem no local, falhadas após 48h */
function checkPendingPromises(state) {
	const tick = state.clock.totalTicks;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		for (const rel of Object.values(r.relationships)) {
			if (!rel.pendingPromise || !rel.promiseTick) continue;
			const other = state.residents.find((x) => x.id === rel.targetId && x.alive && !x.emigrated);
			if (!other || r.id > other.id) continue;
			if (rel.promiseLocationId && r.locationId === rel.promiseLocationId && other.locationId === rel.promiseLocationId) {
				const promiseText = rel.pendingPromise;
				adjustRelationship(r, other, tick, {
					friendship: 10,
					romance: rel.romance > 10 ? 8 : 0,
					promise: null
				});
				shiftMood(r, 8);
				shiftMood(other, 8);
				addMemory(state, r, {
					type: "social",
					summary: `Cumprimos a promessa com ${other.firstName}: ${promiseText}.`,
					importance: 6,
					valence: 7,
					relatedResidentId: other.id,
					locationId: r.locationId
				});
				addDiaryEntry(state, {
					category: "relacao",
					title: `Promessa cumprida: ${r.firstName} e ${other.firstName}`,
					text: `${r.firstName} e ${other.firstName} encontraram-se como combinado (${promiseText}).`,
					residentIds: [r.id, other.id],
					locationId: r.locationId
				});
			} else if (tick - rel.promiseTick > 48) {
				const promiseText = rel.pendingPromise;
				adjustRelationship(r, other, tick, {
					friendship: -6,
					rivalry: 6,
					promise: null
				});
				shiftMood(r, -5);
				shiftMood(other, -5);
				addDiaryEntry(state, {
					category: "relacao",
					title: `Promessa falhada entre ${r.firstName} e ${other.firstName}`,
					text: `O encontro combinado (${promiseText}) acabou por não acontecer.`,
					residentIds: [r.id, other.id]
				});
			}
		}
	}
}
/** Última conversa de um residente (pares e visitantes, via relações/memórias sociais) */
function lastTalkTick(r) {
	return Math.max(0, ...Object.values(r.relationships).map((x) => x.lastInteractionTick), ...r.memories.filter((m) => m.type === "social").map((m) => m.tick));
}
/**
* Peso de um par residente-residente. Favorece quem está há muito sem falar
* (com este par e em geral), quem precisa de socializar e relações vivas,
* mas penaliza fortemente quem já conversou há pouco — para os diálogos
* rodarem por toda a aldeia em vez de ficarem presos aos mesmos dois.
*/
function residentPairWeight(state, a, b, locId) {
	const tick = state.clock.totalTicks;
	const rel = a.relationships[b.id];
	const sincePair = rel ? tick - rel.lastInteractionTick : 999;
	if (sincePair < 14) return 0;
	const recentPartners = (r) => Object.values(r.relationships).filter((x) => tick - x.lastInteractionTick < 24).length;
	if (tick - lastTalkTick(a) < 4 && lastTalkTick(a) > 0) return 0;
	if (tick - lastTalkTick(b) < 4 && lastTalkTick(b) > 0) return 0;
	let w = 10;
	w += Math.min(30, sincePair * .6);
	w += Math.max(0, 60 - a.needs.socializacao) * .25 + Math.max(0, 60 - b.needs.socializacao) * .25;
	w += Math.min(20, (tick - lastTalkTick(a)) * .4) + Math.min(20, (tick - lastTalkTick(b)) * .4);
	w += (a.personality.extroversao + b.personality.extroversao) * .08;
	if (rel) {
		w += Math.max(0, rel.friendship) * .12 + Math.max(0, rel.romance) * .2;
		w += Math.max(0, rel.rivalry) * .08;
		if (rel.familyRole || a.homeId === b.homeId) w += 4;
		if (rel.pendingPromise) w += 10;
	}
	w *= 1 / (1 + recentPartners(a) * .55);
	w *= 1 / (1 + recentPartners(b) * .55);
	if (locId === "cafe" || locId === "praca") w *= 1.6;
	else if (locId === "praia") w *= 1.3;
	return w;
}
/** Diálogo entre residente e visitante, do repertório por tipo de visita. */
function generateVisitorDialogue(state, a, v, locId) {
	const host = v.hostResidentId === a.id;
	const picked = pickVisitorDialogue(state, a, v, locId);
	const lines = [{
		speakerId: a.id,
		text: picked.lines[0]
	}, {
		speakerId: v.id,
		text: picked.lines[1]
	}];
	a.needs.socializacao = Math.min(100, a.needs.socializacao + 10);
	addMemory(state, a, {
		type: "social",
		summary: `Conversei com ${v.firstName}, visitante de ${v.origin}.`,
		importance: 3,
		valence: 4,
		locationId: locId
	});
	state.counters.dialogue += 1;
	return {
		id: `dlg_${state.counters.dialogue}`,
		tick: state.clock.totalTicks,
		ttlTicks: 3,
		locationId: locId,
		x: (a.x + v.x) / 2,
		y: (a.y + v.y) / 2,
		speakerId: a.id,
		speakerName: a.firstName,
		listenerId: v.id,
		listenerName: v.firstName,
		lines,
		topic: picked.topic,
		consequence: host ? "Anfitrião e visitante conversaram" : "Conheceram-se na aldeia"
	};
}
/** Seleciona pares acordados no mesmo local e gera conversas com consequências reais */
function stepDialogues(state) {
	checkPendingPromises(state);
	const awake = new Set(state.residents.filter((r) => r.alive && !r.emigrated && r.statusIcon !== "sleeping").map((r) => r.id));
	for (const v of state.visitors) if (v.status === "presente") awake.add(v.id);
	state.activeDialogues = state.activeDialogues.map((d) => ({
		...d,
		ttlTicks: d.ttlTicks - 1
	})).filter((d) => d.ttlTicks > 0 && awake.has(d.speakerId) && awake.has(d.listenerId));
	if (state.clock.hour >= 22 || state.clock.hour < 6) {
		state.activeDialogues = [];
		return;
	}
	const byLocation = /* @__PURE__ */ new Map();
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.statusIcon === "sleeping" || r.lifeStage === "bebe") continue;
		if (!byLocation.has(r.locationId)) byLocation.set(r.locationId, []);
		byLocation.get(r.locationId).push(r);
	}
	const candidates = [];
	for (const [locId, group] of byLocation.entries()) {
		for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
			const weight = residentPairWeight(state, group[i], group[j], locId);
			if (weight > 0) candidates.push({
				a: group[i],
				b: group[j],
				visitor: null,
				locId,
				weight
			});
		}
		for (const v of state.visitors) {
			if (v.status !== "presente" || v.locationId !== locId) continue;
			for (const r of group) {
				const tick = state.clock.totalTicks;
				const lastTalk = lastTalkTick(r);
				if (lastTalk > 0 && tick - lastTalk < 4) continue;
				if (state.activeDialogues.some((d) => d.speakerId === v.id || d.listenerId === v.id)) continue;
				const lastWithVisitor = Math.max(0, ...r.memories.filter((m) => m.type === "social" && m.summary.startsWith(`Conversei com ${v.firstName},`)).map((m) => m.tick));
				if (lastWithVisitor > 0 && tick - lastWithVisitor < 14) continue;
				candidates.push({
					a: r,
					b: null,
					visitor: v,
					locId,
					weight: 16 + (v.hostResidentId === r.id ? 14 : 0) + Math.max(0, 60 - r.needs.socializacao) * .2
				});
			}
		}
	}
	if (candidates.length === 0) return;
	const maxPerTick = 2;
	const usedPeople = /* @__PURE__ */ new Set();
	const usedLocations = /* @__PURE__ */ new Set();
	for (const d of state.activeDialogues) {
		usedPeople.add(d.speakerId);
		usedPeople.add(d.listenerId);
	}
	for (let n = 0; n < maxPerTick; n++) {
		const pool = candidates.filter((c) => !usedPeople.has(c.a.id) && !usedPeople.has(c.b?.id ?? c.visitor.id) && !usedLocations.has(c.locId));
		if (pool.length === 0) break;
		if (!chance(state, n === 0 ? .85 : .55)) break;
		const chosen = weightedPick(state, pool.map((c) => ({
			item: c,
			weight: c.weight
		})));
		const flip = chosen.b !== null && chance(state, .5);
		const dialogue = chosen.visitor ? generateVisitorDialogue(state, chosen.a, chosen.visitor, chosen.locId) : generateContextualDialogue(state, flip ? chosen.b : chosen.a, flip ? chosen.a : chosen.b, chosen.locId);
		state.activeDialogues.unshift(dialogue);
		if (state.activeDialogues.length > 6) state.activeDialogues.pop();
		usedPeople.add(chosen.a.id);
		usedPeople.add(chosen.b?.id ?? chosen.visitor.id);
		usedLocations.add(chosen.locId);
	}
}
/** Gera um diálogo adaptado ao momento, às pessoas e à relação entre elas. */
function generateContextualDialogue(state, a, b, locId) {
	const { clock, services } = state;
	const rel = ensureRelationship(a, b);
	const closedSrv = services.find((s) => !s.isOpen && s.closedReason && s.closedReason !== "Fora de horário");
	const sharedMem = recallMemories(a, {
		relatedResidentId: b.id,
		limit: 1
	})[0];
	const oldMem = a.memories.find((m) => m.year < clock.year && m.importance >= 6);
	const rumorToShare = state.rumors.find((rum) => a.knownRumorIds.includes(rum.id) && !b.knownRumorIds.includes(rum.id));
	let topic = "Conversa";
	let category = "quotidiano";
	let consequence;
	let lines = [];
	const applyPicked = (picked) => {
		topic = picked.topic;
		category = picked.category;
		lines = [{
			speakerId: a.id,
			text: picked.lines[0]
		}, {
			speakerId: b.id,
			text: picked.lines[1]
		}];
	};
	if (canStartRomance(a, b) && rel.romance >= 78 && !a.isMarried && !b.isMarried) {
		applyPicked(pickDialogueFromCategory(state, "especial_casamento", a, b, locId));
		topic = "Pedido de casamento";
		celebrateMarriage(state, a, b);
		consequence = `${a.firstName} e ${b.firstName} casaram-se!`;
	} else if (rel.rivalry >= 28 && a.personality.amabilidade + b.personality.amabilidade >= 132 && chance(state, .45)) {
		applyPicked(pickDialogueFromCategory(state, "especial_reconciliacao", a, b, locId));
		topic = "Reconciliação";
		adjustRelationship(a, b, clock.totalTicks, {
			rivalry: -26,
			friendship: 16
		});
		shiftMood(a, 10);
		shiftMood(b, 10);
		addMemory(state, a, {
			type: "social",
			summary: `Fiz as pazes com ${b.firstName}.`,
			importance: 7,
			valence: 7,
			relatedResidentId: b.id,
			locationId: locId
		});
		addDiaryEntry(state, {
			category: "relacao",
			title: `Reconciliação entre ${a.firstName} e ${b.firstName}`,
			text: `${a.firstName} e ${b.firstName} pediram desculpa e fizeram as pazes.`,
			residentIds: [a.id, b.id],
			locationId: locId
		});
		consequence = "Fizeram as pazes (-rivalidade, +amizade)";
	} else if ((rel.rivalry >= 20 || a.mood < -20 && b.mood < -10) && chance(state, .36)) {
		applyPicked(pickDialogueFromCategory(state, "especial_zanga", a, b, locId));
		topic = "Zanga";
		adjustRelationship(a, b, clock.totalTicks, {
			rivalry: 16,
			friendship: -12,
			romance: -8
		});
		shiftMood(a, -9);
		shiftMood(b, -9);
		driftPersonality(a, { neuroticismo: .8 }, state.config.traitDriftRate);
		addMemory(state, a, {
			type: "conflito",
			summary: `Discuti seriamente com ${b.firstName}.`,
			importance: 6,
			valence: -6,
			relatedResidentId: b.id,
			locationId: locId
		});
		createRumor(state, `Diz-se que ${a.firstName} e ${b.firstName} tiveram uma discussão acesa.`, a.id, a.id, 5);
		addDiaryEntry(state, {
			category: "conversa",
			title: `Zanga entre ${a.firstName} e ${b.firstName}`,
			text: `Uma conversa aqueceu demais e deixou ${a.firstName} e ${b.firstName} ressentidos.`,
			residentIds: [a.id, b.id],
			locationId: locId
		});
		consequence = "Rivalidade aumentou e nasceu um rumor";
	} else if (rumorToShare && chance(state, .55)) {
		let sharedText = rumorToShare.currentText;
		let distorted = false;
		if (chance(state, state.config.rumorDistortionChance)) {
			rumorToShare.distortionLevel += 1;
			if (rumorToShare.distortionLevel <= 2) {
				sharedText = `${rumorToShare.originalText.replace(/\.$/, "")} ${pickOne(state, DISTORTION_SUFFIXES)}`;
				rumorToShare.currentText = sharedText;
				distorted = true;
			}
		}
		rumorToShare.knownByIds.push(b.id);
		b.knownRumorIds.push(rumorToShare.id);
		const picked = pickDialogueFromCategory(state, "especial_rumor_resposta", a, b, locId);
		applyPicked(picked);
		topic = "Rumor da aldeia";
		lines[0] = {
			speakerId: a.id,
			text: `${picked.lines[0].replace(/\s+$/, "")} ${sharedText}`.replace(/\s{2,}/g, " ")
		};
		adjustRelationship(a, b, clock.totalTicks, { friendship: 4 });
		consequence = distorted ? "Rumor espalhado e distorcido" : "Rumor espalhado";
	} else if (canStartRomance(a, b) && rel.friendship >= 28 && chance(state, .3)) {
		applyPicked(pickDialogueFromCategory(state, "especial_romance", a, b, locId));
		topic = "Romance";
		const meetingPlace = state.locations.some((l) => l.id === "praca") ? "praca" : locId;
		adjustRelationship(a, b, clock.totalTicks, {
			romance: 6,
			friendship: 6,
			promise: "Encontro combinado na aldeia",
			promiseLocationId: meetingPlace
		});
		shiftMood(a, 12);
		shiftMood(b, 12);
		const jealousy = handleJealousyIfApplicable(state, a, b, locId);
		if (rel.romance >= 30 && rel.romance < 45) addDiaryEntry(state, {
			category: "relacao",
			title: `Nasce um carinho entre ${a.firstName} e ${b.firstName}`,
			text: `Todos já reparam nos sorrisos trocados entre ${a.firstName} e ${b.firstName}.`,
			residentIds: [a.id, b.id],
			locationId: locId
		});
		consequence = jealousy ? "Romance +6 (despertou ciúmes!)" : "Romance +6 e promessa de encontro";
	} else if (oldMem && chance(state, .35)) {
		const yearsAgo = clock.year - oldMem.year;
		applyPicked(pickDialogueFromCategory(state, "especial_memoria_antiga", a, b, locId, {
			memoria: oldMem.summary.replace(/\.$/, ""),
			anos: `${yearsAgo}`
		}));
		topic = "Memória antiga";
		adjustRelationship(a, b, clock.totalTicks, { friendship: 5 });
		shiftMood(a, oldMem.valence >= 0 ? 4 : -2);
		consequence = `Recordaram acontecimentos de ${oldMem.year}`;
	} else if (closedSrv && chance(state, .45)) {
		applyPicked(pickDialogueFromCategory(state, "especial_servico_fechado", a, b, locId, {
			servico: closedSrv.name,
			noticia: closedSrv.closedReason ?? "está fechado"
		}));
		topic = "Serviço fechado";
		adjustRelationship(a, b, clock.totalTicks, { friendship: 3 });
		consequence = "Comentaram o fecho do serviço";
	} else if (sharedMem && chance(state, .38)) {
		applyPicked(pickDialogueFromCategory(state, "especial_memoria", a, b, locId, { memoria: sharedMem.summary.replace(/\.$/, "") }));
		topic = "Memória partilhada";
		adjustRelationship(a, b, clock.totalTicks, { friendship: sharedMem.valence >= 0 ? 5 : 2 });
	} else if (clock.activeHoliday && (state.counters.dialogue + clock.totalTicks) % 3 !== 0) {
		if (clock.holidayPostponed) applyPicked(pickDialogueFromCategory(state, "evento", a, b, locId, { evento: `${clock.activeHoliday} adiado pelo temporal` }));
		else applyPicked(pickDialogueFromCategory(state, "festa", a, b, locId, { festa: clock.activeHoliday.replace(/\s*\([^)]*\)\s*$/, "") }));
		topic = clock.activeHoliday;
		adjustRelationship(a, b, clock.totalTicks, { friendship: 5 });
		shiftMood(a, clock.holidayPostponed ? -2 : 7);
		shiftMood(b, clock.holidayPostponed ? -2 : 7);
	} else {
		applyPicked(pickContextualDialogue(state, a, b, locId));
		adjustRelationship(a, b, clock.totalTicks, { friendship: 3 });
	}
	a.needs.socializacao = Math.min(100, a.needs.socializacao + 12);
	b.needs.socializacao = Math.min(100, b.needs.socializacao + 12);
	ensureRelationship(a, b).lastInteractionTick = clock.totalTicks;
	ensureRelationship(b, a).lastInteractionTick = clock.totalTicks;
	const diaryWorthy = !category.startsWith("tempo_") && !category.startsWith("hora_");
	if (!consequence && diaryWorthy && chance(state, .1)) addDiaryEntry(state, {
		category: "conversa",
		title: `${a.firstName} e ${b.firstName} conversaram (${topic})`,
		text: `${a.firstName}: "${lines[0].text}" ${b.firstName}: "${lines[1].text}"`,
		residentIds: [a.id, b.id],
		locationId: locId
	});
	state.counters.dialogue += 1;
	return {
		id: `dlg_${state.counters.dialogue}`,
		tick: clock.totalTicks,
		ttlTicks: 3,
		locationId: locId,
		x: (a.x + b.x) / 2,
		y: (a.y + b.y) / 2,
		speakerId: a.id,
		speakerName: a.firstName,
		listenerId: b.id,
		listenerName: b.firstName,
		lines,
		topic,
		consequence
	};
}
// src/engine/billboards.ts
/** Posições em tiles (mapa 64×42), fora de edifícios e caminhos principais. */
var BILLBOARD_PANELS = [
	{
		id: "praia",
		label: "Passeio marítimo",
		x: 12.6,
		y: 15.2
	},
	{
		id: "estacao",
		label: "Estação",
		x: 59.8,
		y: 20.6
	},
	{
		id: "estrada",
		label: "Estrada Principal",
		x: 52.4,
		y: 36.2
	}
];
/**
* Painéis cujo sítio existe nesta aldeia. Numa fundação o passeio
* marítimo só surge com o crescimento (fase 2 do mapa: 10 habitantes
* ou 3 serviços); estação e paragem só quando esses locais nascerem.
*/
function availableBillboardPanels(state) {
	const biome = state.villageProfile?.biome ?? state.config.biome ?? "costa";
	const founding = Boolean(state.villageProfile?.founding);
	const pop = state.residents.filter((r) => r.alive && !r.emigrated).length;
	const services = state.services.filter((s) => !s.permanentlyClosed).length;
	const promenade = biome === "costa" && (!founding || pop >= 10 || services >= 3);
	return BILLBOARD_PANELS.filter((p) => p.id === "praia" ? promenade : p.id === "estacao" ? state.locations.some((l) => l.id === "estacao_comboio") : state.locations.some((l) => l.id === "paragem_autocarro"));
}
var DURATION_TICKS = 72;
var CAMPAIGN_COST = 45;
var SLOGANS = {
	cafe: {
		slogan: "O café que sabe a mar",
		color: "#2563a6",
		price: (s) => `Café ${fmt(s.stock.cafe?.unitPrice ?? 2)}€`
	},
	padaria: {
		slogan: "Pão quente desde as seis",
		color: "#b45309",
		price: (s) => `Broa ${fmt(s.stock.pao?.unitPrice ?? 2.5)}€`
	},
	mercado: {
		slogan: "Da maré para a sua mesa",
		color: "#15803d",
		price: (s) => `Peixe ${fmt(s.stock.peixe?.unitPrice ?? 8.5)}€/kg`
	},
	pesca: {
		slogan: "Peixe do dia, sem intermediários",
		color: "#0e7490",
		price: (s) => `${fmt(s.stock.peixe?.unitPrice ?? 5.5)}€/kg`
	},
	autocarro: {
		slogan: "A cidade a um salto daqui",
		color: "#7c3aed",
		price: (s) => `Bilhete ${fmt(s.serviceFee)}€`
	},
	oficina_grafica: {
		slogan: "Imprimimos a aldeia inteira",
		color: "#be185d",
		price: () => "Cartazes e painéis"
	},
	centro_saude: {
		slogan: "Cuide de si, nós tratamos do resto",
		color: "#dc2626",
		price: () => "Consultas abertas"
	}
};
function fmt(n) {
	return eur(n).replace(/€$/, "");
}
function eligible(state) {
	return state.services.filter((s) => !s.permanentlyClosed && SLOGANS[s.type] && s.type !== "centro_saude");
}
/** Campanha especial do momento (festa, turistas, eleições), se existir. */
function specialCampaign(state) {
	if (state.campaign) return {
		serviceId: "srv_grafica",
		slogan: "Eleições na aldeia — vote!",
		special: "eleicoes"
	};
	if (state.activeEvents.some((e) => e.type === "turistas_verao")) return {
		serviceId: "srv_cafe",
		slogan: `Bem-vindos a ${state.villageName}!`,
		special: "turistas"
	};
	if (state.clock.activeHoliday) return {
		serviceId: "srv_grafica",
		slogan: `${state.clock.activeHoliday} em ${state.villageName}!`,
		special: "festa"
	};
	return null;
}
function makeCampaign(state, service, panelId, special, sloganOverride) {
	const def = SLOGANS[service.type];
	const tick = state.clock.totalTicks;
	return {
		id: `bb_${tick}_${service.id}_${panelId}`,
		serviceId: service.id,
		serviceName: service.name,
		slogan: sloganOverride ?? def.slogan,
		priceLabel: def.price(service),
		color: def.color,
		panelId,
		startTick: tick,
		endTick: tick + DURATION_TICKS,
		cost: CAMPAIGN_COST,
		special
	};
}
/**
* Ocupa os painéis cujo sítio existe, só com a Oficina Gráfica aberta
* (serviço e edifício). Campanhas fantasma de saves antigos — painel
* sem sítio, serviço fechado/inexistente ou o mesmo serviço repetido —
* são retiradas. Campanhas novas são pagas à gráfica (consome papel);
* a rotação entre painéis faz-se a cada dia.
* Devolve o número de campanhas criadas.
*/
function ensureBillboards(state, charge = true) {
	state.billboards ??= [];
	const tick = state.clock.totalTicks;
	const grafica = state.services.find((s) => s.id === "srv_grafica" && !s.permanentlyClosed);
	const graficaExists = Boolean(grafica && state.locations.some((l) => l.id === grafica.locationId));
	const panels = graficaExists ? availableBillboardPanels(state) : [];
	const panelIds = new Set(panels.map((p) => p.id));
	const seenServices = /* @__PURE__ */ new Set();
	state.billboards = state.billboards.filter((b) => {
		if (b.endTick <= tick || !panelIds.has(b.panelId) || seenServices.has(b.serviceId)) return false;
		if (!state.services.some((s) => s.id === b.serviceId && !s.permanentlyClosed)) return false;
		seenServices.add(b.serviceId);
		return true;
	});
	if (!graficaExists || panels.length === 0) return 0;
	const pool = eligible(state);
	if (pool.length === 0) return 0;
	let created = 0;
	const installed = [];
	const special = specialCampaign(state);
	for (const panel of panels) {
		if (state.billboards.some((b) => b.panelId === panel.id)) continue;
		const advertised = new Set(state.billboards.map((b) => b.serviceId));
		let service;
		let spec, slogan;
		if (panel.id === "estacao" && special && !advertised.has(special.serviceId) && !state.billboards.some((b) => b.special === special.special)) {
			service = state.services.find((s) => s.id === special.serviceId && !s.permanentlyClosed);
			spec = special.special;
			slogan = special.slogan;
		}
		if (!service) {
			const day = Math.floor(tick / 24);
			service = pool.filter((s) => !advertised.has(s.id)).sort((a, b) => hash(`${day}|${a.id}`) % 97 - hash(`${day}|${b.id}`) % 97).find((s) => s.id === grafica.id || s.cash - 120 >= CAMPAIGN_COST);
		}
		if (!service) continue;
		const campaign = makeCampaign(state, service, panel.id, spec, slogan);
		if (charge && grafica && service.id !== grafica.id && campaign.cost > 0) {
			const gov = ensureGovernment(state);
			if ((spec ? gov.budget : service.cash - 120) < campaign.cost) continue;
			const paid = campaign.cost;
			if (spec) {
				gov.budget = Math.round((gov.budget - paid) * 100) / 100;
				recordLedger(state, "Painel publicitário da aldeia", -paid);
			} else {
				service.cash -= paid;
				service.dailyExpenses += paid;
			}
			grafica.cash += paid;
			grafica.dailyRevenue += paid;
			state.todayCashCirculation = Math.round((state.todayCashCirculation + paid) * 100) / 100;
			if (grafica.stock.papel) grafica.stock.papel.quantity = clamp(grafica.stock.papel.quantity - 3, 0, grafica.stock.papel.maxQuantity);
		}
		state.billboards.push(campaign);
		created++;
		installed.push({
			name: service.name,
			panel: panel.label.toLowerCase()
		});
		const owner = state.residents.find((r) => r.id === service.ownerId && r.alive);
		if (owner) owner.mood = clamp(owner.mood + 4, -100, 100);
	}
	if (created > 0 && charge) {
		const list = installed.map((i) => `${i.name} (${i.panel})`).join(", ");
		addDiaryEntry(state, {
			category: "economia",
			title: "Novos painéis publicitários na aldeia",
			text: `A Oficina Gráfica instalou ${created === 1 ? "um anúncio" : "anúncios"}: ${list}.`,
			locationId: grafica.locationId
		});
	}
	return created;
}
function hash(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
/** Multiplicador de procura para um serviço anunciado (1 = sem anúncio). */
function adBoostFactor(state, serviceId) {
	const tick = state.clock.totalTicks;
	return (state.billboards ?? []).some((b) => b.serviceId === serviceId && b.endTick > tick) ? 1.35 : 1;
}
/** Passo horário: renova campanhas expiradas e traz clientes de passagem. */
function stepBillboards(state, newDay) {
	ensureBillboards(state);
	if (newDay) {
		const boards = state.billboards ?? [];
		if (boards.length > 1) {
			const panels = boards.map((b) => b.panelId);
			boards.forEach((b, i) => {
				b.panelId = panels[(i + 1) % panels.length];
			});
		}
	}
	const tick = state.clock.totalTicks;
	for (const b of state.billboards ?? []) {
		if (b.endTick <= tick || b.special) continue;
		const s = state.services.find((x) => x.id === b.serviceId);
		if (!s || !s.isOpen || s.type === "oficina_grafica") continue;
		const extra = 1.5 + hash(`${tick}|${s.id}`) % 30 / 10;
		s.cash += extra;
		s.dailyRevenue += extra;
		s.totalCustomers += 1;
		state.todayCashCirculation = Math.round((state.todayCashCirculation + extra) * 100) / 100;
	}
}
// src/engine/festival.ts
function pracaFestivalEvent(world) {
	return world.activeEvents?.find((e) => e.type === "festa" && !/adiad/i.test(e.title)) ?? null;
}
function isPracaFestivalActive(world) {
	if (world.clock.activeHoliday && !world.clock.holidayPostponed) return true;
	return pracaFestivalEvent(world) !== null;
}
/** Nome da festa a mostrar («Festa Popular na Praça», feriado…). */
function pracaFestivalTitle(world) {
	if (world.clock.activeHoliday && !world.clock.holidayPostponed) return world.clock.activeHoliday;
	return pracaFestivalEvent(world)?.title ?? null;
}
// src/agents/utility.ts
/** Atualiza o decaimento/recuperação horária das 8 necessidades do residente */
function updateNeeds(resident, state) {
	const n = resident.needs;
	const ageFactor = resident.lifeStage === "idoso" ? 1.25 : resident.lifeStage === "crianca" ? 1.15 : 1;
	const isSleeping = resident.statusIcon === "sleeping";
	if (isSleeping) {
		n.sono = clamp(n.sono + 13.5, 0, 100);
		n.energia = clamp(n.energia + 11.5, 0, 100);
		n.fome = clamp(n.fome - 2, 0, 100);
	} else {
		n.sono = clamp(n.sono - 4.4 * ageFactor, 0, 100);
		n.energia = clamp(n.energia - 3.6 * ageFactor, 0, 100);
		n.fome = clamp(n.fome - 5.2, 0, 100);
	}
	n.dinheiro = clamp(Math.round(resident.money / 24), 0, 100);
	if (resident.locationId === "cafe" || resident.locationId === "praca" || resident.locationId === "praia") {
		n.socializacao = clamp(n.socializacao + 5.5, 0, 100);
		n.diversao = clamp(n.diversao + 6.5, 0, 100);
	} else {
		n.socializacao = clamp(n.socializacao - (resident.personality.extroversao > 60 ? 3.5 : 1.8), 0, 100);
		n.diversao = clamp(n.diversao - 2.8, 0, 100);
	}
	if (resident.statusIcon === "working" || resident.statusIcon === "fishing" || resident.statusIcon === "studying") {
		n.proposito = clamp(n.proposito + 6, 0, 100);
		n.energia = clamp(n.energia - 1.6, 0, 100);
	} else if (resident.statusIcon === "praying") n.proposito = clamp(n.proposito + 7, 0, 100);
	else n.proposito = clamp(n.proposito - 1.4, 0, 100);
	if (resident.statusIcon === "eating") {
		n.fome = clamp(n.fome + 28, 0, 100);
		n.energia = clamp(n.energia + 6, 0, 100);
	}
	if (resident.isSick) n.saude = clamp(n.saude - (1.8 + resident.sicknessSeverity * .4), 5, 100);
	else {
		const recovery = resident.locationId === "centro_saude" ? 12 : isSleeping ? 3.5 : 1.5;
		const founding = Boolean(state.villageProfile?.founding);
		const hasSvc = (id) => state.services.some((s) => s.id === id && !s.permanentlyClosed);
		const infraCap = founding ? (hasSvc("srv_agua") ? 0 : 18) + (hasSvc("srv_saude") ? 0 : 8) : 0;
		const maxHealth = (resident.age >= 75 ? 80 : 100) - infraCap;
		n.saude = clamp(n.saude + recovery, 10, maxHealth);
		if (founding && !hasSvc("srv_luz")) n.energia = Math.min(n.energia, 85);
	}
	if (resident.griefTicksLeft > 0) {
		resident.griefTicksLeft -= 1;
		n.diversao = clamp(n.diversao - 1.5, 0, 100);
	}
	updateMoodFromState(resident, state.weather.moodDelta);
}
/** Verifica se um serviço está aberto neste instante */
function isServiceAvailable(services, serviceId) {
	if (!serviceId) return false;
	const srv = services.find((s) => s.id === serviceId);
	return Boolean(srv && srv.isOpen && !srv.permanentlyClosed);
}
/** Verifica se um residente deve estar a trabalhar nesta hora */
function isWorkHourFor(resident, state) {
	if (!resident.workplaceServiceId) return false;
	if (resident.lifeStage === "bebe") return false;
	const srv = state.services.find((s) => s.id === resident.workplaceServiceId);
	if (!srv || srv.permanentlyClosed) return false;
	if (!srv.openDays.includes(state.clock.weekday)) return false;
	if (isStudent(resident)) return state.clock.hour >= srv.openHour && state.clock.hour < srv.closeHour;
	return state.clock.hour >= srv.openHour && state.clock.hour < srv.closeHour;
}
/** Escolhe a próxima ação e destino do residente através de utilidade ponderada */
function decideNextAction(resident, state) {
	if (!resident.alive || resident.emigrated) return;
	const { clock, weather, services, locations } = state;
	const hour = clock.hour;
	const n = resident.needs;
	const p = resident.personality;
	const isNight = hour >= 22 || hour < 6;
	const isMorning = hour >= 6 && hour < 10;
	const isLunch = hour >= 12 && hour < 14;
	const isDinner = hour >= 19 && hour < 21;
	const isSundayMorning = clock.weekday === 0 && hour >= 9 && hour < 12;
	if (resident.lifeStage === "bebe") {
		setDestination(resident, state, resident.homeId, "A descansar no berço", "sleeping");
		return;
	}
	if (resident.isSick && resident.sicknessSeverity >= 2) {
		if (isServiceAvailable(services, "srv_saude") && hour >= 9 && hour < 18) {
			setDestination(resident, state, "centro_saude", "Em consulta no Centro de Saúde", "sick");
			return;
		}
		setDestination(resident, state, resident.homeId, "De cama a recuperar da doença", "sick");
		return;
	}
	if (isNight) {
		setDestination(resident, state, resident.homeId, "A dormir em casa", "sleeping");
		return;
	}
	if (isSundayMorning && isServiceAvailable(services, "srv_igreja") && (p.amabilidade > 60 || resident.age >= 55 || resident.id === "res_12")) {
		setDestination(resident, state, "igreja", "Na missa dominical", "praying");
		return;
	}
	const candidates = [];
	const memoryBias = locationMemoryBiasMap(resident);
	const biasFor = (loc) => memoryBias.get(loc) ?? 0;
	const sleepNeed = 100 - n.sono;
	const homeWeight = (isNight ? 130 : 12) + sleepNeed * 1.4 + (100 - n.energia) * .6 + (weather.isSevereStorm ? 55 : weather.condition === "chuva" ? 20 : 0) + (resident.griefTicksLeft > 0 ? 28 : 0) + biasFor(resident.homeId);
	candidates.push({
		locationId: resident.homeId,
		action: isNight || n.sono < 45 ? "A dormir em casa" : "A descansar em casa",
		icon: isNight || n.sono < 45 ? "sleeping" : "none",
		weight: Math.max(5, homeWeight)
	});
	if (!resident.isSick && isWorkHourFor(resident, state) && resident.workplaceServiceId) {
		const srv = services.find((s) => s.id === resident.workplaceServiceId);
		const isFisherman = srv.type === "pesca";
		const studentHere = isStudent(resident) && srv.type === "escola";
		const isOwner = srv.ownerId === resident.id;
		const isSchoolStaff = srv.type === "escola" && (isOwner || srv.employeeIds.includes(resident.id) || /professor/i.test(resident.profession));
		const schoolBlocked = srv.type === "escola" && !studentHere && !isSchoolStaff;
		const blockedByStorm = isFisherman && weather.isSevereStorm;
		if (!schoolBlocked && !blockedByStorm && (isOwner || srv.isOpen || srv.type === "escola" || srv.type === "autocarro")) {
			const workWeight = 95 + p.conscienciosidade * .55 + (100 - n.dinheiro) * .45 + (clock.activeHoliday && !clock.holidayPostponed && ![
				"srv_cafe",
				"srv_pesca",
				"srv_igreja"
			].includes(srv.id) ? -60 : 0);
			const label = studentHere ? resident.education?.stage === "basico" ? "Nas aulas do ensino básico" : `Nas aulas — ${resident.education?.courseName ?? "ensino secundário"}` : isStudent(resident) ? "Em estágio do curso" : isSchoolStaff ? "A dar aulas na escola" : isFisherman ? "A pescar no mar" : srv.type === "autocarro" && !isOwner ? "Em trabalho na cidade" : `A trabalhar em ${srv.name}`;
			candidates.push({
				locationId: srv.locationId,
				action: label,
				icon: studentHere || isStudent(resident) ? "studying" : isFisherman ? "fishing" : srv.type === "autocarro" ? "traveling" : "working",
				weight: Math.max(10, workWeight)
			});
		}
	}
	if (isStudent(resident) && !services.some((sv) => sv.id === "srv_escola" && !sv.permanentlyClosed) && clock.weekday >= 1 && clock.weekday <= 5 && hour >= 9 && hour < 17) candidates.push({
		locationId: resident.homeId,
		action: "A estudar em casa (a aldeia ainda não tem escola)",
		icon: "studying",
		weight: 85
	});
	const hasFoodInVillage = services.some((s) => !s.permanentlyClosed && ((s.stock.mantimentos?.quantity ?? 0) > 0 || (s.stock.vegetais?.quantity ?? 0) > 0 || (s.stock.frutas?.quantity ?? 0) > 0 || (s.stock.leite?.quantity ?? 0) > 0 || (s.stock.ovos?.quantity ?? 0) > 0 || (s.stock.pao?.quantity ?? 0) > 0 || (s.stock.peixe?.quantity ?? 0) > 0));
	const noEateryOpen = !isServiceAvailable(services, "srv_padaria") && !isServiceAvailable(services, "srv_cafe");
	if (100 - n.fome > 35 && (noEateryOpen || n.fome < 40 || hasFoodInVillage)) {
		const hungerUrgencyHome = 100 - n.fome;
		candidates.push({
			locationId: resident.homeId,
			action: "A cozinhar e comer em casa",
			icon: "eating",
			weight: (n.fome < 35 ? 65 : 30) + hungerUrgencyHome * (n.fome < 35 ? 1.4 : .9)
		});
	}
	const hungerUrgency = 100 - n.fome;
	if (isServiceAvailable(services, "srv_cafe") && (isLunch || isDinner || hungerUrgency > 32 || weather.cafeBonus > 15)) {
		const cafeWeight = 18 + hungerUrgency * .9 + (100 - n.socializacao) * (.4 + p.extroversao / 220) + weather.cafeBonus + (isLunch || isDinner ? 35 : 0) + biasFor("cafe");
		candidates.push({
			locationId: "cafe",
			action: hungerUrgency > 45 ? "A almoçar/lanchar no café" : "A pôr a conversa em dia no café",
			icon: hungerUrgency > 45 ? "eating" : "socializing",
			weight: Math.max(4, cafeWeight * adBoostFactor(state, "srv_cafe"))
		});
	}
	if (isServiceAvailable(services, "srv_padaria") && (isMorning || hungerUrgency > 40)) candidates.push({
		locationId: "padaria",
		action: "A comprar pão quente",
		icon: "eating",
		weight: Math.max(4, (20 + hungerUrgency * .75 + (isMorning ? 35 : 0)) * adBoostFactor(state, "srv_padaria"))
	});
	if (isServiceAvailable(services, "srv_mercado") && hour >= 8 && hour < 19) candidates.push({
		locationId: "mercado",
		action: "A fazer compras no mercado",
		icon: "none",
		weight: Math.max(3, (12 + hungerUrgency * .55 + (resident.money > 40 ? 12 : -8)) * adBoostFactor(state, "srv_mercado"))
	});
	if (hour >= 8 && hour < 21 && !isNight && weather.condition !== "chuva" && weather.condition !== "temporal") {
		const beachWeight = 22 + (100 - n.diversao) * .65 - weather.beachPenalty + (clock.season === "verao" ? 28 : 0) + (resident.likes.some((l) => l.toLowerCase().includes("praia") || l.toLowerCase().includes("mar")) ? 18 : 0) + biasFor("praia");
		if (beachWeight > 4) candidates.push({
			locationId: "praia",
			action: (weather.condition === "sol" || weather.condition === "onda_calor") && weather.temperature >= 22 ? "A aproveitar o sol na praia" : "A passear junto ao mar",
			icon: "none",
			weight: beachWeight
		});
	}
	const festaNaPraca = isPracaFestivalActive(state);
	if (hour >= 9 && hour < 22 && !weather.isSevereStorm) {
		const holidayBoost = festaNaPraca ? 240 : 0;
		const plazaWeight = 18 + (100 - n.socializacao) * .45 + p.extroversao * .25 + holidayBoost - (weather.condition === "chuva" ? 28 : 0) + biasFor("praca");
		candidates.push({
			locationId: "praca",
			action: holidayBoost > 0 ? `A festejar ${pracaFestivalTitle(state) ?? "a festa popular"} na Praça da Aldeia` : weather.condition === "chuva" ? "De passagem pela praça, a fugir da chuva" : "A apanhar ar na praça",
			icon: "socializing",
			weight: Math.max(3, plazaWeight)
		});
	}
	if (locations.some((l) => l.id === "horta_comunitaria") && hour >= 8 && hour < 19 && !weather.isSevereStorm && resident.age >= 10) {
		const gardenWeight = 10 + (100 - n.fome) * .25 + (resident.likes.some((l) => /horta|campo|natureza|jardim/i.test(l)) ? 16 : 0) + (/agricultor|horta|campo|colono/i.test(resident.profession) ? 12 : 0) + biasFor("horta_comunitaria");
		candidates.push({
			locationId: "horta_comunitaria",
			action: "A cuidar da horta comunitária",
			icon: "working",
			weight: Math.max(3, gardenWeight)
		});
	}
	if (isServiceAvailable(services, "srv_igreja") && (resident.griefTicksLeft > 0 || resident.age >= 65) && hour >= 9 && hour < 19) candidates.push({
		locationId: "igreja",
		action: resident.griefTicksLeft > 0 ? "A rezar pelos que partiram" : "Em recolhimento na igreja",
		icon: resident.griefTicksLeft > 0 ? "grieving" : "praying",
		weight: resident.griefTicksLeft > 0 ? 55 : 16
	});
	if (resident.griefTicksLeft > 0 && hour >= 10 && hour < 18 && !weather.isSevereStorm) candidates.push({
		locationId: "cemiterio",
		action: "A prestar homenagem no cemitério",
		icon: "grieving",
		weight: 42
	});
	if (isServiceAvailable(services, "srv_autocarro") && hour >= 9 && hour < 19 && resident.money > 150 && resident.age >= 16) candidates.push({
		locationId: "paragem_autocarro",
		action: "A apanhar o autocarro para a cidade",
		icon: "traveling",
		weight: 6 + (p.abertura > 68 ? 10 : 0)
	});
	for (const c of candidates) c.weight = Math.max(1, c.weight * traitScoreFactor(resident, state, c.locationId));
	const chosen = weightedPick(state, candidates.filter((c) => locations.some((l) => l.id === c.locationId)).map((c) => ({
		item: c,
		weight: c.weight
	})));
	let finalIcon = chosen.icon;
	if (resident.partnerId && finalIcon === "none" && resident.mood > 35 && !isNight) {
		const partner = state.residents.find((r) => r.id === resident.partnerId && r.alive);
		if (partner && partner.locationId === chosen.locationId) finalIcon = "in_love";
	}
	setDestination(resident, state, chosen.locationId, chosen.action, finalIcon);
}
/** Define destino, recalcula caminho BFS e atualiza o ícone de estado */
function setDestination(resident, state, locationId, action, icon) {
	const targetLoc = state.locations.find((l) => l.id === locationId);
	if (!targetLoc) return;
	if (resident.locationId !== locationId || resident.targetLocationId !== locationId) {
		resident.currentPath = findPath(state.locations, state.edges, resident.locationId, locationId);
		resident.targetLocationId = locationId;
		resident.locationId = locationId;
		const offsetX = (hashString(resident.id) % 5 - 2) * .45;
		const offsetY = (hashString(resident.id + "_y") % 5 - 2) * .45;
		resident.x = targetLoc.doorX + offsetX;
		resident.y = targetLoc.doorY + offsetY;
	}
	resident.currentAction = action;
	resident.statusIcon = icon;
}
function hashString(str) {
	let h = 0;
	for (let i = 0; i < str.length; i++) h = h * 31 + str.charCodeAt(i) | 0;
	return Math.abs(h);
}
/** Fator multiplicativo por personalidade (PixelVille): perto/barato/novo atrai conforme traços. */
function traitScoreFactor(resident, state, locationId) {
	const loc = state.locations.find((l) => l.id === locationId);
	if (!loc) return 1;
	const here = state.locations.find((l) => l.id === resident.locationId);
	const dist = here ? Math.hypot(loc.doorX - here.doorX, loc.doorY - here.doorY) : 0;
	const p = resident.personality;
	let f = 1;
	f -= Math.min(.45, dist / 220) * (1.25 - p.abertura / 160);
	const srv = state.services.find((s) => s.locationId === locationId);
	if (srv) {
		const price = srv.serviceFee || 0;
		const thrift = p.conscienciosidade / 100 * (resident.money < 250 ? 1.4 : .7);
		f -= Math.min(.4, price / 60) * thrift;
	}
	const crowd = state.residents.filter((r) => r.alive && r.locationId === locationId && r.id !== resident.id).length;
	f += Math.min(.35, crowd * .06) * ((p.extroversao - 50) / 50);
	if (!resident.memories.some((m) => m.locationId === locationId)) f += (p.abertura - 45) / 220;
	const bad = resident.memories.filter((m) => m.locationId === locationId && m.valence < 0).reduce((a, m) => a - m.valence, 0);
	f -= Math.min(.4, bad / 40) * (.5 + p.neuroticismo / 100);
	return locationId === resident.homeId || state.services.find((s) => s.id === resident.workplaceServiceId)?.locationId === locationId ? 1 + (f - 1) * .35 : Math.max(.3, Math.min(1.8, f));
}
// src/engine/neighbors.ts
var NEIGHBORS = [
	{
		name: "Alto da Serra",
		biome: "montanha",
		seed: 7101,
		population: 18,
		posts: [
			[
				"Marta Queijeira",
				"O queijo de cabra desta semana ficou no ponto. Quem descer à costa leva recados?",
				9
			],
			[
				"Rui Pastor",
				"Nevoeiro outra vez. As vacas nem se veem do curral.",
				6
			],
			[
				"Dona Amélia",
				"Troco lã fiada por peixe seco, se alguém vier da costa.",
				12
			]
		],
		headline: "Queijo da serra esgota na feira de sábado",
		lines: ["A cooperativa vendeu 40 queijos numa manhã.", "A Junta discute arranjar o caminho da fonte antes do inverno."]
	},
	{
		name: "Campo Largo",
		biome: "planicie",
		seed: 7202,
		population: 23,
		posts: [
			[
				"Joaquim Seara",
				"Milho alto este ano. Se o vento não deitar, há broa para todos.",
				11
			],
			[
				"Lúcia Horta",
				"Tomates a mais outra vez — passem pela horta, levem de graça.",
				14
			],
			[
				"Tomé Azeite",
				"O lagar abre na segunda. Tragam a azeitona limpa, por favor.",
				5
			]
		],
		headline: "Colheita promete ser a melhor da década",
		lines: ["Os agricultores pedem um celeiro novo à Junta.", "Feira de domingo com banca de queijo vinda da serra."]
	},
	{
		name: "Pinhal Fundo",
		biome: "floresta",
		seed: 7303,
		population: 12,
		posts: [
			[
				"Sílvia Lenha",
				"Cogumelos por todo o lado depois da chuva. Não apanhem os vermelhos!",
				8
			],
			[
				"André Mel",
				"As colmeias deram o dobro. Mel novo na mercearia.",
				10
			],
			[
				"Velho Firmino",
				"Ouvi um mocho a noite toda. Bom sinal, dizem os antigos.",
				7
			]
		],
		headline: "Madeira do pinhal vai para obras na costa",
		lines: ["A serraria contratou dois jovens da aldeia.", "Trilho da fonte foi limpo pelos escuteiros."]
	},
	{
		name: "Maré Alta",
		biome: "costa",
		seed: 7404,
		population: 16,
		posts: [
			[
				"Capitão Nuno",
				"Robalo a entrar. Amanhã saímos às cinco, quem vem?",
				13
			],
			[
				"Beatriz Rede",
				"Redes novas cosidas. Falta é quem as saiba lançar como o meu avô.",
				6
			],
			[
				"Hotelaria da Praia",
				"Quartos cheios no fim de semana. Precisamos de ajuda na cozinha!",
				9
			]
		],
		headline: "Barco novo chega ao cais entre aplausos",
		lines: ["Pescadores pedem gelo mais barato à câmara.", "Turistas elogiam o passeio marítimo renovado."]
	},
	{
		name: "Vale do Trigo",
		biome: "planicie",
		seed: 7505,
		population: 21,
		specialties: [
			"cereais",
			"hortícolas",
			"frutas"
		],
		lacks: [
			"peixe",
			"leite",
			"ovos",
			"lã"
		],
		posts: [
			[
				"António Seara",
				"Os cereais deste mês já deram para encher dois celeiros.",
				10
			],
			[
				"Inês Pomar",
				"Temos frutas maduras prontas para trocar por leite ou peixe.",
				12
			],
			[
				"Tiago Horta",
				"Os vegetais da várzea estão frescos e viçosos.",
				8
			]
		],
		headline: "Excedente de cereais e frutas impulsiona trocas regionais",
		lines: ["A cooperativa agrícola quer abastecer padarias e mercados vizinhos.", "Falta leite fresco e ovos para o consumo semanal."]
	},
	{
		name: "Prado das Ovelhas",
		biome: "montanha",
		seed: 7606,
		population: 17,
		specialties: [
			"leite",
			"lã",
			"ovos"
		],
		lacks: [
			"cereais",
			"frutas",
			"hortícolas",
			"peixe"
		],
		posts: [
			[
				"Beatriz Rebanho",
				"A tosquia rendeu lã macia de primeira qualidade.",
				11
			],
			[
				"Henrique Leiteiro",
				"As vacas deram bom leite hoje de manhã.",
				9
			],
			[
				"Catarina Capoeira",
				"Cestos cheios de ovos caseiros à espera de comprador.",
				13
			]
		],
		headline: "Produtores de leite, lã e ovos procuram novos mercados",
		lines: ["A quinta pecuária aumentou o rebanho para responder à procura.", "Os moradores pedem mais cereais e frutas frescas."]
	},
	{
		name: "Ribeira Nova",
		biome: "floresta",
		seed: 7707,
		population: 15,
		specialties: [
			"madeira",
			"mel",
			"frutas"
		],
		lacks: [
			"leite",
			"ovos",
			"cereais",
			"sal"
		],
		posts: [
			[
				"Duarte Serraria",
				"Pranchas de pinho secas e prontas a seguir viagem.",
				7
			],
			[
				"Rita Pomar",
				"Maçãs e peras da ribeira com sabor doce.",
				9
			],
			[
				"Mário Colmeia",
				"O mel da primavera esgotou em duas tardes.",
				11
			]
		],
		headline: "Ribeira Nova reforça ligações comerciais com aldeias do vale",
		lines: ["A estrada florestal foi limpa para facilitar as entregas.", "Há procura constante de ovos, leite e cereais."]
	},
	{
		name: "Porto Seguro",
		biome: "costa",
		seed: 7808,
		population: 19,
		specialties: [
			"peixe",
			"marisco",
			"sal"
		],
		lacks: [
			"hortícolas",
			"frutas",
			"lã",
			"cereais"
		],
		posts: [
			[
				"Mestre Álvaro",
				"Mar calmo e redes cheias de sardinha fresca.",
				14
			],
			[
				"Sofía Salina",
				"O sal das marés de verão ficou bem seco.",
				8
			],
			[
				"Vasco Cais",
				"Alguém tem lã ou vegetais frescos para enviar para a costa?",
				10
			]
		],
		headline: "Porto Seguro abre rota regular de pescado fresco",
		lines: ["Duas embarcações garantem entregas diárias às aldeias vizinhas.", "A população local precisa de hortícolas, frutas e cereais."]
	}
];
function phaseOfHour(hour) {
	if (hour < 6) return "madrugada";
	if (hour < 12) return "manha";
	if (hour < 19) return "tarde";
	return "noite";
}
/** Gera as vizinhas garantindo fingerprints distintos entre si e do excluído. */
function generateNeighborVillages(excludeFingerprint, clock) {
	const seen = new Set(excludeFingerprint ? [excludeFingerprint] : []);
	return NEIGHBORS.map((n, idx) => {
		let seed = n.seed;
		let { locations } = createInitialLocations(seed, n.biome);
		let fp = layoutFingerprint(locations);
		while (seen.has(fp)) {
			seed += 1;
			locations = createInitialLocations(seed, n.biome).locations;
			fp = layoutFingerprint(locations);
		}
		seen.add(fp);
		const def = biomeById(n.biome);
		const hour = clock ? (clock.hour % 24 + 24) % 24 : 10;
		const yearDelta = clock ? Math.max(0, clock.year - 2026) : 0;
		const popOffset = clock ? (clock.day + idx + yearDelta) % 3 - 1 + Math.min(6, yearDelta) : 0;
		const population = Math.max(6, n.population + popOffset);
		const generation = clock ? `Ano ${clock.year}, dia ${clock.day}` : "1ª Gen, dia 1 ano 1";
		return {
			id: `vizinha_${seed}`,
			name: n.name,
			biome: n.biome,
			layoutSeed: seed,
			layoutFingerprint: fp,
			population,
			demonym: suggestDemonym(n.name),
			specialties: n.specialties ?? def.specialties,
			lacks: n.lacks ?? def.lacks,
			locations,
			residents: n.posts.map(([author], i) => {
				const spot = locations.find((l) => l.id === [
					"praca",
					"cafe",
					"mercado"
				][i % 3]) ?? locations[0];
				return {
					id: `viz_${seed}_${i}`,
					name: author.split(" ")[0],
					x: spot.doorX + (i - 1),
					y: spot.doorY + 1,
					gender: i % 2 ? "F" : "M",
					age: 30 + i * 7,
					action: "A passear pela aldeia",
					status: "🙂",
					president: i === 0
				};
			}),
			hour,
			phase: phaseOfHour(hour),
			weather: "sol",
			generation,
			wallPosts: n.posts.map(([author, text, likes]) => ({
				author,
				text,
				likes
			})),
			newspaper: {
				headline: n.headline,
				lines: n.lines
			}
		};
	});
}
/** Seed de layout única face a fingerprints conhecidos (nunca igual a existente). */
function uniqueLayoutSeed(baseSeed, biome, knownFingerprints = []) {
	const seen = new Set(knownFingerprints);
	let seed = baseSeed >>> 0;
	for (let i = 0; i < 1e4; i++) {
		const fp = layoutFingerprint(createInitialLocations(seed, biome).locations);
		if (!seen.has(fp)) return {
			layoutSeed: seed,
			fingerprint: fp
		};
		seed = seed + 1 >>> 0;
	}
	throw new Error("Não foi possível gerar um layout único");
}
// src/world/services.ts
/** Cria os serviços comunitários e liga donos/funcionários existentes */
function createInitialServices(residents, biome = "costa") {
	const has = (id) => residents.some((r) => r.id === id);
	const filterExisting = (ids) => ids.filter(has);
	const services = [
		{
			id: "srv_padaria",
			name: "Padaria do Largo",
			type: "padaria",
			locationId: "padaria",
			ownerId: has("res_2") ? "res_2" : null,
			employeeIds: filterExisting(["res_15"]),
			openHour: 6,
			closeHour: 19,
			openDays: [
				0,
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: {
				farinha: {
					id: "farinha",
					name: "Farinha (kg)",
					quantity: 40,
					maxQuantity: 80,
					unitPrice: 1.5,
					restockCost: 1.1
				},
				pao: {
					id: "pao",
					name: "Pão & Broa",
					quantity: 36,
					maxQuantity: 70,
					unitPrice: 2.5,
					restockCost: .7
				}
			},
			cash: 850,
			hourlyWage: 6.5,
			serviceFee: 2.5,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_cafe",
			name: "Café Atlântico",
			type: "cafe",
			locationId: "cafe",
			ownerId: has("res_4") ? "res_4" : null,
			employeeIds: filterExisting(["res_5"]),
			openHour: 7,
			closeHour: 22,
			openDays: [
				0,
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: {
				cafe: {
					id: "cafe",
					name: "Café & Bebidas",
					quantity: 60,
					maxQuantity: 100,
					unitPrice: 2,
					restockCost: .6
				},
				refeicao: {
					id: "refeicao",
					name: "Refeições",
					quantity: 28,
					maxQuantity: 55,
					unitPrice: 7.5,
					restockCost: 3
				}
			},
			cash: 1200,
			hourlyWage: 7,
			serviceFee: 5.5,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_mercado",
			name: "Mercado da Maré",
			type: "mercado",
			locationId: "mercado",
			ownerId: has("res_7") ? "res_7" : null,
			employeeIds: [],
			openHour: 8,
			closeHour: 19,
			openDays: [
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: {
				farinha: {
					id: "farinha",
					name: "Farinha (kg)",
					quantity: 45,
					maxQuantity: 100,
					unitPrice: 1.4,
					restockCost: .85
				},
				mantimentos: {
					id: "mantimentos",
					name: "Fruta & Mercearia",
					quantity: 50,
					maxQuantity: 100,
					unitPrice: 6,
					restockCost: 3.2
				},
				peixe: {
					id: "peixe",
					name: "Peixe Fresco (kg)",
					quantity: 18,
					maxQuantity: 50,
					unitPrice: 8.5,
					restockCost: 5
				}
			},
			cash: 1400,
			hourlyWage: 6.5,
			serviceFee: 6.5,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_saude",
			name: "Centro de Saúde",
			type: "centro_saude",
			locationId: "centro_saude",
			ownerId: has("res_8") ? "res_8" : null,
			employeeIds: [],
			openHour: 8,
			closeHour: 18,
			openDays: [
				1,
				2,
				3,
				4,
				5
			],
			isOpen: true,
			closedReason: null,
			stock: { medicamentos: {
				id: "medicamentos",
				name: "Medicamentos",
				quantity: 40,
				maxQuantity: 80,
				unitPrice: 4.5,
				restockCost: 2
			} },
			cash: 2200,
			hourlyWage: 11,
			serviceFee: 0,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_escola",
			name: "Escola Básica",
			type: "escola",
			locationId: "escola",
			ownerId: has("res_9") ? "res_9" : null,
			employeeIds: [],
			openHour: 9,
			closeHour: 16,
			openDays: [
				1,
				2,
				3,
				4,
				5
			],
			isOpen: true,
			closedReason: null,
			stock: { material: {
				id: "material",
				name: "Material Escolar",
				quantity: 35,
				maxQuantity: 60,
				unitPrice: 0,
				restockCost: 1.5
			} },
			cash: 1800,
			hourlyWage: 9.5,
			serviceFee: 0,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_grafica",
			name: "Oficina Gráfica",
			type: "oficina_grafica",
			locationId: "oficina_grafica",
			ownerId: has("res_10") ? "res_10" : null,
			employeeIds: filterExisting(["res_3"]),
			openHour: 9,
			closeHour: 18,
			openDays: [
				1,
				2,
				3,
				4,
				5
			],
			isOpen: true,
			closedReason: null,
			stock: { papel: {
				id: "papel",
				name: "Papel & Tinta",
				quantity: 55,
				maxQuantity: 100,
				unitPrice: 12,
				restockCost: 3.5
			} },
			cash: 2800,
			hourlyWage: 8.5,
			serviceFee: 18,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_pesca",
			name: "Pesca do Zé Manel",
			type: "pesca",
			locationId: "pesca",
			ownerId: has("res_1") ? "res_1" : null,
			employeeIds: [],
			openHour: 6,
			closeHour: 13,
			openDays: [
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: { peixe: {
				id: "peixe",
				name: "Peixe do Dia (kg)",
				quantity: 14,
				maxQuantity: 45,
				unitPrice: 5.5,
				restockCost: .4
			} },
			cash: 720,
			hourlyWage: 0,
			serviceFee: 5.5,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_igreja",
			name: "Igreja Matriz",
			type: "igreja",
			locationId: "igreja",
			ownerId: has("res_12") ? "res_12" : null,
			employeeIds: [],
			openHour: 9,
			closeHour: 19,
			openDays: [
				0,
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: {},
			cash: 950,
			hourlyWage: 6,
			serviceFee: 0,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		},
		{
			id: "srv_autocarro",
			name: "Autocarro para a Cidade",
			type: "autocarro",
			locationId: "paragem_autocarro",
			ownerId: has("res_14") ? "res_14" : null,
			employeeIds: filterExisting(["res_11"]),
			openHour: 7,
			closeHour: 21,
			openDays: [
				0,
				1,
				2,
				3,
				4,
				5,
				6
			],
			isOpen: true,
			closedReason: null,
			stock: { bilhete: {
				id: "bilhete",
				name: "Bilhetes",
				quantity: 90,
				maxQuantity: 100,
				unitPrice: 2.2,
				restockCost: .5
			} },
			cash: 1100,
			hourlyWage: 7.5,
			serviceFee: 2.2,
			dailyRevenue: 0,
			dailyExpenses: 0,
			todayCustomerIds: [],
			totalCustomers: 0,
			insolvencyDays: 0,
			permanentlyClosed: false
		}
	];
	if (biome !== "costa") {
		const primary = services.find((sv) => sv.id === "srv_pesca");
		const cafe = services.find((sv) => sv.id === "srv_cafe");
		const mercado = services.find((sv) => sv.id === "srv_mercado");
		if (biome === "floresta") {
			primary.name = "Serraria do Pinhal";
			cafe.name = "Café da Clareira";
			mercado.name = "Mercado do Bosque";
			primary.stock = {
				madeira: {
					id: "madeira",
					name: "Madeira (m³)",
					quantity: 22,
					maxQuantity: 60,
					unitPrice: 9.5,
					restockCost: .8
				},
				cogumelos: {
					id: "cogumelos",
					name: "Cogumelos (kg)",
					quantity: 10,
					maxQuantity: 30,
					unitPrice: 7,
					restockCost: 1
				}
			};
		} else if (biome === "montanha") {
			primary.name = "Queijaria da Serra";
			cafe.name = "Café da Serra";
			mercado.name = "Mercado da Serra";
			primary.stock = {
				queijo: {
					id: "queijo",
					name: "Queijo Curado (kg)",
					quantity: 16,
					maxQuantity: 45,
					unitPrice: 11,
					restockCost: 1.2
				},
				leite: {
					id: "leite",
					name: "Leite (L)",
					quantity: 30,
					maxQuantity: 80,
					unitPrice: 1.6,
					restockCost: .3
				}
			};
		} else {
			primary.name = "Celeiro da Terra Boa";
			cafe.name = "Café da Terra Boa";
			mercado.name = "Mercado do Campo";
			primary.stock = {
				cereais: {
					id: "cereais",
					name: "Cereais (kg)",
					quantity: 45,
					maxQuantity: 110,
					unitPrice: 2.2,
					restockCost: .5
				},
				azeite: {
					id: "azeite",
					name: "Azeite (L)",
					quantity: 14,
					maxQuantity: 40,
					unitPrice: 8.5,
					restockCost: 1.5
				}
			};
		}
		delete mercado.stock.peixe;
	}
	return services;
}
/**
* Valida se a Junta pode financiar um investimento respeitando a reserva
* de segurança (250€) para despesas não essenciais.
*/
function canJuntaAffordInvestment(state, cost, isEssential = false) {
	const budget = state.government?.budget ?? 0;
	if (budget < cost) return {
		ok: false,
		reason: `Saldo insuficiente na Junta (${Math.round(budget)}€ < ${Math.round(cost)}€).`
	};
	if (!isEssential && budget - cost < 250) return {
		ok: false,
		reason: `Investimento deixaria os cofres abaixo da reserva de segurança (250€).`
	};
	return { ok: true };
}
// src/engine/populationEngine.ts
var ESSENTIAL_SERVICE_TYPES = [
	"centro_saude",
	"mercado",
	"quinta",
	"agua",
	"luz",
	"escola"
];
function countAliveStaff(state, service) {
	const ids = [service.ownerId, ...service.employeeIds ?? []].filter((x) => Boolean(x));
	let count = 0;
	for (const id of ids) {
		const r = state.residents.find((res) => res.id === id);
		if (r && r.alive && !r.emigrated) count++;
	}
	return count;
}
/**
* Avalia a saúde demográfica, emprego, habitação e cobertura de serviços
* essenciais da aldeia.
*/
function getPopulationReport(state) {
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const totalLiving = living.length;
	let children = 0;
	let workingAge = 0;
	let seniors = 0;
	let employed = 0;
	let unemployed = 0;
	for (const r of living) if (r.age < 18) children++;
	else if (r.age >= 65) seniors++;
	else {
		workingAge++;
		if (r.workplaceServiceId) employed++;
		else unemployed++;
	}
	const employmentRatePct = workingAge > 0 ? Math.round(employed / workingAge * 100) : 100;
	const dependencyRatioPct = workingAge > 0 ? Math.round((children + seniors) / workingAge * 100) : totalLiving > 0 ? 100 : 0;
	const houses = state.locations.filter((l) => l.type === "casa");
	const housesCount = houses.length;
	const housingCapacity = houses.reduce((acc, h) => acc + Math.max(2, h.capacity || 4), 0);
	const freeBeds = Math.max(0, housingCapacity - totalLiving);
	const housingOccupancyPct = housingCapacity > 0 ? Math.min(100, Math.round(totalLiving / housingCapacity * 100)) : totalLiving > 0 ? 100 : 0;
	const essentialStaffingGaps = [];
	for (const s of state.services) {
		if (s.permanentlyClosed) continue;
		if (!ESSENTIAL_SERVICE_TYPES.includes(s.type)) continue;
		if (countAliveStaff(state, s) === 0) essentialStaffingGaps.push({
			serviceId: s.id,
			name: s.name,
			type: s.type
		});
	}
	const alerts = [];
	if (essentialStaffingGaps.length > 0) alerts.push({
		id: "essential_staff_gap",
		severity: "alta",
		message: `Serviços essenciais sem equipa: ${essentialStaffingGaps.map((g) => g.name).join(", ")}.`
	});
	if (housingOccupancyPct >= 90 || freeBeds <= 1) alerts.push({
		id: "housing_pressure",
		severity: "alta",
		message: `Lotação habitacional a ${housingOccupancyPct}% (${freeBeds} vaga(s) livre(s)): novas famílias precisam de casas.`
	});
	if (workingAge >= 4 && employmentRatePct < 70) alerts.push({
		id: "high_unemployment",
		severity: "media",
		message: `Desemprego elevado: ${unemployed} adulto(s) em idade ativa sem emprego (${employmentRatePct}% empregados).`
	});
	if (totalLiving >= 8 && seniors / totalLiving >= .35) alerts.push({
		id: "aging_population",
		severity: "media",
		message: `População envelhecida (${Math.round(seniors / totalLiving * 100)}% seniores): risco de falta de mão-de-obra.`
	});
	return {
		totalLiving,
		children,
		workingAge,
		seniors,
		employed,
		unemployed,
		employmentRatePct,
		dependencyRatioPct,
		housesCount,
		housingCapacity,
		housingOccupancyPct,
		freeBeds,
		essentialStaffingGaps,
		alerts
	};
}
/** Verifica se a aldeia precisa de construir novas casas/apartamentos. */
function getHousingNeed(state) {
	const report = getPopulationReport(state);
	return {
		needsHousing: report.housingOccupancyPct >= 85 || report.freeBeds <= 2,
		freeBeds: report.freeBeds,
		occupancyPct: report.housingOccupancyPct
	};
}
/**
* Verifica se há mão-de-obra disponível para abrir um novo negócio
* sem desfalcar serviços essenciais.
*/
function canSupportNewBusiness(state) {
	const report = getPopulationReport(state);
	if (report.essentialStaffingGaps.length > 0) return {
		ok: false,
		reason: `Prioridade a serviços essenciais sem equipa (${report.essentialStaffingGaps[0].name}).`
	};
	if (report.unemployed <= 0) return {
		ok: false,
		reason: "Sem adultos desempregados disponíveis para gerir um novo negócio."
	};
	return { ok: true };
}
// src/engine/juntaEngine.ts
var ESSENTIAL_BUSINESS_IDS$1 = /* @__PURE__ */ new Set([
	"srv_quinta",
	"srv_pecuaria",
	"srv_padaria",
	"srv_ervanaria",
	"srv_farmacia"
]);
/**
* Avalia uma proposta concreta da Junta usando os 3 motores de gestão.
* Usado pela autonomia do Presidente para decisões mais coerentes.
*/
function evaluateProposalWithJuntaEngine(state, card) {
	const cost = card.budgetCost ?? 0;
	const isEssential = Boolean(card.businessId && ESSENTIAL_BUSINESS_IDS$1.has(card.businessId) || card.kind === "evento_inicial");
	if (cost > 0) {
		const budgetCheck = canJuntaAffordInvestment(state, cost, isEssential);
		if (!budgetCheck.ok) return {
			recommendation: "recusar",
			reason: budgetCheck.reason ?? "Sem capacidade financeira."
		};
	}
	if (card.kind === "nova_casa" || card.kind === "apartamentos") {
		const housing = getHousingNeed(state);
		if (housing.needsHousing) return {
			recommendation: "aprovar",
			reason: `Habitação prioritária (${housing.occupancyPct}% ocupada, ${housing.freeBeds} vagas).`
		};
		return {
			recommendation: "neutro",
			reason: "Lotação habitacional confortável."
		};
	}
	if (card.kind === "novo_servico") {
		const priorityServiceId = getProductionPriorityService(state);
		const targetServiceId = card.businessId ?? card.targetId;
		if (priorityServiceId && targetServiceId === priorityServiceId) return {
			recommendation: "aprovar",
			reason: `Resolve o principal gargalo produtivo da aldeia (${priorityServiceId}).`
		};
		if (!isEssential) {
			const laborCheck = canSupportNewBusiness(state);
			if (!laborCheck.ok) return {
				recommendation: "recusar",
				reason: laborCheck.reason ?? "Sem mão-de-obra disponível."
			};
		}
	}
	return {
		recommendation: "neutro",
		reason: "Sem restrições críticas dos motores de gestão."
	};
}
// src/engine/autonomy.ts
var ESSENTIAL_BUSINESSES$1 = /* @__PURE__ */ new Set([
	"srv_agua",
	"srv_luz",
	"srv_saude"
]);
var TAX_STEPS = [
	.05,
	.08,
	.1,
	.12,
	.15
];
var PLATFORM_LABELS = {
	social: {
		name: "Proteção Social",
		short: "Social",
		description: "Prioriza saúde, habitação, apoio social e serviços públicos."
	},
	empreendedor: {
		name: "Iniciativa & Comércio",
		short: "Comércio",
		description: "Aposta em novos negócios, alojamento e impostos baixos."
	},
	austeridade: {
		name: "Contas Certas",
		short: "Austeridade",
		description: "Protege o orçamento da Junta e evita despesas arriscadas."
	},
	comunitario: {
		name: "Vida Comunitária",
		short: "Comunitário",
		description: "Investe na praça, festas, cultura e coesão da aldeia."
	}
};
var DEFAULT_PROMISES = {
	social: "garantir casa, saúde e apoio a quem mais precisa",
	empreendedor: "estimular o comércio local e aliviar impostos",
	austeridade: "equilibrar as contas da Junta e evitar dívidas",
	comunitario: "dar mais vida à praça, festas e convívio"
};
function stableHash(str) {
	let h = 0x811c9dc5;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
function wallPost(state, author, text) {
	state.wallPosts ??= [];
	state.wallPosts.unshift({
		id: `wall_auto_${state.clock.totalTicks}_${author.id}`,
		tick: state.clock.totalTicks,
		residentId: author.id,
		residentName: author.name,
		text,
		mood: Math.round(author.mood),
		likes: 2,
		comments: []
	});
	state.wallPosts = state.wallPosts.slice(0, 60);
}
function livingAdults(state) {
	return state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18);
}
/** Deduz a plataforma política natural de um residente a partir dos seus traços Big Five e situação. */
function inferPlatformForResident(state, r) {
	const ownsService = state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed);
	const scores = {
		social: r.personality.amabilidade * 1.15 + (r.money < 180 ? 18 : 0) + (r.isClergy ? 12 : 0),
		empreendedor: r.personality.abertura * .85 + r.personality.extroversao * .55 + (ownsService ? 24 : 0) + (r.money >= 500 ? 14 : 0),
		austeridade: r.personality.conscienciosidade * 1.2 + r.personality.neuroticismo * .25 - (r.money < 100 ? 10 : 0),
		comunitario: r.personality.extroversao * .9 + r.personality.amabilidade * .55 + r.personality.abertura * .35
	};
	let best = "comunitario";
	let bestScore = -1e400;
	for (const key of [
		"social",
		"empreendedor",
		"austeridade",
		"comunitario"
	]) if (scores[key] > bestScore) {
		bestScore = scores[key];
		best = key;
	}
	return best;
}
/** Coeficiente de Gini (0 = igualdade total, 1 = concentração máxima) sobre adultos vivos. */
function computeGini(state) {
	const values = livingAdults(state).map((r) => Math.max(0, r.money)).sort((a, b) => a - b);
	const n = values.length;
	if (n <= 1) return 0;
	const total = values.reduce((a, b) => a + b, 0);
	if (total <= 0) return 0;
	let weighted = 0;
	for (let i = 0; i < n; i++) weighted += (i + 1) * values[i];
	const gini = 2 * weighted / (n * total) - (n + 1) / n;
	return Math.round(clamp(gini, 0, 1) * 1e3) / 1e3;
}
function housingOccupancyPct(state) {
	const capacity = state.locations.filter((l) => l.type === "casa").reduce((a, h) => a + Math.max(0, h.capacity), 0);
	if (capacity <= 0) return 0;
	const occupied = state.residents.filter((r) => r.alive && !r.emigrated).length;
	return Math.round(occupied / capacity * 100);
}
/** Capta as métricas reais da aldeia antes de aplicar uma decisão coletiva. */
function captureBaseline(state, targetId) {
	const gov = ensureGovernment(state);
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const avgHappiness = living.length ? Math.round(living.reduce((a, r) => a + clamp(50 + r.mood / 2, 0, 100), 0) / living.length) : 50;
	const avgHealth = living.length ? Math.round(living.reduce((a, r) => a + r.needs.saude, 0) / living.length) : 50;
	const sickCount = living.filter((r) => r.isSick).length;
	const openServices = state.services.filter((sv) => sv.isOpen && !sv.permanentlyClosed).length;
	const targetService = targetId ? state.services.find((sv) => sv.id === targetId) : void 0;
	const targetResident = targetId ? state.residents.find((r) => r.id === targetId) : void 0;
	return {
		budget: Math.round(gov.budget * 100) / 100,
		avgHappiness,
		avgHealth,
		sickCount,
		openServices,
		housingOccupancyPct: housingOccupancyPct(state),
		targetServiceCash: targetService ? Math.round(targetService.cash * 100) / 100 : void 0,
		targetResidentMoney: targetResident ? Math.round(targetResident.money * 100) / 100 : void 0,
		gini: computeGini(state)
	};
}
function presidentPlatformOf(state) {
	const gov = ensureGovernment(state);
	if (gov.presidentPlatform) return gov.presidentPlatform;
	const president = juntaPresident(state);
	const platform = president ? inferPlatformForResident(state, president) : "comunitario";
	gov.presidentPlatform = platform;
	return platform;
}
function presidentStanceForCard(state, card, platform) {
	const gov = ensureGovernment(state);
	const cost = card.budgetCost ?? 0;
	const ratio = gov.budget > 0 ? cost / gov.budget : 1;
	if (card.businessId && ESSENTIAL_BUSINESSES$1.has(card.businessId)) return "sim";
	const engineEval = evaluateProposalWithJuntaEngine(state, card);
	if (engineEval.recommendation === "aprovar") return "sim";
	if (engineEval.recommendation === "recusar") return "nao";
	switch (card.kind) {
		case "evento_inicial": {
			const rejectCost = card.rejectBudgetCost ?? 0;
			if (platform === "austeridade") return cost <= rejectCost ? "sim" : "nao";
			return "sim";
		}
		case "subsidio_servico":
			if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) return "nao";
			return platform === "austeridade" && ratio > .35 ? "nao" : "sim";
		case "nova_casa":
		case "apartamentos": return platform === "austeridade" && housingOccupancyPct(state) < 82 ? "nao" : "sim";
		case "ajuda_residente": return platform === "social" || platform === "comunitario" || ratio < .2 ? "sim" : "nao";
		case "novo_servico":
		case "alojamento":
		case "compra_servico": return platform === "empreendedor" || ratio < .55 ? "sim" : "nao";
		case "obras":
		case "festa":
			if (platform === "austeridade" && gov.budget < 900) return "nao";
			return platform === "comunitario" || gov.budget >= 500 ? "sim" : "nao";
		default: return ratio < .45 ? "sim" : "nao";
	}
}
/** Avalia como um habitante vota individualmente numa proposta. */
function evaluateCitizenVote(state, voter, card, president, presidentStance, jitter) {
	const gov = ensureGovernment(state);
	const cost = card.budgetCost ?? 0;
	const budgetRatio = gov.budget > 0 ? cost / gov.budget : 1;
	const occupancy = housingOccupancyPct(state);
	const friendshipWithRequester = card.requesterId ? voter.relationships[card.requesterId]?.friendship ?? 0 : 0;
	const friendshipWithPresident = president && president.id !== voter.id ? voter.relationships[president.id]?.friendship ?? 0 : 0;
	const isRequester = voter.id === card.requesterId;
	let score = 0;
	let reason = "Avaliei o impacto para a aldeia.";
	if (card.businessId && ESSENTIAL_BUSINESSES$1.has(card.businessId)) {
		score = 48 + (voter.personality.conscienciosidade - 50) * .2;
		reason = "A aldeia precisa deste serviço essencial.";
	} else if (card.kind === "nova_casa" || card.kind === "apartamentos") {
		score = occupancy >= 85 ? 35 : occupancy >= 70 ? 14 : -10;
		if (budgetRatio > .6) score -= voter.personality.conscienciosidade / 100 * 28;
		if (isRequester) score += 25;
		reason = occupancy >= 85 ? "As casas estão cheias — precisamos de mais espaço." : budgetRatio > .6 ? "O custo pesa demasiado no orçamento da Junta." : "Pode ajudar a atrair mais famílias.";
	} else if (card.kind === "subsidio_servico") {
		const svc = state.services.find((s) => s.id === card.targetId);
		const isConnected = svc && (svc.ownerId === voter.id || svc.employeeIds.includes(voter.id));
		if (card.publicOpinion) {
			const total = Math.max(1, card.publicOpinion.support + card.publicOpinion.oppose);
			score = (card.publicOpinion.support - card.publicOpinion.oppose) / total * 55;
		} else score = 5;
		if (isConnected) {
			score += 40;
			reason = "O meu trabalho depende deste negócio.";
		} else if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) reason = "Não faz sentido apoiar sem sinais de recuperação.";
		else reason = "Vale a pena salvar um serviço útil da aldeia.";
	} else if (card.kind === "compra_servico") {
		score = 25 + (voter.personality.abertura - 50) * .3 + friendshipWithRequester * .2;
		if (isRequester) score += 25;
		reason = "Reabrir o espaço devolve movimento à aldeia.";
	} else if (card.kind === "novo_servico" || card.kind === "alojamento") {
		score = 12 + (voter.personality.abertura - 45) * .35 + (voter.personality.extroversao - 45) * .2 + friendshipWithRequester * .22;
		if (budgetRatio > .65) score -= voter.personality.conscienciosidade / 100 * 24;
		if (isRequester) score += 30;
		reason = budgetRatio > .65 ? "A ideia é boa, mas o orçamento fica muito apertado." : "Mais serviços trazem emprego e vida local.";
	} else if (card.kind === "ajuda_residente") {
		score = (voter.personality.amabilidade - 45) * .8 + friendshipWithRequester * .35 - (budgetRatio > .4 ? 18 : 0);
		if (voter.id === card.targetId) score += 35;
		reason = score >= 0 ? "Devemos apoiar quem está em dificuldade." : "A Junta deve ser prudente nos apoios diretos.";
	} else if (card.kind === "obras" || card.kind === "festa") {
		const moodBoost = voter.mood < 15 ? 16 : 0;
		score = 6 + (voter.personality.extroversao - 45) * .4 + (voter.personality.abertura - 50) * .25 + moodBoost;
		if (gov.budget < 600) score -= voter.personality.conscienciosidade / 100 * 32;
		reason = gov.budget < 600 ? "Agora é preferível poupar para prioridades maiores." : card.kind === "festa" ? "A aldeia merece convívio e animação na praça." : "Renovar a praça melhora o dia a dia de todos.";
	} else if (card.kind === "evento_inicial") {
		const diffCost = (card.rejectBudgetCost ?? 0) - cost;
		score = (voter.personality.abertura - voter.personality.conscienciosidade) * .45 + diffCost * .08;
		reason = score >= 0 ? "Prefiro a opção A para este momento da aldeia." : "A opção B parece mais sensata para a nossa realidade.";
	}
	if (president && voter.id !== president.id) {
		const influence = ((gov.presidentApproval ?? 60) - 50) / 100 * 14 + friendshipWithPresident / 100 * 8;
		score += presidentStance === "sim" ? influence : -influence;
	}
	if (card.kind !== "evento_inicial" && gov.budget < cost) {
		score -= 35;
		reason = "A Junta não tem verba suficiente neste momento.";
	}
	score = clamp(score + jitter, -100, 100);
	return {
		stance: score >= 8 ? "sim" : score <= -8 ? "nao" : "abstencao",
		score,
		reason
	};
}
/** Pré-visualização determinística da opinião da Assembleia (não muta o PRNG). */
function computeAssemblyPreview(state, card) {
	const adults = livingAdults(state);
	const president = juntaPresident(state);
	const presStance = presidentStanceForCard(state, card, presidentPlatformOf(state));
	let support = 0;
	let oppose = 0;
	let undecided = 0;
	const reasons = [];
	for (const r of adults) {
		const out = evaluateCitizenVote(state, r, card, president, presStance, stableHash(`${card.id}:${r.id}`) % 17 - 8);
		if (out.stance === "sim") support += 1;
		else if (out.stance === "nao") oppose += 1;
		else undecided += 1;
		if (reasons.length < 4 && out.stance !== "abstencao") reasons.push({
			residentName: r.firstName,
			stance: out.stance === "sim" ? "apoia" : "opoe-se",
			text: out.reason
		});
	}
	const decided = support + oppose;
	return {
		support,
		oppose,
		undecided,
		supportPct: decided > 0 ? Math.round(support / decided * 100) : 50,
		reasons
	};
}
/** Executa a votação autónoma da Assembleia sobre o pedido pendente. */
function executeAutonomousVote(state, resolver) {
	const card = state.pendingDecision;
	if (!card) return null;
	const gov = ensureGovernment(state);
	const adults = livingAdults(state);
	if (adults.length === 0) return null;
	const president = juntaPresident(state);
	const presStance = presidentStanceForCard(state, card, presidentPlatformOf(state));
	let votesFor = 0;
	let votesAgainst = 0;
	let abstentions = 0;
	const votedForIds = [];
	const votedAgainstIds = [];
	const voices = [];
	for (const voter of adults) {
		const out = evaluateCitizenVote(state, voter, card, president, presStance, nextInt(state, -14, 14));
		if (out.stance === "sim") {
			votesFor += 1;
			votedForIds.push(voter.id);
			voices.push({
				residentName: voter.firstName,
				stance: "sim",
				reason: out.reason,
				mag: Math.abs(out.score)
			});
		} else if (out.stance === "nao") {
			votesAgainst += 1;
			votedAgainstIds.push(voter.id);
			voices.push({
				residentName: voter.firstName,
				stance: "nao",
				reason: out.reason,
				mag: Math.abs(out.score)
			});
		} else abstentions += 1;
	}
	let approved = votesFor > votesAgainst;
	if (votesFor === votesAgainst) approved = presStance === "sim";
	let actualCost = card.budgetCost ?? 0;
	let decision = approved ? "aprovado" : "recusado";
	if (card.kind === "evento_inicial") {
		const costA = card.budgetCost ?? 0;
		const costB = card.rejectBudgetCost ?? 0;
		if (approved && gov.budget < costA && gov.budget >= costB) approved = false;
		else if (!approved && gov.budget < costB && gov.budget >= costA) approved = true;
		decision = approved ? "opcao_a" : "opcao_b";
		actualCost = approved ? costA : costB;
	} else if (approved && gov.budget < actualCost) {
		approved = false;
		decision = "recusado";
		actualCost = 0;
	} else if (approved && card.kind === "novo_servico" && !ESSENTIAL_BUSINESSES$1.has(card.targetId ?? "") && gov.budget < actualCost + 250) {
		approved = false;
		decision = "recusado";
		actualCost = 0;
	} else if (!approved) actualCost = 0;
	const baseline = captureBaseline(state, card.targetId);
	if (!resolver(state, approved).ok) return null;
	const turnoutPct = Math.round((votesFor + votesAgainst) / Math.max(1, adults.length) * 100);
	const topVoices = voices.sort((a, b) => b.mag - a.mag).slice(0, 3).map(({ residentName, stance, reason }) => ({
		residentName,
		stance,
		reason
	}));
	const winners = new Set(approved ? votedForIds : votedAgainstIds);
	for (const voter of adults) shiftMood(voter, winners.has(voter.id) ? 2 : -1);
	const evalDays = card.kind === "festa" || card.kind === "obras" || card.kind === "evento_inicial" ? 5 : 10;
	const outcomeLabel = decision === "opcao_a" ? "Opção A escolhida" : decision === "opcao_b" ? "Opção B escolhida" : approved ? "Aprovado" : "Recusado";
	const record = {
		id: `vote_${card.id}_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		title: card.title,
		kind: card.kind,
		decision,
		cost: actualCost,
		votesFor,
		votesAgainst,
		abstentions,
		turnoutPct,
		presidentId: president?.id ?? null,
		presidentName: president?.name ?? "Conselho da Aldeia",
		presidentStance: presStance,
		summary: `${outcomeLabel} pela Assembleia (${votesFor} a favor, ${votesAgainst} contra, ${abstentions} abstenções).`,
		topVoices,
		targetId: card.targetId,
		businessId: card.businessId,
		baseline,
		evaluateAfterTick: state.clock.totalTicks + 24 * evalDays
	};
	gov.autonomousVotes = [record, ...gov.autonomousVotes ?? []].slice(0, 30);
	addDiaryEntry(state, {
		category: "governo",
		title: `Assembleia decidiu: ${outcomeLabel} — ${card.title}`,
		text: `${record.summary} ${topVoices[0] ? `${topVoices[0].residentName}: «${topVoices[0].reason}»` : ""} Os efeitos serão avaliados pela aldeia daqui a ${evalDays} dias.`,
		residentIds: president ? [president.id] : [],
		locationId: "praca"
	});
	if (president) wallPost(state, president, `Assembleia encerrada: «${card.title}» — ${outcomeLabel} (${votesFor}×${votesAgainst}). Assumimos o resultado juntos!`);
	return record;
}
/** Revisão fiscal autónoma: os habitantes votam subidas ou descidas da taxa de imposto. */
function stepAutonomousTaxPolicy(state) {
	const gov = ensureGovernment(state);
	if (gov.autonomyMode === false) return null;
	if (state.clock.totalTicks - (gov.lastTaxReviewTick ?? -9999) < 336) return null;
	const currentRate = gov.taxRate ?? .08;
	const idx = TAX_STEPS.reduce((best, r, i) => Math.abs(r - currentRate) < Math.abs(TAX_STEPS[best] - currentRate) ? i : best, 1);
	let proposedRate = null;
	let motive = "";
	if (gov.budget < 450 && idx < TAX_STEPS.length - 2) {
		proposedRate = TAX_STEPS[idx + 1];
		motive = `Orçamento apertado (${eur(gov.budget)}): reforçar receita local.`;
	} else if ((gov.budget > 2200 || (gov.taxSatisfaction ?? 70) < 48 && gov.budget > 1200) && idx > 0) {
		proposedRate = TAX_STEPS[idx - 1];
		motive = `Orçamento folgado (${eur(gov.budget)}): aliviar a carga fiscal.`;
	}
	if (proposedRate === null) return null;
	gov.lastTaxReviewTick = state.clock.totalTicks;
	const adults = livingAdults(state);
	if (adults.length === 0) return null;
	const president = juntaPresident(state);
	const platform = presidentPlatformOf(state);
	const raising = proposedRate > currentRate;
	const presStance = raising ? platform === "empreendedor" ? "nao" : "sim" : platform === "austeridade" && gov.budget < 1800 ? "nao" : "sim";
	let votesFor = 0;
	let votesAgainst = 0;
	let abstentions = 0;
	const voices = [];
	for (const r of adults) {
		let score = raising ? (gov.budget < 300 ? 28 : 10) + (r.personality.conscienciosidade - 50) * .45 + (r.personality.amabilidade - 50) * .25 - (r.money > 300 ? 14 : 0) : 22 + (r.money > 200 ? 14 : 4) - (r.personality.conscienciosidade - 50) * .2;
		const influence = ((gov.presidentApproval ?? 60) - 50) / 100 * 10;
		score += presStance === "sim" ? influence : -influence;
		score += nextInt(state, -12, 12);
		if (score >= 8) {
			votesFor += 1;
			voices.push({
				residentName: r.firstName,
				stance: "sim",
				reason: raising ? "Precisamos de proteger as contas da Junta." : "As contas permitem baixar os impostos.",
				mag: Math.abs(score)
			});
		} else if (score <= -8) {
			votesAgainst += 1;
			voices.push({
				residentName: r.firstName,
				stance: "nao",
				reason: raising ? "Os impostos já pesam demasiado no bolso." : "Prefiro manter uma reserva segura na Junta.",
				mag: Math.abs(score)
			});
		} else abstentions += 1;
	}
	const approved = votesFor > votesAgainst;
	const baseline = captureBaseline(state);
	if (approved) setTaxRate(state, proposedRate);
	const title = `Imposto local: ${Math.round(currentRate * 100)}% → ${Math.round(proposedRate * 100)}%`;
	const record = {
		id: `vote_tax_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		title,
		kind: "imposto",
		decision: approved ? "aprovado" : "recusado",
		cost: 0,
		votesFor,
		votesAgainst,
		abstentions,
		turnoutPct: Math.round((votesFor + votesAgainst) / Math.max(1, adults.length) * 100),
		presidentId: president?.id ?? null,
		presidentName: president?.name ?? "Conselho da Aldeia",
		presidentStance: presStance,
		summary: approved ? `Alteração aprovada (${votesFor}×${votesAgainst}). ${motive}` : `Alteração recusada (${votesFor}×${votesAgainst}): taxa mantida nos ${Math.round(currentRate * 100)}%.`,
		topVoices: voices.sort((a, b) => b.mag - a.mag).slice(0, 3).map(({ residentName, stance, reason }) => ({
			residentName,
			stance,
			reason
		})),
		baseline,
		evaluateAfterTick: state.clock.totalTicks + 240
	};
	gov.autonomousVotes = [record, ...gov.autonomousVotes ?? []].slice(0, 30);
	addDiaryEntry(state, {
		category: "governo",
		title: `Votação fiscal: ${title}`,
		text: record.summary,
		residentIds: president ? [president.id] : [],
		locationId: "praca"
	});
	return record;
}
/** Avalia resultados reais das decisões tomadas e ajusta a aprovação do Presidente. */
function stepOutcomeEvaluations(state) {
	const gov = ensureGovernment(state);
	const pending = (gov.autonomousVotes ?? []).filter((v) => !v.evaluation && state.clock.totalTicks >= v.evaluateAfterTick);
	if (pending.length === 0) return;
	const adults = livingAdults(state);
	const currentPresidentId = juntaPresident(state)?.id ?? null;
	for (const rec of pending) {
		const now = captureBaseline(state, rec.targetId);
		let verdict = "misto";
		let summary = "";
		const didApprove = rec.decision === "aprovado" || rec.decision === "opcao_a";
		if (rec.kind === "subsidio_servico") {
			const svc = state.services.find((s) => s.id === rec.targetId);
			if (didApprove) {
				if (svc && !svc.permanentlyClosed && !svc.forSale && svc.cash >= 60) {
					verdict = "sucesso";
					summary = `${svc.name} manteve-se aberto e recuperou caixa (${eur(svc.cash)}).`;
				} else if (!svc || svc.permanentlyClosed || svc.forSale || svc.insolvencyDays >= 2 || svc.cash < 30) {
					verdict = "falha";
					summary = `Apesar do empréstimo, ${svc?.name ?? "o serviço"} continuou em dificuldades graves.`;
				} else summary = `${svc.name} continua aberto, mas ainda com margem estreita (${eur(svc.cash)}).`;
			} else if (svc && !svc.permanentlyClosed && svc.cash >= 60 || now.avgHappiness >= rec.baseline.avgHappiness - 3 && now.budget >= 400) {
				verdict = "sucesso";
				summary = "A aldeia poupou verba e a comunidade manteve estabilidade.";
			} else if (now.avgHappiness <= rec.baseline.avgHappiness - 5) {
				verdict = "falha";
				summary = "A recusa agravou o descontentamento na aldeia.";
			} else summary = "Impacto equilibrado após recusar o apoio financeiro.";
		} else if (rec.kind === "nova_casa" || rec.kind === "apartamentos") {
			if (didApprove) {
				if (now.housingOccupancyPct < rec.baseline.housingOccupancyPct || now.budget >= 350) {
					verdict = "sucesso";
					summary = `Habitação aliviada (${now.housingOccupancyPct}% ocupação) com contas controladas.`;
				} else if (now.budget < 150) {
					verdict = "falha";
					summary = `A obra deixou a tesouraria da Junta muito frágil (${eur(now.budget)}).`;
				} else summary = "Nova habitação concluída, mas o orçamento ficou curto.";
			} else if (now.housingOccupancyPct >= 95) {
				verdict = "falha";
				summary = `Sem novas casas, a pressão habitacional subiu para ${now.housingOccupancyPct}%.`;
			} else if (now.housingOccupancyPct < 85) {
				verdict = "sucesso";
				summary = "Adiar a obra preservou verba sem agravar a lotação.";
			} else summary = "Pressão habitacional moderada após adiar a licença.";
		} else if (rec.kind === "novo_servico" || rec.kind === "alojamento" || rec.kind === "compra_servico") {
			const svc = rec.businessId ? state.services.find((s) => s.id === rec.businessId) : rec.targetId ? state.services.find((s) => s.id === rec.targetId) : void 0;
			if (didApprove) {
				if (svc && !svc.permanentlyClosed && (svc.cash >= 50 || svc.totalCustomers > 0)) {
					verdict = "sucesso";
					summary = `${svc.name} abriu e está a servir a comunidade.`;
				} else if (svc && (svc.permanentlyClosed || svc.insolvencyDays >= 2)) {
					verdict = "falha";
					summary = `${svc.name} não aguentou os primeiros tempos após a abertura.`;
				} else summary = "O novo serviço ainda está a ganhar ritmo na aldeia.";
			} else if (now.avgHappiness < rec.baseline.avgHappiness - 4) {
				verdict = "falha";
				summary = "A falta do novo serviço pesou no ânimo dos habitantes.";
			} else summary = "A aldeia manteve o rumo sem abrir este negócio.";
		} else if (rec.kind === "ajuda_residente") {
			const target = state.residents.find((r) => r.id === rec.targetId);
			if (didApprove) {
				if (target && target.alive && !target.emigrated && target.money >= 30) {
					verdict = "sucesso";
					summary = `${target.firstName} estabilizou as suas finanças (${eur(target.money)}).`;
				} else if (!target || target.emigrated || target.money < 15) {
					verdict = "falha";
					summary = "O apoio não chegou para inverter a fragilidade económica.";
				} else summary = "A situação melhorou ligeiramente, mas continua sensível.";
			} else if (!target || target.emigrated || target.money < 10) {
				verdict = "falha";
				summary = "Sem apoio, a situação agravou-se.";
			} else summary = "O habitante procurou recuperar por conta própria.";
		} else if (rec.kind === "imposto") {
			if (now.budget >= 400 && now.avgHappiness >= rec.baseline.avgHappiness - 3) {
				verdict = "sucesso";
				summary = `Equilíbrio fiscal positivo (${eur(now.budget)} em caixa, bem-estar ${now.avgHappiness}%).`;
			} else if (now.avgHappiness < rec.baseline.avgHappiness - 5 || now.budget < 250) {
				verdict = "falha";
				summary = "A política fiscal deixou sinais de desgaste na aldeia.";
			} else summary = "Impacto fiscal moderado até ao momento.";
		} else if (rec.decision !== "recusado") {
			if (now.avgHappiness >= rec.baseline.avgHappiness && now.budget >= 250) {
				verdict = "sucesso";
				summary = `O ânimo da aldeia manteve-se sólido (${now.avgHappiness}%) e o saldo é seguro (${eur(now.budget)}).`;
			} else if (now.budget < 200 || now.avgHappiness < rec.baseline.avgHappiness - 4) {
				verdict = "falha";
				summary = `A escolha deixou o orçamento ou o ânimo mais fraco (${eur(now.budget)}, ${now.avgHappiness}%).`;
			} else summary = "Efeito moderado após a iniciativa comunitária.";
		} else if (now.budget >= rec.baseline.budget) {
			verdict = "sucesso";
			summary = "A prudência reforçou o orçamento da Junta.";
		} else summary = "Pouco impacto visível após a recusa.";
		const presidentBackedWinner = didApprove === (rec.presidentStance === "sim");
		const approvalDelta = verdict === "sucesso" ? presidentBackedWinner ? 7 : 3 : verdict === "falha" ? presidentBackedWinner ? -11 : -5 : 1;
		rec.evaluation = {
			tick: state.clock.totalTicks,
			verdict,
			summary,
			approvalDelta
		};
		if (currentPresidentId && (!rec.presidentId || rec.presidentId === currentPresidentId)) {
			gov.presidentApproval = clamp((gov.presidentApproval ?? 60) + approvalDelta, 5, 98);
			if (verdict === "sucesso") gov.presidentGoodDecisions = (gov.presidentGoodDecisions ?? 0) + 1;
			if (verdict === "falha") gov.presidentBadDecisions = (gov.presidentBadDecisions ?? 0) + 1;
		}
		const memoryText = verdict === "sucesso" ? `A nossa escolha em «${rec.title}» deu bons frutos: ${summary}` : verdict === "falha" ? `A escolha em «${rec.title}» falhou — assumimos o erro: ${summary}` : `Avaliámos «${rec.title}»: ${summary}`;
		const valence = verdict === "sucesso" ? 6 : verdict === "falha" ? -6 : 0;
		for (const r of adults.slice(0, 3)) addMemory(state, r, {
			type: "evento",
			summary: memoryText,
			importance: verdict === "misto" ? 4 : 6,
			valence,
			locationId: "praca"
		});
		const pres = juntaPresident(state);
		if (pres && verdict !== "misto") wallPost(state, pres, verdict === "sucesso" ? `Balanço positivo de «${rec.title}»: ${summary} Obrigado à aldeia pela confiança!` : `Assumo o balanço difícil de «${rec.title}»: ${summary} Vamos corrigir o rumo.`);
		addDiaryEntry(state, {
			category: "governo",
			title: `Balanço (${verdict === "sucesso" ? "sucesso" : verdict === "falha" ? "falha" : "misto"}): ${rec.title}`,
			text: `${summary} Aprovação do Presidente: ${approvalDelta >= 0 ? "+" : ""}${approvalDelta} pts (atual: ${gov.presidentApproval ?? 60}%).`,
			residentIds: pres ? [pres.id] : [],
			locationId: "praca"
		});
	}
}
/** Eleição democrática real com 2–4 candidatos, plataformas e responsabilização do incumbente. */
function runDemocraticElection(state, kind = "eleicao") {
	const gov = ensureGovernment(state);
	const adults = livingAdults(state);
	const eligible = adults.filter((r) => r.age >= 25);
	if (eligible.length === 0) return null;
	const impeached = new Set(gov.impeachedIds ?? []);
	let pool = eligible.filter((r) => !impeached.has(r.id));
	if (pool.length < 2) pool = eligible;
	const campaignIds = state.campaign?.candidateIds ?? [];
	const candidates = [];
	const addCandidate = (r) => {
		if (r && !candidates.some((c) => c.id === r.id) && candidates.length < 4) candidates.push(r);
	};
	for (const id of campaignIds) addCandidate(pool.find((r) => r.id === id));
	const currentPres = state.juntaPresidentId ? pool.find((r) => r.id === state.juntaPresidentId) : void 0;
	if (currentPres) addCandidate(currentPres);
	const ranked = [...pool].sort((a, b) => b.personality.extroversao + b.personality.amabilidade + b.personality.conscienciosidade - (a.personality.extroversao + a.personality.amabilidade + a.personality.conscienciosidade));
	for (const r of ranked) {
		if (candidates.length >= Math.min(3, pool.length)) break;
		addCandidate(r);
	}
	if (candidates.length < Math.min(4, pool.length)) for (const r of ranked) {
		if (candidates.length >= Math.min(4, pool.length)) break;
		const p = inferPlatformForResident(state, r);
		if (!candidates.some((c) => inferPlatformForResident(state, c) === p)) addCandidate(r);
	}
	if (candidates.length === 0) return null;
	const tally = /* @__PURE__ */ new Map();
	const candPlatforms = /* @__PURE__ */ new Map();
	for (const c of candidates) {
		tally.set(c.id, 0);
		candPlatforms.set(c.id, inferPlatformForResident(state, c));
	}
	const incumbentId = state.juntaPresidentId;
	const approval = gov.presidentApproval ?? 60;
	for (const voter of adults) {
		const voterPlatform = inferPlatformForResident(state, voter);
		let bestCand = candidates[0];
		let bestScore = -1e400;
		for (const c of candidates) {
			const cPlatform = candPlatforms.get(c.id);
			const friendship = voter.id === c.id ? 60 : voter.relationships[c.id]?.friendship ?? 0;
			let score = (voterPlatform === cPlatform ? 22 : 0) + friendship * .45 + c.personality.amabilidade * .25 + c.personality.conscienciosidade * .2 + nextInt(state, -10, 10);
			if (c.id === incumbentId) score += (approval - 55) * .9;
			if (score > bestScore) {
				bestScore = score;
				bestCand = c;
			}
		}
		tally.set(bestCand.id, (tally.get(bestCand.id) ?? 0) + 1);
	}
	const totalVotes = Math.max(1, [...tally.values()].reduce((a, b) => a + b, 0));
	const results = candidates.map((c) => {
		const votes = tally.get(c.id) ?? 0;
		const platform = candPlatforms.get(c.id);
		return {
			residentId: c.id,
			name: c.name,
			platform,
			votes,
			votePct: Math.round(votes / totalVotes * 100),
			promise: state.campaign?.promises?.[c.id] ?? DEFAULT_PROMISES[platform]
		};
	}).sort((a, b) => b.votes - a.votes);
	const winnerResult = results[0];
	const winner = candidates.find((c) => c.id === winnerResult.residentId);
	const turnoutPct = clamp(72 + nextInt(state, 0, 24), 72, 96);
	recordElectionWinner(state, winner.id);
	gov.presidentPlatform = winnerResult.platform;
	gov.presidentApproval = clamp(54 + Math.round((winnerResult.votePct - 45) * .4), 50, 76);
	gov.presidentGoodDecisions = 0;
	gov.presidentBadDecisions = 0;
	gov.impeachedIds = [];
	const runnerUp = results[1];
	const summary = kind === "eleicao_antecipada" ? `${winner.name} (${PLATFORM_LABELS[winnerResult.platform].name}) venceu as eleições antecipadas com ${winnerResult.votePct}% dos votos${runnerUp ? `, à frente de ${runnerUp.name} (${runnerUp.votePct}%)` : ""}.` : `${winner.name} (${PLATFORM_LABELS[winnerResult.platform].name}) venceu com ${winnerResult.votePct}% dos votos${runnerUp ? `, à frente de ${runnerUp.name} (${runnerUp.votePct}%)` : ""}.`;
	const record = {
		id: `elec_${state.clock.year}_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		year: state.clock.year,
		kind,
		winnerId: winner.id,
		winnerName: winner.name,
		winnerPlatform: winnerResult.platform,
		turnoutPct,
		totalVoters: totalVotes,
		candidates: results,
		summary
	};
	gov.electionHistory = [record, ...gov.electionHistory ?? []].slice(0, 20);
	return {
		winner,
		record
	};
}
/** Moção de censura (destituição) contra o Presidente eleito. */
function runImpeachmentMotion(state, reason) {
	const gov = ensureGovernment(state);
	const formerId = state.juntaPresidentId;
	if (!formerId) return null;
	const former = state.residents.find((r) => r.id === formerId && r.alive && !r.emigrated);
	if (!former) return null;
	const adults = livingAdults(state);
	if (adults.length === 0) return null;
	const approval = gov.presidentApproval ?? 35;
	const bad = gov.presidentBadDecisions ?? 0;
	let votesToRemove = 0;
	let votesToKeep = 0;
	for (const r of adults) {
		if (r.id === former.id) {
			votesToKeep += 1;
			continue;
		}
		const friendship = r.relationships[former.id]?.friendship ?? 0;
		if ((50 - approval) * 1.15 + bad * 8 - friendship * .25 + (r.mood < 0 ? 10 : 0) + nextInt(state, -10, 10) >= 6) votesToRemove += 1;
		else votesToKeep += 1;
	}
	gov.lastImpeachmentTick = state.clock.totalTicks;
	const turnoutPct = clamp(78 + nextInt(state, 0, 18), 78, 96);
	if (votesToRemove > votesToKeep) {
		gov.impeachedIds = [former.id];
		state.juntaPresidentId = null;
		gov.presidentElectedYear = null;
		shiftMood(former, -16);
		addMemory(state, former, {
			type: "evento",
			summary: "Fui destituído(a) da Junta por moção de censura dos habitantes.",
			importance: 10,
			valence: -9,
			locationId: "praca"
		});
		const record = {
			id: `impeach_${state.clock.totalTicks}`,
			tick: state.clock.totalTicks,
			year: state.clock.year,
			kind: "mocao_censura",
			winnerId: null,
			winnerName: "Destituição aprovada",
			turnoutPct,
			totalVoters: votesToRemove + votesToKeep,
			candidates: [],
			summary: `${former.name} foi destituído(a) da Junta (${votesToRemove} para destituir × ${votesToKeep} para manter).${reason ? ` ${reason}` : ""}`,
			impeachedPresidentName: former.name,
			votesToRemove,
			votesToKeep
		};
		gov.electionHistory = [record, ...gov.electionHistory ?? []].slice(0, 20);
		addDiaryEntry(state, {
			category: "governo",
			title: `Destituição na Junta: ${former.firstName} afastado(a)`,
			text: `${record.summary} Foram convocadas eleições antecipadas de imediato.`,
			residentIds: [former.id],
			locationId: "praca",
			isMilestone: true
		});
		wallPost(state, former, `Aceito a decisão da aldeia: fui destituído(a) por ${votesToRemove}×${votesToKeep}. Desejo sucesso a quem se seguir.`);
		const early = runDemocraticElection(state, "eleicao_antecipada");
		if (early) {
			shiftMood(early.winner, 18);
			addMemory(state, early.winner, {
				type: "evento",
				summary: `Venci as eleições antecipadas em ${state.villageName}!`,
				importance: 10,
				valence: 9,
				locationId: "praca"
			});
			addDiaryEntry(state, {
				category: "evento",
				title: `Eleições antecipadas: ${early.winner.firstName} venceu`,
				text: early.record.summary,
				residentIds: [early.winner.id],
				locationId: "praca",
				isMilestone: true
			});
		}
		return record;
	}
	gov.presidentApproval = clamp(approval + 6, 5, 95);
	const record = {
		id: `impeach_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		year: state.clock.year,
		kind: "mocao_censura",
		winnerId: former.id,
		winnerName: former.name,
		turnoutPct,
		totalVoters: votesToRemove + votesToKeep,
		candidates: [],
		summary: `Moção de censura chumbada: ${former.name} mantém-se em funções (${votesToKeep} para manter × ${votesToRemove} para destituir).`,
		impeachedPresidentName: former.name,
		votesToRemove,
		votesToKeep
	};
	gov.electionHistory = [record, ...gov.electionHistory ?? []].slice(0, 20);
	addDiaryEntry(state, {
		category: "governo",
		title: `Moção de censura chumbada: ${former.firstName} continua`,
		text: record.summary,
		residentIds: [former.id],
		locationId: "praca"
	});
	return record;
}
/** Verifica diariamente se há descontentamento suficiente para moção de censura. */
function stepImpeachmentCheck(state, newDay) {
	if (!newDay) return;
	const gov = ensureGovernment(state);
	if (gov.autonomyMode === false) return;
	if (!state.juntaPresidentId) return;
	if (state.clock.totalTicks - (gov.lastImpeachmentTick ?? -9999) < 600) return;
	const approval = gov.presidentApproval ?? 60;
	const bad = gov.presidentBadDecisions ?? 0;
	if (approval <= 36 || bad >= 2 && approval <= 44) runImpeachmentMotion(state, `Aprovação popular em ${approval}% após ${bad} falha(s) avaliada(s).`);
}
// src/engine/events.ts
var liveService = (state, id) => state.services.find((sv) => sv.id === id && !sv.permanentlyClosed);
var biomeOf = (state) => state.villageProfile?.biome ?? state.config?.biome ?? "costa";
/**
* Um evento só pode acontecer se aquilo de que fala já existir na aldeia:
* sem autocarro não há greve do autocarro, sem pesca/costa não há peixe
* escasso nem agitação marítima, sem padaria/café/gráfica/luz não há
* avaria. (Silvio, 23 dez: «apareceu uma greve no autocarro de Gaia e o
* autocarro de Gaia ainda nem sequer existe».)
*/
function eventPossible(state, type) {
	switch (type) {
		case "greve_autocarro": return Boolean(liveService(state, "srv_autocarro"));
		case "peixe_escasso": return biomeOf(state) === "costa" && Boolean(liveService(state, "srv_pesca"));
		case "temporal_maritimo": return biomeOf(state) === "costa";
		case "turistas_verao": return biomeOf(state) === "costa" && state.config.touristsEnabled !== false;
		case "avaria": return state.services.some((sv) => !sv.permanentlyClosed && [
			"padaria",
			"oficina_grafica",
			"cafe",
			"luz"
		].includes(sv.type));
		case "eleicoes_junta": return state.residents.some((r) => r.alive && !r.emigrated && r.age >= 25);
		default: return true;
	}
}
/** Atualiza eventos ativos e sorteia novos eventos emergentes diariamente */
function stepEvents(state, newDay) {
	state.activeEvents = state.activeEvents.filter((ev) => eventPossible(state, ev.type));
	const expired = [];
	state.activeEvents = state.activeEvents.filter((ev) => {
		ev.remainingTicks -= 1;
		if (ev.remainingTicks <= 0) {
			expired.push(ev);
			return false;
		}
		return true;
	});
	for (const ev of expired) addDiaryEntry(state, {
		category: "evento",
		title: `Fim de "${ev.title}"`,
		text: `O acontecimento "${ev.title}" chegou ao fim e a rotina regressou a ${state.villageName}.`
	});
	if (!newDay) return;
	ensureGovernment(state);
	if (electionDue(state) && !state.activeEvents.some((e) => e.type === "eleicoes_junta")) {
		if (triggerEvent(state, "eleicoes_junta")) return;
	}
	if (state.activeEvents.length >= 2) return;
	if (!chance(state, .11)) return;
	const isSummer = state.clock.season === "verao";
	const isWinter = state.clock.season === "inverno";
	const possible = [
		{
			item: "festa",
			weight: 16
		},
		{
			item: "avaria",
			weight: 16
		},
		{
			item: "greve_autocarro",
			weight: 13
		},
		{
			item: "peixe_escasso",
			weight: 16
		},
		{
			item: "surto_doenca",
			weight: isWinter ? 24 : 8
		},
		{
			item: "turistas_verao",
			weight: isSummer ? 36 : 2
		},
		{
			item: "temporal_maritimo",
			weight: isWinter ? 18 : 6
		}
	].filter((c) => eventPossible(state, c.item));
	if (!possible.length) return;
	const chosen = weightedPick(state, possible);
	if (state.activeEvents.some((e) => e.type === chosen)) return;
	triggerEvent(state, chosen);
}
/** Dispara um evento emergente concreto com efeitos no mundo */
function triggerEvent(state, type) {
	if (!eventPossible(state, type)) return null;
	state.counters.event += 1;
	const id = `evt_${state.counters.event}`;
	const startTick = state.clock.totalTicks;
	let ev;
	switch (type) {
		case "festa": {
			const postponed = state.weather.isSevereStorm;
			ev = {
				id,
				type,
				title: postponed ? "Festa na Praça adiada" : "Festa Popular na Praça",
				description: postponed ? "O temporal obrigou a adiar os festejos para quando o mar acalmar." : "Música popular, sardinha assada e arraial na Praça da Aldeia.",
				startTick,
				durationTicks: nextInt(state, 18, 36),
				remainingTicks: 24
			};
			if (!postponed) {
				for (const r of state.residents) if (r.alive && !r.emigrated) shiftMood(r, 12);
			}
			break;
		}
		case "avaria": {
			const target = pickOne(state, state.services.filter((s) => !s.permanentlyClosed && [
				"padaria",
				"oficina_grafica",
				"cafe",
				"luz"
			].includes(s.type)));
			ev = {
				id,
				type,
				title: `Avaria em ${target.name}`,
				description: `Uma avaria obrigou ${target.name} a parar para reparação.`,
				startTick,
				durationTicks: nextInt(state, 12, 24),
				remainingTicks: 18,
				affectedServiceId: target.id
			};
			break;
		}
		case "greve_autocarro": {
			const bus = liveService(state, "srv_autocarro");
			const mercado = liveService(state, "srv_mercado");
			ev = {
				id,
				type,
				title: `Greve do ${bus.name.toLowerCase()}`,
				description: mercado ? `A ligação está suspensa e o abastecimento de ${mercado.name} abranda.` : "A ligação está suspensa e quem precisa de sair da aldeia fica a pé.",
				startTick,
				durationTicks: nextInt(state, 18, 36),
				remainingTicks: 24,
				affectedServiceId: "srv_autocarro"
			};
			break;
		}
		case "peixe_escasso":
			ev = {
				id,
				type,
				title: "Peixe escasso na costa",
				description: `As correntes atlânticas afastaram os cardumes de ${state.villageName}; a pesca rende menos.`,
				startTick,
				durationTicks: nextInt(state, 48, 96),
				remainingTicks: 72,
				affectedServiceId: "srv_pesca"
			};
			break;
		case "turistas_verao": {
			const cafe = liveService(state, "srv_cafe");
			ev = {
				id,
				type,
				title: "Onda de turistas na praia",
				description: cafe ? `Veraneantes enchem o areal e ${cafe.name}, trazendo receita extra à aldeia.` : "Veraneantes enchem o areal, trazendo receita extra à aldeia.",
				startTick,
				durationTicks: nextInt(state, 48, 96),
				remainingTicks: 72
			};
			break;
		}
		case "surto_doenca": {
			ev = {
				id,
				type,
				title: "Surto sazonal de gripe",
				description: liveService(state, "srv_saude") ? `Vários moradores apresentaram sintomas e ${liveService(state, "srv_saude").name} está mais movimentado.` : "Vários moradores apresentaram sintomas e tratam-se em casa, sem posto de saúde na aldeia.",
				startTick,
				durationTicks: nextInt(state, 36, 72),
				remainingTicks: 48
			};
			const healthy = state.residents.filter((r) => r.alive && !r.emigrated && !r.isSick && r.lifeStage !== "bebe");
			const count = Math.min(2, healthy.length);
			for (let i = 0; i < count; i++) {
				const victim = pickOne(state, healthy);
				victim.isSick = true;
				victim.sicknessSeverity = nextInt(state, 1, 3);
				victim.sicknessTicksLeft = nextInt(state, 24, 54);
			}
			break;
		}
		case "temporal_maritimo":
			ev = {
				id,
				type,
				title: `Agitação marítima em ${state.villageName}`,
				description: liveService(state, "srv_pesca") ? "Ondas altas no passeio marítimo impedem a saída dos barcos de pesca." : "Ondas altas no passeio marítimo e vento forte junto à costa.",
				startTick,
				durationTicks: 18,
				remainingTicks: 18,
				affectedServiceId: liveService(state, "srv_pesca")?.id
			};
			state.weather.condition = "temporal";
			state.weather.rainIntensity = .92;
			state.weather.windKmh = Math.max(state.weather.windKmh, 48);
			state.weather.isSevereStorm = true;
			state.weather.durationLeft = 8;
			break;
		case "eleicoes_junta": {
			const outcome = runDemocraticElection(state, "eleicao");
			if (!outcome) return null;
			const { winner, record } = outcome;
			ev = {
				id,
				type,
				title: `Eleições para a Junta: ${winner.firstName} venceu`,
				description: `${record.summary} Participação eleitoral: ${record.turnoutPct}% (${record.totalVoters} eleitores).`,
				startTick,
				durationTicks: 36,
				remainingTicks: 36,
				electedPresidentId: winner.id
			};
			shiftMood(winner, 20);
			addMemory(state, winner, {
				type: "evento",
				summary: `Fui eleito(a) Presidente da Junta de Freguesia de ${state.villageName}!`,
				importance: 10,
				valence: 10,
				locationId: "praca"
			});
			break;
		}
		default: return null;
	}
	state.activeEvents.push(ev);
	addDiaryEntry(state, {
		category: "evento",
		title: ev.title,
		text: ev.description,
		residentIds: ev.electedPresidentId ? [ev.electedPresidentId] : [],
		locationId: "praca",
		isMilestone: type === "eleicoes_junta"
	});
	return ev;
}
// src/engine/weather.ts
var WEATHER_LABELS = {
	sol: "Sol",
	nublado: "Nublado",
	chuva: "Chuva",
	temporal: "Temporal",
	nevoeiro: "Nevoeiro marítimo",
	onda_calor: "Onda de calor",
	onda_frio: "Onda de frio"
};
var SEASON_TEMP_RANGE = {
	primavera: {
		min: 11,
		max: 21
	},
	verao: {
		min: 16,
		max: 28
	},
	outono: {
		min: 12,
		max: 21
	},
	inverno: {
		min: 7,
		max: 14
	}
};
var SEASON_WEATHER_WEIGHTS = {
	primavera: [
		{
			item: "sol",
			weight: 38
		},
		{
			item: "nublado",
			weight: 28
		},
		{
			item: "chuva",
			weight: 18
		},
		{
			item: "nevoeiro",
			weight: 12
		},
		{
			item: "temporal",
			weight: 4
		}
	],
	verao: [
		{
			item: "sol",
			weight: 56
		},
		{
			item: "nublado",
			weight: 14
		},
		{
			item: "nevoeiro",
			weight: 14
		},
		{
			item: "onda_calor",
			weight: 10
		},
		{
			item: "chuva",
			weight: 5
		},
		{
			item: "temporal",
			weight: 1
		}
	],
	outono: [
		{
			item: "nublado",
			weight: 30
		},
		{
			item: "sol",
			weight: 24
		},
		{
			item: "chuva",
			weight: 24
		},
		{
			item: "nevoeiro",
			weight: 12
		},
		{
			item: "temporal",
			weight: 10
		}
	],
	inverno: [
		{
			item: "chuva",
			weight: 30
		},
		{
			item: "nublado",
			weight: 28
		},
		{
			item: "sol",
			weight: 16
		},
		{
			item: "temporal",
			weight: 12
		},
		{
			item: "onda_frio",
			weight: 9
		},
		{
			item: "nevoeiro",
			weight: 5
		}
	]
};
/** Calcula os modificadores derivados da condição e temperatura */
function computeWeatherModifiers(condition, temperature, windKmh) {
	let beachPenalty = 0;
	let cafeBonus = 0;
	let fishingMultiplier = 1;
	let illnessRiskMultiplier = 1;
	let moodDelta = 0;
	let isSevereStorm = false;
	switch (condition) {
		case "sol":
			beachPenalty = temperature >= 20 ? -25 : -10;
			cafeBonus = temperature >= 24 ? 10 : 5;
			fishingMultiplier = 1.15;
			illnessRiskMultiplier = .85;
			moodDelta = 1.4;
			break;
		case "nublado":
			beachPenalty = 10;
			cafeBonus = 8;
			fishingMultiplier = 1;
			illnessRiskMultiplier = 1;
			moodDelta = -.2;
			break;
		case "nevoeiro":
			beachPenalty = 22;
			cafeBonus = 14;
			fishingMultiplier = .72;
			illnessRiskMultiplier = 1.15;
			moodDelta = -.6;
			break;
		case "chuva":
			beachPenalty = 55;
			cafeBonus = 28;
			fishingMultiplier = .55;
			illnessRiskMultiplier = 1.35;
			moodDelta = -1.2;
			break;
		case "temporal":
			beachPenalty = 90;
			cafeBonus = 36;
			fishingMultiplier = .15;
			illnessRiskMultiplier = 1.8;
			moodDelta = -2.6;
			isSevereStorm = true;
			break;
		case "onda_calor":
			beachPenalty = -18;
			cafeBonus = 15;
			fishingMultiplier = .9;
			illnessRiskMultiplier = 1.4;
			moodDelta = -.4;
			break;
		case "onda_frio":
			beachPenalty = 65;
			cafeBonus = 30;
			fishingMultiplier = .65;
			illnessRiskMultiplier = 1.75;
			moodDelta = -1.5;
	}
	if (windKmh > 40) {
		beachPenalty += 18;
		fishingMultiplier *= .6;
	}
	return {
		beachPenalty,
		cafeBonus,
		fishingMultiplier: clamp(fishingMultiplier, .1, 1.3),
		illnessRiskMultiplier,
		moodDelta,
		isSevereStorm
	};
}
var BIOME_CLIMATE_MODIFIERS = {
	costa: {
		tempOffset: 0,
		windMultiplier: 1.15,
		weights: {
			nevoeiro: 1.4,
			sol: 1.1
		}
	},
	montanha: {
		tempOffset: -5,
		windMultiplier: 1.25,
		weights: {
			onda_frio: 2.2,
			chuva: 1.35,
			temporal: 1.5,
			onda_calor: .25
		}
	},
	planicie: {
		tempOffset: 2,
		windMultiplier: .95,
		weights: {
			sol: 1.25,
			onda_calor: 1.7,
			nevoeiro: .45
		}
	},
	floresta: {
		tempOffset: -1.5,
		windMultiplier: .7,
		weights: {
			chuva: 1.35,
			nevoeiro: 1.45,
			onda_calor: .4
		}
	}
};
function weightsForBiomeAndSeason(biome, season) {
	const mods = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa;
	return SEASON_WEATHER_WEIGHTS[season].map((entry) => ({
		item: entry.item,
		weight: Math.max(.5, entry.weight * (mods.weights[entry.item] ?? 1))
	}));
}
function computeTemperature(season, hour, condition, jitter, biome = "costa") {
	const range = SEASON_TEMP_RANGE[season];
	const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa;
	const curve = Math.sin((hour - 9) / 24 * Math.PI * 2) * .5 + .5;
	let temp = range.min + (range.max - range.min) * curve + jitter + biomeMod.tempOffset;
	if (condition === "onda_calor") temp += 9;
	if (condition === "onda_frio") temp -= 6;
	if (condition === "chuva") temp -= 2;
	if (condition === "temporal") temp -= 3.5;
	if (condition === "sol") temp += 1.5;
	if (condition === "nevoeiro") temp -= 1.5;
	return Math.round(clamp(temp, -4, 42) * 10) / 10;
}
function conditionMetrics(state, condition) {
	switch (condition) {
		case "sol": return {
			windKmh: nextInt(state, 5, 18),
			rainIntensity: 0,
			fogIntensity: 0
		};
		case "nublado": return {
			windKmh: nextInt(state, 10, 26),
			rainIntensity: 0,
			fogIntensity: .08
		};
		case "nevoeiro": return {
			windKmh: nextInt(state, 4, 14),
			rainIntensity: .05,
			fogIntensity: .72
		};
		case "chuva": return {
			windKmh: nextInt(state, 16, 34),
			rainIntensity: .55 + nextFloat(state) * .25,
			fogIntensity: .2
		};
		case "temporal": return {
			windKmh: nextInt(state, 42, 72),
			rainIntensity: .9 + nextFloat(state) * .1,
			fogIntensity: .35
		};
		case "onda_calor": return {
			windKmh: nextInt(state, 3, 12),
			rainIntensity: 0,
			fogIntensity: 0
		};
		case "onda_frio": return {
			windKmh: nextInt(state, 14, 28),
			rainIntensity: 0,
			fogIntensity: .12
		};
	}
}
/** Cria o estado meteorológico inicial */
function createInitialWeather(clock, biome = "costa") {
	const condition = clock.season === "inverno" ? "nublado" : "sol";
	const temperature = computeTemperature(clock.season, clock.hour, condition, .5, biome);
	const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa;
	const windKmh = Math.round(12 * biomeMod.windMultiplier);
	return {
		condition,
		temperature,
		windKmh,
		rainIntensity: 0,
		fogIntensity: condition === "nublado" ? .06 : 0,
		durationLeft: 9,
		source: "simulado",
		lastFetchedMs: null,
		realSunriseHour: null,
		realSunsetHour: null,
		...computeWeatherModifiers(condition, temperature, windKmh)
	};
}
/** Atualiza o tempo dinamicamente em cada tick horário de acordo com o bioma e a estação. */
function stepWeather(state) {
	const weather = state.weather;
	const prevCondition = weather.condition;
	const biome = state.villageProfile?.biome ?? state.config.biome ?? "costa";
	const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa;
	weather.source = "simulado";
	weather.lastFetchedMs = null;
	weather.durationLeft -= 1;
	let changed = false;
	if (weather.durationLeft <= 0) {
		const nextCond = weightedPick(state, weightsForBiomeAndSeason(biome, state.clock.season));
		weather.condition = nextCond;
		weather.durationLeft = nextCond === "temporal" ? nextInt(state, 4, 8) : nextCond === "onda_calor" || nextCond === "onda_frio" ? nextInt(state, 14, 30) : nextInt(state, 6, 16);
		const metrics = conditionMetrics(state, nextCond);
		const targetWind = Math.round(metrics.windKmh * biomeMod.windMultiplier);
		weather.windKmh = clamp(Math.round(weather.windKmh * .4 + targetWind * .6), 2, 85);
		weather.rainIntensity = metrics.rainIntensity;
		weather.fogIntensity = metrics.fogIntensity;
		changed = nextCond !== prevCondition;
	} else weather.windKmh = clamp(weather.windKmh + nextInt(state, -2, 2), 2, 85);
	const jitter = (nextFloat(state) - .5) * 1.4;
	const targetTemp = computeTemperature(state.clock.season, state.clock.hour, weather.condition, jitter, biome);
	weather.temperature = Math.round((weather.temperature * .72 + targetTemp * .28) * 10) / 10;
	const mods = computeWeatherModifiers(weather.condition, weather.temperature, weather.windKmh);
	weather.beachPenalty = mods.beachPenalty;
	weather.cafeBonus = mods.cafeBonus;
	weather.fishingMultiplier = mods.fishingMultiplier;
	weather.illnessRiskMultiplier = mods.illnessRiskMultiplier;
	weather.moodDelta = mods.moodDelta;
	weather.isSevereStorm = mods.isSevereStorm;
	return {
		changed,
		condition: weather.condition
	};
}
// src/engine/summaries.ts
/** Gera o resumo automático para o dia que acabou de terminar */
function generateDailySummary(state, year, month, day) {
	const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
	const existing = state.dailySummaries.find((s) => s.dateKey === dateKey);
	if (existing) return existing;
	const entries = state.diary.filter((d) => d.year === year && d.month === month && d.day === day);
	const births = entries.filter((d) => d.category === "nascimento" && d.title.startsWith("Nascimento")).length;
	const deaths = entries.filter((d) => d.category === "morte").length;
	const marriages = entries.filter((d) => d.category === "casamento").length;
	const arrivals = entries.filter((d) => d.category === "visitante" && /chegou|chegaram|circo chegou/i.test(d.title)).length;
	const departures = entries.filter((d) => d.category === "visitante" && /partiu/i.test(d.title)).length;
	const stayed = entries.filter((d) => d.category === "visitante" && /ficou para sempre/i.test(d.title)).length;
	const conversations = entries.filter((d) => d.category === "conversa").length;
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const sick = living.filter((r) => r.isSick).length;
	const visitorsNow = state.visitors?.length ?? 0;
	const cashCirculation = Math.round(state.todayCashCirculation);
	const openServices = state.services.filter((sv) => !sv.permanentlyClosed).length;
	const notable = entries.filter((d) => d.isMilestone || d.category === "evento" || d.category === "relacao" || d.category === "destino" || d.category === "governo" || d.category === "economia" || d.category === "visitante").slice(0, 5).map((d) => d.title);
	const holidayEntry = entries.find((d) => d.category === "evento" && d.title.startsWith("Hoje celebra-se "));
	const holiday = holidayEntry ? holidayEntry.title.replace("Hoje celebra-se ", "") : null;
	const weatherPlace = state.config.weatherLocation?.name ?? state.villageName;
	const weatherSummary = `${WEATHER_LABELS[state.weather.condition]}, ${Math.round(state.weather.temperature)}°C, vento ${Math.round(state.weather.windKmh)} km/h (${state.weather.source === "open-meteo" ? `tempo real de ${weatherPlace}, ajustado à estação` : "simulado"})`;
	let headline = `Dia tranquilo em ${state.villageName}`;
	if (deaths > 0) headline = entries.find((d) => d.category === "morte")?.title ?? headline;
	else if (births > 0) headline = entries.find((d) => d.category === "nascimento" && d.title.startsWith("Nascimento"))?.title ?? headline;
	else if (marriages > 0) headline = entries.find((d) => d.category === "casamento")?.title ?? headline;
	else if (stayed > 0) headline = entries.find((d) => /ficou para sempre/i.test(d.title))?.title ?? headline;
	else if (holiday) headline = `Celebração de ${holiday}`;
	else if (notable[0]) headline = notable[0];
	const parts = [];
	if (births > 0) parts.push(`${births} ${births === 1 ? "nascimento" : "nascimentos"}`);
	if (marriages > 0) parts.push(`${marriages} ${marriages === 1 ? "casamento" : "casamentos"}`);
	if (deaths > 0) parts.push(`${deaths} ${deaths === 1 ? "despedida" : "despedidas"}`);
	if (arrivals > 0) parts.push(`${arrivals} ${arrivals === 1 ? "chegada de visitante" : "chegadas de visitantes"}`);
	if (departures > 0) parts.push(`${departures} ${departures === 1 ? "partida" : "partidas"}`);
	if (stayed > 0) parts.push(`${stayed} ${stayed === 1 ? "novo residente" : "novos residentes"}`);
	const statsLine = `${living.length} residentes` + (visitorsNow > 0 ? ` e ${visitorsNow} ${visitorsNow === 1 ? "visitante" : "visitantes"} na aldeia` : "") + ` · ${openServices} ${openServices === 1 ? "serviço em funcionamento" : "serviços em funcionamento"}` + (cashCirculation > 0 ? ` · ${eur(cashCirculation)} circularam nos serviços` : "") + (sick > 0 ? ` · ${sick} ${sick === 1 ? "doente" : "doentes"}` : "") + (conversations > 0 ? ` · ${conversations} ${conversations === 1 ? "conversa registada" : "conversas registadas"}` : "");
	const narrative = (parts.length > 0 ? `Marcado por ${parts.join(", ")}. ` : "") + `${statsLine}. Tempo: ${weatherSummary}. ` + (notable.length > 0 ? `Destaques: ${notable.join(" · ")}.` : `A rotina seguiu serena${state.locations.some((l) => l.id === "praia") ? " entre o mar" : ""}${state.services.some((sv) => sv.id === "srv_cafe" && !sv.permanentlyClosed) ? ", o café" : ""} e a praça.`);
	state.counters.summary += 1;
	const summary = {
		id: `sum_${state.counters.summary}`,
		dateKey,
		year,
		month,
		day,
		headline,
		narrative,
		weatherSummary,
		holiday,
		births,
		deaths,
		marriages,
		notableEvents: notable
	};
	state.dailySummaries.unshift(summary);
	if (state.dailySummaries.length > 120) state.dailySummaries = state.dailySummaries.slice(0, 120);
	return summary;
}
/** Publica uma edição semanal da Gazeta da aldeia (todos os domingos) */
function generateWeeklyNewspaper(state) {
	const { clock } = state;
	const minTick = Math.max(0, clock.totalTicks - 168);
	const weekEntries = state.diary.filter((d) => d.tick >= minTick);
	const highlights = weekEntries.filter((d) => d.isMilestone || d.category === "relacao" || d.category === "evento" || d.category === "destino" || d.category === "governo" || d.category === "economia" || d.category === "visitante").slice(0, 6).map((d) => `${d.title} (${generationLabelForDate(state, d.year, d.month, d.day)})`);
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const avgWealth = living.length > 0 ? Math.round(living.reduce((a, r) => a + r.money, 0) / living.length) : 0;
	const openCount = state.services.filter((s) => !s.permanentlyClosed).length;
	const milestone = weekEntries.find((d) => d.isMilestone);
	state.counters.newspaper += 1;
	const edition = {
		id: `news_${state.counters.newspaper}`,
		editionNumber: state.counters.newspaper,
		year: clock.year,
		month: clock.month,
		day: clock.day,
		dateRange: `Semana até ${generationForTicks(clock.totalTicks).label} · ${String(clock.day).padStart(2, "0")}/${String(clock.month).padStart(2, "0")}/${clock.year}`,
		villageName: state.villageName,
		leadHeadline: milestone ? milestone.title : `A vida segue firme em ${state.villageName}`,
		leadBody: milestone ? milestone.text : `Com ${living.length} ${demonymOf(state)} ativos e ${openCount} serviços em funcionamento, a comunidade manteve o pulso${openCount > 0 ? " entre os serviços locais e" : " com"} o convívio na praça${state.services.some((sv) => sv.type === "pesca" && !sv.permanentlyClosed) ? " e o trabalho do mar" : ""}.`,
		highlights: highlights.length > 0 ? highlights : [openCount > 0 ? "Semana sem sobressaltos: serviços a funcionar e bom ambiente na praça." : "Semana sem sobressaltos: os colonos a tratar da terra e da praça."],
		weatherNote: `Tempo em ${state.villageName}: ${WEATHER_LABELS[state.weather.condition]}, cerca de ${Math.round(state.weather.temperature)}°C e vento de ${Math.round(state.weather.windKmh)} km/h${state.weather.source === "open-meteo" ? ` (tempo real de ${state.config.weatherLocation?.name ?? state.villageName}, ajustado à estação simulada)` : ""}.`,
		economyNote: `Riqueza média por ${demonymOf(state).replace(/s$/, "")}: ${eur(avgWealth)} · Serviços existentes: ${openCount} · Visitantes na aldeia: ${state.visitors?.length ?? 0}` + (state.government ? ` · Imposto local: ${Math.round((state.government.taxRate ?? .08) * 100)}%${state.government.lastTaxReport ? ` (última cobrança: ${eur(state.government.lastTaxReport.total)}, ${state.government.lastTaxReport.exempt} isentos)` : ""} · Orçamento da Junta: ${eur(state.government.budget)} · Satisfação fiscal: ${state.government.taxSatisfaction ?? "—"}%.` : ".")
	};
	state.newspapers.unshift(edition);
	if (state.newspapers.length > 60) state.newspapers = state.newspapers.slice(0, 60);
	return edition;
}
// src/engine/randomResidents.ts
var RANDOM_NAMES_M = [
	"Afonso",
	"Álvaro",
	"André",
	"Artur",
	"Baltazar",
	"Bernardo",
	"Bruno",
	"Caetano",
	"Camilo",
	"Daniel",
	"Dinis",
	"Diogo",
	"Eduardo",
	"Elias",
	"Filipe",
	"Francisco",
	"Gabriel",
	"Gaspar",
	"Gonçalo",
	"Guilherme",
	"Henrique",
	"Hugo",
	"Inácio",
	"João",
	"Joaquim",
	"Jorge",
	"José",
	"Leandro",
	"Leonardo",
	"Lourenço",
	"Luís",
	"Manuel",
	"Marco",
	"Martim",
	"Matias",
	"Miguel",
	"Nuno",
	"Paulo",
	"Pedro",
	"Rafael",
	"Ricardo",
	"Rodrigo",
	"Rogério",
	"Salvador",
	"Samuel",
	"Sebastião",
	"Sérgio",
	"Simão",
	"Tiago",
	"Tomás",
	"Valentim",
	"Vasco",
	"Vicente",
	"Vítor"
];
var RANDOM_NAMES_F = [
	"Adelaide",
	"Alice",
	"Amélia",
	"Ana",
	"Beatriz",
	"Benedita",
	"Camila",
	"Carla",
	"Carolina",
	"Catarina",
	"Cecília",
	"Clara",
	"Constança",
	"Cristina",
	"Daniela",
	"Diana",
	"Eduarda",
	"Elisa",
	"Emília",
	"Eva",
	"Fernanda",
	"Filipa",
	"Francisca",
	"Gabriela",
	"Graça",
	"Helena",
	"Inês",
	"Isabel",
	"Joana",
	"Josefa",
	"Júlia",
	"Laura",
	"Leonor",
	"Lídia",
	"Lúcia",
	"Luísa",
	"Madalena",
	"Mafalda",
	"Manuela",
	"Margarida",
	"Maria",
	"Mariana",
	"Marta",
	"Matilde",
	"Natália",
	"Olívia",
	"Patrícia",
	"Paula",
	"Raquel",
	"Rita",
	"Rosa",
	"Sara",
	"Sofia",
	"Teresa",
	"Vera"
];
var RANDOM_TEMPERAMENTS = [
	"calmo",
	"alegre",
	"sociavel",
	"reservado",
	"impulsivo",
	"melancolico"
];
// src/engine/founding.ts
var SURNAMES = [
	"Almeida",
	"Barbosa",
	"Cardoso",
	"Costa",
	"Dias",
	"Freitas",
	"Gomes",
	"Lopes",
	"Marques",
	"Martins",
	"Moreira",
	"Nogueira",
	"Pinto",
	"Ribeiro",
	"Rocha",
	"Santos",
	"Silva",
	"Teixeira",
	"Vieira"
];
var ARRIVAL_GAP_TICKS = 168;
var EARLY_ARRIVAL_GAPS = [
	48,
	72,
	96
];
function arrivalGapTicks(arrivalsSoFar) {
	return EARLY_ARRIVAL_GAPS[arrivalsSoFar] ?? ARRIVAL_GAP_TICKS;
}
var TARGET_POPULATION = 18;
function isFoundingVillage(state) {
	return Boolean(state.villageProfile?.founding);
}
function unusedName(state, gender) {
	const used = new Set(state.residents.map((r) => r.firstName));
	const pool = (gender === "F" ? RANDOM_NAMES_F : RANDOM_NAMES_M).filter((n) => !used.has(n));
	return pickOne(state, pool.length ? [...pool] : [...gender === "F" ? RANDOM_NAMES_F : RANDOM_NAMES_M]);
}
function houseWithRoom(state, needed) {
	return state.locations.filter((l) => l.type === "casa").sort((a, b) => (a.residentIds?.length ?? 0) - (b.residentIds?.length ?? 0)).find((h) => (h.residentIds?.length ?? 0) + needed <= h.capacity);
}
function arriveCouple(state, withChild) {
	const home = houseWithRoom(state, withChild ? 3 : 2);
	if (!home) return false;
	const surname = pickOne(state, SURNAMES);
	const familyKey = `colonos|${surname}|${state.clock.totalTicks}`;
	const origin = originFor(state, familyKey);
	const transport = transportFor(state, familyKey);
	const reason = reasonFor(state, familyKey);
	const mk = (gender, age, profession) => addCustomResident(state, {
		firstName: unusedName(state, gender),
		lastName: surname,
		gender,
		age,
		profession,
		homeId: home.id,
		workplaceServiceId: null,
		temperament: pickOne(state, RANDOM_TEMPERAMENTS),
		lifeGoal: `Ajudar ${state.villageName} a crescer desde o início`,
		arrival: {
			kind: "colono",
			origin,
			transport,
			reason
		},
		suppressArrivalDiary: true
	});
	const a = mk("M", 26 + Math.floor(Math.abs(state.rngState) % 14), "Colono");
	const b = mk("F", 25 + Math.floor(Math.abs(state.rngState >> 3) % 14), "Colona");
	a.partnerId = b.id;
	b.partnerId = a.id;
	a.isMarried = true;
	b.isMarried = true;
	a.money = 900;
	b.money = 900;
	a.arrival.companionNames = [b.name];
	b.arrival.companionNames = [a.name];
	let child;
	if (withChild) {
		child = mk(pickOne(state, ["F", "M"]), 7, "Estudante");
		child.parentIds = [a.id, b.id];
		a.childIds.push(child.id);
		b.childIds.push(child.id);
		child.money = 20;
		child.arrival.reason = "veio com os pais, ainda criança";
		child.arrival.companionNames = [a.name, b.name];
		a.arrival.companionNames.push(child.name);
		b.arrival.companionNames.push(child.name);
	}
	addDiaryEntry(state, {
		category: "evolucao",
		title: child ? `Novos colonos: ${a.firstName}, ${b.firstName} e ${child.firstName} ${surname}` : `Novos colonos: ${a.firstName} e ${b.firstName} ${surname}`,
		text: `${a.name} e ${b.name}${child ? ` chegaram de fora com ${child.gender === "F" ? "a filha" : "o filho"} ${child.firstName} (7 anos),` : ""} vindos de ${origin}, ${transport} — ${reason}. Instalaram-se em ${home.name}; agora são ${state.residents.filter((r) => r.alive && !r.emigrated).length} habitantes.`,
		residentIds: [
			a.id,
			b.id,
			...child ? [child.id] : []
		],
		locationId: home.id,
		isMilestone: true
	});
	return true;
}
/** Serviços mínimos dos primeiros colonos: água, luz e saúde. */
function foundingInfrastructure(state) {
	const has = (id) => state.services.some((s) => s.id === id && !s.permanentlyClosed);
	const infra = {
		water: has("srv_agua"),
		power: has("srv_luz"),
		health: has("srv_saude")
	};
	return {
		...infra,
		missing: [
			...!infra.water ? ["água"] : [],
			...!infra.power ? ["luz"] : [],
			...!infra.health ? ["saúde"] : []
		]
	};
}
/** Primeiros dias vivos: crónica diária do arranque (diário + mural),
*  para se ver a aldeia a mexer mesmo antes de haver serviços. */
function earlyFoundingEvent(state, infra) {
	const founding = state.villageProfile?.founding;
	if (!founding) return;
	const pop = state.residents.filter((r) => r.alive && !r.emigrated).length;
	if (pop >= 12 || !infra.missing.length) return;
	const n = founding.earlyEvents ?? 0;
	if (n >= 6) return;
	founding.earlyEvents = n + 1;
	const first = state.residents.find((r) => r.alive && !r.emigrated && r.age >= 18);
	const [title, text] = [
		["Primeiro conselho na praça", `Os colonos reuniram-se na praça e traçaram o plano de ${state.villageName}: primeiro água, depois luz, depois saúde — só então mercado e padaria. Os pedidos vão à Junta um a um, em dias seguidos.`],
		[!infra.water ? "Acarretar água à mão" : "Água a correr nas casas", !infra.water ? "Sem rede de água, o dia começa a acarretar baldes. É o incómodo que mais pesa — e o primeiro pedido à Junta." : "Com a rede de água aprovada, as casas já têm água canalizada e a fonte da praça voltou a correr."],
		[!infra.power ? "Noites à luz de velas" : "Primeiras luzes acesas", !infra.power ? "Ao cair da noite a aldeia apaga-se: velas nas janelas e ruas às escuras. A eletricidade é o próximo serviço mínimo." : "As primeiras luzes acenderam nas casas e nos candeeiros da praça — a aldeia já se vê ao longe."],
		[!infra.health ? "Sem posto de saúde" : "Posto de saúde aberto", !infra.health ? "Qualquer febre obriga a sair da aldeia. Os colonos querem o posto de saúde antes de pensar em comércio." : "Com o posto de saúde aberto, os três serviços mínimos estão completos: água, luz e saúde."],
		["Terreno marcado para crescer", `Os colonos marcaram no terreno onde podem nascer as próximas casas e serviços de ${state.villageName}. Cada edifício novo nasce de um pedido à Junta.`],
		["A aldeia ganha ritmo", `Já são ${pop} habitantes e a praça é o centro do dia: conversa, trabalho da terra e planos para o próximo serviço.`]
	][n];
	addDiaryEntry(state, {
		category: "evolucao",
		title,
		text,
		residentIds: first ? [first.id] : [],
		locationId: "praca"
	});
	if (first) {
		state.wallPosts ??= [];
		state.wallPosts.unshift({
			id: `wall_founding_${state.clock.totalTicks}_${first.id}`,
			tick: state.clock.totalTicks,
			residentId: first.id,
			residentName: first.name,
			text: `${title} — ${text}`,
			mood: Math.round(first.mood),
			likes: 2,
			comments: []
		});
		state.wallPosts = state.wallPosts.slice(0, 60);
	}
}
function stepFounding(state, newDay) {
	const founding = state.villageProfile?.founding;
	if (!founding || !newDay) return;
	const infra = foundingInfrastructure(state);
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		if (!infra.water) r.needs.saude = Math.max(0, r.needs.saude - 1.5);
		if (!infra.power) r.needs.energia = Math.max(0, r.needs.energia - 2);
		if (!infra.health) r.needs.saude = Math.max(0, r.needs.saude - (r.isSick ? 2 : .8));
		if (infra.missing.length) r.mood = Math.max(-100, r.mood - infra.missing.length * .7);
	}
	const subsistence = 16 - (!infra.water ? 3 : 0) - (!infra.power ? 3 : 0);
	for (const r of state.residents) if (r.alive && !r.emigrated && r.age >= 18 && !r.workplaceServiceId) {
		r.money = Math.round((r.money + subsistence) * 100) / 100;
		r.needs.proposito = Math.min(100, r.needs.proposito + 4);
	}
	earlyFoundingEvent(state, infra);
	if (state.residents.filter((r) => r.alive && !r.emigrated).length >= TARGET_POPULATION) return;
	if (founding.arrivals < EARLY_ARRIVAL_GAPS.length) founding.nextArrivalTick = Math.min(founding.nextArrivalTick, state.clock.totalTicks + 48);
	if (state.clock.totalTicks < founding.nextArrivalTick) return;
	if (arriveCouple(state, founding.arrivals === 2)) {
		founding.arrivals += 1;
		founding.nextArrivalTick = state.clock.totalTicks + arrivalGapTicks(founding.arrivals);
	} else founding.nextArrivalTick = state.clock.totalTicks + 24;
}
/** Serviço essencial em falta segundo a necessidade atual, ou null. */
function foundingNeed(state) {
	if (!isFoundingVillage(state)) return null;
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const pop = living.length;
	const has = (id) => state.services.some((s) => s.id === id && !s.permanentlyClosed);
	const children = living.filter((r) => r.age >= 6 && r.age <= 12).length;
	const sick = living.filter((r) => r.isSick).length;
	const avgHunger = pop ? living.reduce((a, r) => a + r.needs.fome, 0) / pop : 100;
	if (!has("srv_agua")) return {
		businessId: "srv_agua",
		reason: "os colonos acarretam água e não há água potável canalizada — é o primeiro serviço mínimo da aldeia"
	};
	if (!has("srv_luz")) return {
		businessId: "srv_luz",
		reason: "as casas vivem à luz de velas e as ruas estão às escuras — falta eletricidade, o segundo serviço mínimo"
	};
	if (!has("srv_saude")) return {
		businessId: "srv_saude",
		reason: sick >= 1 ? "há habitantes doentes e nenhum posto de saúde — saúde é serviço mínimo, antes de mercado ou padaria" : "sem posto de saúde, qualquer doença obriga a sair da aldeia — saúde é serviço mínimo, antes de mercado ou padaria"
	};
	if (!has("srv_mercado") && pop >= 6) return {
		businessId: "srv_mercado",
		reason: `já são ${pop} habitantes e não há onde comprar mantimentos sem sair da aldeia`
	};
	if (!has("srv_quinta") && pop >= 7) return {
		businessId: "srv_quinta",
		reason: "sem quinta agrícola não há cereais, farinha nem legumes produzidos na própria aldeia"
	};
	if (!has("srv_padaria") && (pop >= 7 || avgHunger < 45)) return {
		businessId: "srv_padaria",
		reason: "o pão faz falta todos os dias e ainda ninguém o coze na aldeia"
	};
	if (!has("srv_autocarro") && pop >= 8) return {
		businessId: "srv_autocarro",
		reason: "sem estrada nem ligação regular de autocarro, a aldeia fica isolada, sem visitantes nem trocas comerciais no Entreposto"
	};
	if (!has("srv_escola") && children >= 1 && pop >= 9) return {
		businessId: "srv_escola",
		reason: `há ${children} criança(s) em idade escolar sem escola na aldeia`
	};
	if (!has("srv_cafe") && pop >= 11) return {
		businessId: "srv_cafe",
		reason: "falta um ponto de convívio — a praça sozinha já não chega"
	};
	if (!has("srv_igreja") && pop >= 14) return {
		businessId: "srv_igreja",
		reason: "a comunidade pede um lugar para celebrações e despedidas"
	};
	if (!has("srv_grafica") && pop >= 16) return {
		businessId: "srv_grafica",
		reason: "há procura de impressão e cartazes na aldeia"
	};
	return null;
}
// src/engine/loans.ts
/** Negócios que NÃO são empréstimo: serviços essenciais a fundo perdido. */
var ESSENTIAL_BUSINESS_IDS = /* @__PURE__ */ new Set([
	"srv_agua",
	"srv_luz",
	"srv_saude",
	"srv_escola",
	"srv_igreja"
]);
function isEssentialBusiness(businessId) {
	return !!businessId && ESSENTIAL_BUSINESS_IDS.has(businessId);
}
/** Caixa mínima que o negócio guarda para operar ao pagar a prestação. */
var LOAN_CASH_FLOOR = 60;
var round2$1 = (n) => Math.round(n * 100) / 100;
var monthKey = (state) => `${state.clock.year}-${state.clock.month}`;
var dayKey$1 = (state) => `${state.clock.year}-${state.clock.month}-${state.clock.day}`;
function loanMonthlyPayment(principal) {
	return Math.ceil(principal / 14);
}
function loanDailyPayment(principal) {
	return Math.ceil(principal / 420 * 100) / 100;
}
function loanTermsText(principal) {
	return `empréstimo de ${eur(principal)} da Junta, sem juros, reembolsável em 420 prestações diárias de ${eur(loanDailyPayment(principal))} pagas da caixa do negócio`;
}
function activeLoanFor(state, serviceId) {
	return (ensureGovernment(state).loans ?? []).find((l) => l.serviceId === serviceId && (l.status === "ativo" || l.status === "incumprimento")) ?? null;
}
/** Cria o empréstimo (o dinheiro já saiu do orçamento na aprovação). */
function createJuntaLoan(state, service, principal, borrowerName) {
	const gov = ensureGovernment(state);
	gov.loans ??= [];
	const loan = {
		id: `loan_${state.clock.totalTicks}_${service.id}`,
		serviceId: service.id,
		serviceName: service.name,
		borrowerName: borrowerName ?? service.name,
		principal: round2$1(principal),
		outstanding: round2$1(principal),
		monthlyPayment: loanMonthlyPayment(principal),
		dailyPayment: loanDailyPayment(principal),
		startTick: state.clock.totalTicks,
		lastPaymentMonthKey: monthKey(state),
		lastPaymentDayKey: dayKey$1(state),
		missedPayments: 0,
		status: "ativo"
	};
	gov.loans.unshift(loan);
	gov.loans = gov.loans.slice(0, 40);
	return loan;
}
/** Cobrança diária das prestações. Corre no virar do dia (newDay). */
function stepLoanRepayments(state) {
	const report = {
		paid: 0,
		missed: [],
		settled: [],
		defaulted: []
	};
	const gov = ensureGovernment(state);
	const key = dayKey$1(state);
	for (const loan of gov.loans ?? []) {
		if (loan.status !== "ativo" || loan.outstanding <= 0) continue;
		loan.dailyPayment ??= loanDailyPayment(loan.principal);
		if (!loan.lastPaymentDayKey) {
			loan.lastPaymentDayKey = loan.lastPaymentMonthKey === monthKey(state) ? key : "";
			if (loan.lastPaymentDayKey === key) continue;
		}
		if (loan.lastPaymentDayKey === key) continue;
		loan.lastPaymentDayKey = key;
		loan.lastPaymentMonthKey = monthKey(state);
		const service = state.services.find((s) => s.id === loan.serviceId);
		const due = Math.min(loan.dailyPayment, loan.outstanding);
		const available = service && !service.permanentlyClosed ? Math.max(0, round2$1(service.cash - LOAN_CASH_FLOOR)) : 0;
		const paid = round2$1(Math.min(due, available));
		if (paid > 0 && service) {
			service.cash = round2$1(service.cash - paid);
			service.dailyExpenses = round2$1(service.dailyExpenses + paid);
			loan.outstanding = round2$1(loan.outstanding - paid);
			const before = gov.budget;
			gov.budget = round2$1(Math.min(BUDGET_CAP, gov.budget + paid));
			const credited = round2$1(gov.budget - before);
			if (credited > 0) recordLedger(state, `Reembolso empréstimo: ${loan.serviceName}`, credited);
			report.paid = round2$1(report.paid + paid);
		}
		if (loan.outstanding <= 0) {
			loan.status = "liquidado";
			loan.outstanding = 0;
			report.settled.push(loan);
			addDiaryEntry(state, {
				category: "governo",
				title: `Empréstimo liquidado: ${loan.serviceName}`,
				text: `${loan.serviceName} terminou de reembolsar à Junta o empréstimo de ${eur(loan.principal)} — dívida a zero, negócio de pé pelos próprios meios.`,
				locationId: service?.locationId ?? "praca"
			});
			continue;
		}
		if (paid < due) {
			loan.missedPayments += 1;
			const owner = service?.ownerId ? state.residents.find((r) => r.id === service.ownerId) : void 0;
			if (owner) shiftMood(owner, -5);
			if (loan.missedPayments >= 120) {
				loan.status = "incumprimento";
				report.defaulted.push(loan);
				addDiaryEntry(state, {
					category: "governo",
					title: `Incumprimento grave: ${loan.serviceName}`,
					text: `${loan.serviceName} falhou ${loan.missedPayments} prestações diárias do empréstimo da Junta e ainda deve ${eur(loan.outstanding)} de ${eur(loan.principal)}. A Junta declara incumprimento grave: o negócio encerra e é posto à venda, e a dívida abate no preço da venda.`,
					locationId: service?.locationId ?? "praca",
					isMilestone: true
				});
			} else {
				report.missed.push(loan);
				if (loan.missedPayments % 30 === 0) addDiaryEntry(state, {
					category: "governo",
					title: `Prestações diárias em falta: ${loan.serviceName}`,
					text: `${loan.serviceName} já falhou ${loan.missedPayments} prestações diárias do empréstimo da Junta (em dívida ${eur(loan.outstanding)}). Com 120 dias em falta, a Junta encerra o negócio e põe-no à venda. Sem empréstimo novo enquanto este não estiver liquidado.`,
					locationId: service?.locationId ?? "praca"
				});
			}
		}
	}
	return report;
}
/** Na venda de um negócio com dívida, a parte da Junta abate no
*  empréstimo; o que sobrar da dívida fica registado como perdoado
*  (o novo dono começa limpo). Devolve texto para o diário/mensagem. */
function settleLoanOnSale(state, serviceId, juntaShare) {
	const loan = activeLoanFor(state, serviceId);
	if (!loan) return null;
	const abated = round2$1(Math.min(loan.outstanding, Math.max(0, juntaShare)));
	const forgiven = round2$1(loan.outstanding - abated);
	loan.outstanding = 0;
	loan.status = "liquidado";
	return forgiven > 0 ? `A dívida de ${loan.serviceName} à Junta foi abatida em ${eur(abated)} com a parte da Junta na venda; os restantes ${eur(forgiven)} ficaram perdoados e o novo dono começa sem dívida.` : `A dívida de ${loan.serviceName} à Junta (${eur(abated)}) foi liquidada com a parte da Junta na venda.`;
}
/** Inicializa (ou migra) o arranque guiado. Aldeias de colonos
*  antigas, ainda sem serviços mínimos, ganham o objetivo a partir
*  da atualização — sem prémio retroativo se já estiver completo. */
function ensureEarlyGame(state) {
	const founding = state.villageProfile?.founding;
	if (!founding) return;
	if (founding.startedTick === void 0) {
		founding.startedTick = state.clock.totalTicks;
		founding.objectiveDeadlineTick = state.clock.totalTicks + 168;
		founding.earlyChoiceIndex ??= 0;
		if (!foundingInfrastructure(state).missing.length) {
			founding.objectiveCompletedTick = state.clock.totalTicks;
			founding.objectiveBonusPaid = true;
		}
	}
	founding.objectiveDeadlineTick ??= founding.startedTick + 168;
	founding.earlyChoiceIndex ??= 0;
	if (!founding.communityGarden) {
		const born = state.diary.find((d) => d.text.includes("horta comunitária nasceu") || d.title.includes("Horta comunitária") && d.title.includes("opção A"));
		if (born) founding.communityGarden = {
			sinceTick: born.tick,
			harvests: 0,
			foodKg: 0
		};
	}
	if (founding.communityGarden && ensureCommunityGardenLocation(state.locations, state.villageProfile?.layoutSeed)) state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
}
/** Colheita diária da horta comunitária: retribui em alimento.
*  Produz legumes conforme a estação e o tempo, distribuídos pelos
*  habitantes (quem tem mais fome recebe mais); o excedente entra
*  no stock do mercado, se já existir. Diário na 1.ª colheita e
*  depois uma vez por semana, para não inundar a crónica. */
function stepCommunityGarden(state, newDay) {
	if (!newDay) return null;
	ensureEarlyGame(state);
	const garden = state.villageProfile?.founding?.communityGarden;
	if (!garden) return null;
	if (garden.lastHarvestTick !== void 0 && state.clock.totalTicks - garden.lastHarvestTick < 20) return null;
	const people = living(state);
	if (!people.length) return null;
	const factor = {
		primavera: 1.2,
		verao: 1.3,
		outono: 1,
		inverno: .55
	}[state.clock.season] * (state.weather.condition === "temporal" ? .4 : state.weather.condition === "chuva" ? .85 : state.weather.condition === "sol" ? 1.1 : 1);
	const foodKg = Math.round(Math.min(28, 6 + people.length * .9) * factor * 10) / 10;
	const perResident = Math.max(2, Math.min(9, 44 * factor / people.length));
	for (const r of people) clampNeed(r, "fome", perResident + (r.needs.fome < 35 ? 3 : 0));
	const mercado = state.services.find((sv) => sv.type === "mercado" && !sv.permanentlyClosed);
	if (mercado) {
		const item = mercado.stock.legumes ??= {
			id: "legumes",
			name: "Legumes da Horta (kg)",
			quantity: 0,
			maxQuantity: 60,
			unitPrice: 3.5,
			restockCost: .4
		};
		item.quantity = Math.min(item.maxQuantity, item.quantity + Math.round(foodKg * .35));
	}
	garden.lastHarvestTick = state.clock.totalTicks;
	garden.harvests += 1;
	garden.foodKg = Math.round((garden.foodKg + foodKg) * 10) / 10;
	if (garden.harvests === 1 || garden.harvests % 7 === 0) addDiaryEntry(state, {
		category: "governo",
		title: "🥕 Colheita da horta comunitária",
		text: `A horta, no seu lote afastado da aldeia, deu ${foodKg.toLocaleString("pt-PT")} kg de legumes, distribuídos pelos ${people.length} habitantes${mercado ? " e com excedente para o mercado" : ""}. Desde que foi semeada já retribuiu ${garden.foodKg.toLocaleString("pt-PT")} kg de alimento à aldeia.`,
		locationId: COMMUNITY_GARDEN_ID
	});
	return {
		foodKg,
		perResident,
		residents: people.length
	};
}
function earlyAgeDays(state) {
	const founding = state.villageProfile?.founding;
	if (!founding) return 1e400;
	ensureEarlyGame(state);
	return Math.max(0, Math.floor((state.clock.totalTicks - (founding.startedTick ?? state.clock.totalTicks)) / 24));
}
/** Janela do arranque guiado: primeiros 14 dias da fundação. */
function isEarlyGame(state) {
	return isFoundingVillage(state) && earlyAgeDays(state) < 14;
}
/** Verifica a conclusão do objetivo; paga o prémio legislativo uma
*  única vez, só se os três serviços nascerem dentro dos 7 dias. */
function checkEarlyObjective(state) {
	if (!isFoundingVillage(state)) return false;
	ensureEarlyGame(state);
	const founding = state.villageProfile.founding;
	if (founding.objectiveCompletedTick !== void 0) return false;
	if (foundingInfrastructure(state).missing.length) return false;
	founding.objectiveCompletedTick = state.clock.totalTicks;
	const onTime = state.clock.totalTicks <= (founding.objectiveDeadlineTick ?? 1e400);
	let bonusText = "";
	if (onTime && !founding.objectiveBonusPaid) {
		founding.objectiveBonusPaid = true;
		const paid = payLegislativeSubsidy(state, 300, "Subsídio legislativo — prémio serviços mínimos em 7 dias");
		ensureGovernment(state).legislativeSubsidy.objectiveBonus = paid;
		bonusText = paid > 0 ? ` O Governo pagou o prémio do subsídio legislativo: +${eur(paid)} no orçamento da Junta.` : "";
	}
	for (const r of state.residents) if (r.alive && !r.emigrated) shiftMood(r, 6);
	addDiaryEntry(state, {
		category: "governo",
		title: onTime ? "🎯 Objetivo cumprido: serviços mínimos em 7 dias" : "Serviços mínimos completos",
		text: `Água a correr na fonte, luz nos candeeiros e posto de saúde aberto em ${state.villageName}.${bonusText} A aldeia já tem o essencial — agora é crescer.`,
		locationId: "praca",
		isMilestone: true
	});
	return true;
}
var living = (state) => state.residents.filter((r) => r.alive && !r.emigrated);
var clampNeed = (r, key, delta) => {
	r.needs[key] = Math.max(0, Math.min(100, r.needs[key] + delta));
};
var allMood = (state, delta) => {
	for (const r of living(state)) shiftMood(r, delta);
};
var EARLY_CHOICES = [
	{
		id: "inspecao_tecnica",
		title: "Visita do técnico da câmara",
		body: (v) => `Um técnico da câmara pode inspecionar o terreno e as ligações futuras de ${v}, ou os colonos tratam disso em mutirão.`,
		optionA: "A — Pagar a inspeção",
		optionB: "B — Mutirão dos colonos",
		costA: 60,
		costB: 0,
		consequenceA: "Relatório técnico na mão: ânimo e propósito sobem, e o próximo serviço nasce sem surpresas.",
		consequenceB: "Grátis e com espírito de equipa, mas cansa: energia desce um pouco.",
		apply: (state, a) => {
			if (a) {
				allMood(state, 4);
				for (const r of living(state)) clampNeed(r, "proposito", 5);
				return "A inspeção correu bem e o relatório ficou na Junta.";
			}
			allMood(state, 2);
			for (const r of living(state)) clampNeed(r, "energia", -4);
			return "Os colonos fizeram a inspeção em mutirão, entre risos e cansaço.";
		}
	},
	{
		id: "horta_comunitaria",
		title: "Horta comunitária fora da aldeia",
		body: (v) => `Há um talhão livre afastado de ${v}, fora do casario. Comprar sementes e ferramentas para a horta comum, ou cada família cultiva o seu quintal?`,
		optionA: "A — Semear a horta comum",
		optionB: "B — Cada um no seu quintal",
		costA: 50,
		costB: 0,
		consequenceA: "Nasce a horta no seu lote afastado da aldeia (visível no mapa, com caminho até lá) e passa a dar legumes todos os dias: a fome alivia.",
		consequenceB: "Sem custo; cada casa desenrasca-se, com menos partilha.",
		apply: (state, a) => {
			for (const r of living(state)) clampNeed(r, "fome", a ? 8 : 3);
			allMood(state, a ? 4 : 1);
			if (a) {
				const founding = state.villageProfile?.founding;
				if (founding && !founding.communityGarden) founding.communityGarden = {
					sinceTick: state.clock.totalTicks,
					harvests: 0,
					foodKg: 0
				};
				if (ensureCommunityGardenLocation(state.locations, state.villageProfile?.layoutSeed)) state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? "costa", state.edges);
				return "A horta comunitária nasceu num lote próprio afastado da aldeia — vê-se no mapa, com caminho até lá, e dá legumes todos os dias aos habitantes.";
			}
			return "Cada família tratou do seu quintal.";
		}
	},
	{
		id: "caminho_terra",
		title: "Caminho de terra esburacado",
		body: (v) => `O caminho de entrada de ${v} está esburacado e atrasa quem chega. Reparar já ou abrir um desvio provisório?`,
		optionA: "A — Reparar o caminho",
		optionB: "B — Desvio provisório",
		costA: 90,
		costB: 0,
		consequenceA: "Entrada digna para colonos e visitantes; ânimo sobe.",
		consequenceB: "Grátis, mas o desvio cansa e a aldeia resmunga.",
		apply: (state, a) => {
			if (a) {
				allMood(state, 4);
				return "O caminho de entrada foi reparado e alisado.";
			}
			allMood(state, -1);
			for (const r of living(state)) clampNeed(r, "energia", -3);
			return "Abriu-se um desvio provisório, aos solavancos.";
		}
	},
	{
		id: "acolher_colonos",
		title: "Mais uma família quer vir",
		body: (v) => `Uma família de fora ouviu falar de ${v} e quer juntar-se aos colonos. Apoiar a chegada ou esperar por mais casas?`,
		optionA: "A — Apoiar a chegada",
		optionB: "B — Esperar por casas",
		costA: 70,
		costB: 0,
		consequenceA: "A próxima família chega já amanhã, se houver casa com lugar.",
		consequenceB: "Sem custo; a família espera e a aldeia cresce ao ritmo das casas.",
		apply: (state, a) => {
			const founding = state.villageProfile?.founding;
			if (a && founding) {
				founding.nextArrivalTick = Math.min(founding.nextArrivalTick, state.clock.totalTicks + 24);
				allMood(state, 3);
				return "A Junta apoiou a chegada: a família vem a caminho.";
			}
			allMood(state, -1);
			return "A família ficou a aguardar que haja mais casas.";
		}
	},
	{
		id: "festa_praca",
		title: "Primeira festa na praça",
		body: (v) => `Os colonos querem marcar o arranque de ${v} com uma festa na praça. Apoio da Junta ou serão simples, cada um traz o seu?`,
		optionA: "A — Festa apoiada pela Junta",
		optionB: "B — Serão simples",
		costA: 100,
		costB: 0,
		consequenceA: "Música, bancas e ânimo em alta para toda a aldeia.",
		consequenceB: "Convívio na mesma, sem gastar orçamento.",
		apply: (state, a) => {
			const ev = triggerEvent(state, "festa");
			for (const r of living(state)) clampNeed(r, "socializacao", a ? 8 : 5);
			if (!ev || /adiad/i.test(ev.title)) return "O temporal obrigou a adiar a primeira festa da praça.";
			return a ? "A praça encheu-se para a primeira festa da aldeia — bandeirinhas, bancas e toda a gente a festejar." : "Houve serão na praça, cada um com o seu farnel — bandeirinhas e convívio até tarde.";
		}
	},
	{
		id: "biblioteca_movel",
		title: "Biblioteca móvel à porta",
		body: (v) => `A biblioteca móvel do concelho pode passar por ${v} esta semana, mediante uma comparticipação. Ou contam-se histórias na praça?`,
		optionA: "A — Trazer a biblioteca móvel",
		optionB: "B — Histórias na praça",
		costA: 40,
		costB: 0,
		consequenceA: "Livros novos e propósito renovado, sobretudo para os mais novos.",
		consequenceB: "Grátis: os mais velhos contam como era dantes.",
		apply: (state, a) => {
			for (const r of living(state)) clampNeed(r, "proposito", a ? 6 : 3);
			allMood(state, a ? 4 : 2);
			return a ? "A biblioteca móvel estacionou na praça e houve fila." : "A noite foi de histórias contadas na praça.";
		}
	},
	{
		id: "banca_semanal",
		title: "Banca semanal de um feirante",
		body: (v) => `Um feirante quer montar banca semanal em ${v} enquanto não há mercado. Licenciar com apoio ou deixar as trocas entre vizinhos?`,
		optionA: "A — Licenciar a banca",
		optionB: "B — Trocas entre vizinhos",
		costA: 60,
		costB: 0,
		consequenceA: "Mantimentos sem sair da aldeia e algum dinheiro a circular.",
		consequenceB: "Sem custo; trocas informais entre casas.",
		apply: (state, a) => {
			for (const r of living(state)) {
				if (r.age >= 18) r.money = Math.round((r.money + (a ? 10 : 4)) * 100) / 100;
				clampNeed(r, "fome", a ? 4 : 2);
			}
			allMood(state, a ? 3 : 1);
			return a ? "A banca semanal do feirante abriu na praça." : "As trocas entre vizinhos trataram do essencial.";
		}
	},
	{
		id: "mutirao_limpeza",
		title: "Mutirão de limpeza e flores",
		body: (v) => `A praça de ${v} pede uma limpeza e canteiros novos. Comprar plantas e material, ou só limpar com o que há?`,
		optionA: "A — Canteiros novos",
		optionB: "B — Só limpar",
		costA: 45,
		costB: 0,
		consequenceA: "Praça florida: a aldeia parece logo outra.",
		consequenceB: "Grátis e arrumado, sem flores novas.",
		apply: (state, a) => {
			allMood(state, a ? 5 : 2);
			for (const r of living(state)) clampNeed(r, "proposito", a ? 4 : 2);
			return a ? "A praça ganhou canteiros floridos e bancos limpos." : "A praça ficou limpa e arrumada.";
		}
	}
];
/** Próximo evento A/B do arranque, ou null fora da janela/sem eventos. */
function nextEarlyChoiceCard(state, requester) {
	if (!isEarlyGame(state)) return null;
	const founding = state.villageProfile.founding;
	const def = EARLY_CHOICES[founding.earlyChoiceIndex ?? 0];
	if (!def) return null;
	const gov = ensureGovernment(state);
	if ((gov.requests ?? []).some((r) => r.kind === "evento_inicial" && (r.status === "aguardar" || r.status === "por_aprovar"))) return null;
	founding.lastEarlyChoiceTick = state.clock.totalTicks;
	return {
		id: `early_${def.id}_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		expiresTick: state.clock.totalTicks + 48,
		kind: "evento_inicial",
		earlyEventId: def.id,
		targetId: requester.id,
		requesterId: requester.id,
		requesterName: requester.name,
		budgetCost: def.costA,
		rejectBudgetCost: def.costB,
		cost: 1,
		title: def.title,
		body: `${def.body(state.villageName)} Escolhe A ou B — as duas opções são válidas, com consequências diferentes.`,
		approveLabel: def.optionA,
		rejectLabel: def.optionB,
		consequence: def.consequenceA,
		rejectConsequence: def.consequenceB,
		facts: [
			`Opção A custa ${eur(def.costA)} do orçamento da Junta (saldo: ${eur(gov.budget)}).`,
			`Opção B custa ${eur(def.costB)}.`,
			`Arranque guiado: dia ${earlyAgeDays(state) + 1} de 14 — uma decisão por dia.`
		]
	};
}
/** Aplica a escolha A/B e avança para o próximo evento. Devolve a
*  frase do resultado para o diário/mensagem. */
function applyEarlyChoice(state, card, choseA) {
	const def = EARLY_CHOICES.find((d) => d.id === card.earlyEventId);
	const founding = state.villageProfile?.founding;
	if (founding && def) {
		const idx = EARLY_CHOICES.indexOf(def);
		founding.earlyChoiceIndex = Math.max(founding.earlyChoiceIndex ?? 0, idx + 1);
	}
	if (!def) return "A Junta deliberou o assunto do arranque.";
	return def.apply(state, choseA);
}
// src/engine/decisions.ts
var PROPOSAL_COOLDOWN_TICKS = 168;
var PROPOSAL_DEADLINE_TICKS = 120;
var ESSENTIAL_BUSINESSES = [
	"srv_agua",
	"srv_luz",
	"srv_saude"
];
/** Chave de cooldown: por tipo, refinada onde o alvo distingue pedidos
*  (rejeitar a gelataria não bloqueia a farmácia nem outro subsídio). */
function proposalCooldownKey(card) {
	if (card.kind === "novo_servico" && card.businessId) return `novo_servico:${card.businessId}`;
	if ([
		"subsidio_servico",
		"compra_servico",
		"ajuda_residente"
	].includes(card.kind) && card.targetId) return `${card.kind}:${card.targetId}`;
	return card.kind;
}
function setProposalCooldown(state, card, ticks) {
	const gov = ensureGovernment(state);
	gov.proposalCooldowns ??= {};
	gov.proposalCooldowns[proposalCooldownKey(card)] = state.clock.totalTicks + ticks;
}
function proposalOnCooldown(state, key) {
	return state.clock.totalTicks < (ensureGovernment(state).proposalCooldowns?.[key] ?? -1e400);
}
function rejectedCooldownTicks(card) {
	return card.businessId && ESSENTIAL_BUSINESSES.includes(card.businessId) ? 168 : 720;
}
function postToWall(state, author, text) {
	state.wallPosts ??= [];
	state.wallPosts.unshift({
		id: `wall_gov_${state.clock.totalTicks}_${author.id}`,
		tick: state.clock.totalTicks,
		residentId: author.id,
		residentName: author.name,
		text,
		mood: Math.round(author.mood),
		likes: 2,
		comments: []
	});
	state.wallPosts = state.wallPosts.slice(0, 60);
}
function presentProposal(state, card) {
	card.voteTick ??= state.clock.totalTicks + (card.kind === "evento_inicial" ? 30 : 36);
	if (!card.publicOpinion) card.publicOpinion = computeAssemblyPreview(state, card);
	state.pendingDecision = card;
	registerGovernmentRequest(state, card);
	const president = juntaPresident(state);
	addDiaryEntry(state, {
		category: "governo",
		title: `Pedido à Junta: ${card.title}`,
		text: card.kind === "evento_inicial" ? `${card.requesterName ?? "Um habitante"} trouxe um assunto do arranque${president ? ` a ${president.name}, ${presidentLabelOf(state).toLowerCase()}` : ""}. Opção A: ${eur(card.budgetCost ?? 0)} · Opção B: ${eur(card.rejectBudgetCost ?? 0)} do orçamento. Prazo de resposta: 2 dias.` : `${card.requesterName ?? "Um habitante"} apresentou o pedido${president ? ` a ${president.name}, ${presidentLabelOf(state).toLowerCase()}` : ""}. Custo estimado: ${eur(card.budgetCost ?? 0)} do orçamento. Prazo de resposta: 5 dias.`,
		residentIds: card.requesterId ? [card.requesterId] : [],
		locationId: "praca"
	});
	const requester = state.residents.find((r) => r.id === card.requesterId);
	if (requester) postToWall(state, requester, `Entreguei um pedido à Junta: ${card.title}. Agora é esperar pela deliberação 🏛️`);
}
/** Diagnóstico com números de um serviço em dificuldades (não é aleatório:
*  o pedido só nasce com caixa < 60€ ou dias de insolvência acumulados). */
function subsidyDiagnosis(state, s) {
	const days = s.recentDays ?? [];
	const n = days.length;
	const rev = days.reduce((a, d) => a + d.revenue, 0);
	const exp = days.reduce((a, d) => a + d.expenses, 0);
	const cust = days.reduce((a, d) => a + d.customers, 0);
	const facts = [`Caixa atual: ${eur(s.cash)}${s.cash < 60 ? " (abaixo dos 60€ que disparam o pedido)" : ""}.`, s.insolvencyDays > 0 ? `Dias de insolvência acumulados: ${s.insolvencyDays} (caixa a zero e sem receita nesses dias).` : "Sem dias de insolvência acumulados — a caixa está baixa, mas ainda entra receita."];
	if (n > 0) {
		facts.push(`Últimos ${n} dia(s): receita ${eur(rev)} (${eur(rev / n)}/dia), despesas ${eur(exp)} (${eur(exp / n)}/dia), saldo ${eur(rev - exp)}.`);
		facts.push(`Clientes: ${cust} em ${n} dia(s) (${(cust / n).toFixed(1).replace(".", ",")}/dia; ${s.totalCustomers} no total).`);
	} else facts.push(`Hoje: receita ${eur(s.dailyRevenue)}, despesas ${eur(s.dailyExpenses)}, ${s.todayCustomerIds.length} cliente(s) (${s.totalCustomers} no total). Sem histórico de dias fechados ainda.`);
	const fees = state.services.filter((x) => !x.permanentlyClosed && ![
		"escola",
		"centro_saude",
		"igreja",
		"agua",
		"luz"
	].includes(x.type)).map((x) => x.serviceFee).sort((a, b) => a - b);
	const medianFee = fees.length ? fees[Math.floor(fees.length / 2)] : s.serviceFee;
	facts.push(`Preço médio cobrado: ${eur(s.serviceFee)} (mediana dos serviços da aldeia: ${eur(medianFee)}).`);
	const emptyStock = Object.values(s.stock ?? {}).filter((i) => i.quantity <= 0).map((i) => i.name);
	if (emptyStock.length) facts.push(`Stock esgotado: ${emptyStock.join(", ")}.`);
	if (!s.isOpen && s.closedReason && s.closedReason !== "Fora de horário") facts.push(`Estado agora: fechado — ${s.closedReason}.`);
	const staff = (s.ownerId ? 1 : 0) + s.employeeIds.length;
	facts.push(`Equipa: ${staff} pessoa(s)${s.ownerId ? "" : " e sem dono responsável"}.`);
	const avgCust = n > 0 ? cust / n : s.todayCustomerIds.length;
	let motive;
	if (emptyStock.length && avgCust < 3) motive = `Motivo provável: falta de stock (${emptyStock.join(", ")}) a afastar clientes — só ${avgCust.toFixed(1).replace(".", ",")} clientes/dia.`;
	else if (n > 0 && exp > rev && avgCust >= 3) motive = `Motivo provável: custos acima da receita (${eur(exp / n)}/dia de despesas contra ${eur(rev / n)}/dia de receita), apesar de haver clientes.`;
	else if (avgCust < 2) motive = `Motivo provável: poucos clientes (${avgCust.toFixed(1).replace(".", ",")}/dia) para cobrir os custos fixos diários.`;
	else if (s.serviceFee > medianFee * 1.3) motive = `Motivo provável: preços acima da aldeia (${eur(s.serviceFee)} contra mediana de ${eur(medianFee)}) podem estar a afastar clientes.`;
	else if (n > 0 && exp > rev) motive = `Motivo provável: despesas (${eur(exp / n)}/dia) acima da receita (${eur(rev / n)}/dia) nos últimos dias.`;
	else motive = "Motivo provável: uma quebra temporária de caixa — a receita recente não mostra colapso, mas a tesouraria ficou sem margem.";
	return {
		facts,
		motive
	};
}
function stepDecisions(state, newDay) {
	const gov = ensureGovernment(state);
	if (!gov.presidentPlatform) {
		const pres = juntaPresident(state);
		if (pres) gov.presidentPlatform = inferPlatformForResident(state, pres);
	}
	ensureEarlyGame(state);
	checkEarlyObjective(state);
	stepGovernmentSuccession(state, newDay);
	if (newDay) {
		const grant = stepGovernmentBudget(state);
		if (grant > 0 && state.clock.day === 1) addDiaryEntry(state, {
			category: "governo",
			title: "Dotação e subsídio legislativo diários da Junta",
			text: `Entraram ${eur(grant)} no orçamento da Junta de ${state.villageName}: dotação diária e subsídio legislativo do Governo (base + por habitante), registados em separado no livro de caixa (saldo: ${eur(ensureGovernment(state).budget)}).`,
			locationId: "praca"
		});
		const tax = collectLocalTaxes(state);
		if (tax && state.clock.day === 1) addDiaryEntry(state, {
			category: "governo",
			title: `Imposto local diário cobrado (${Math.round(tax.rate * 100)}%)`,
			text: tax.total > 0 ? `A Junta cobrou ${eur(tax.total)} de imposto local: ${eur(tax.residentTax)} de ${tax.taxpayers} ${demonymOf(state)} e ${eur(tax.serviceTax)} de ${tax.servicesTaxed} serviços. ${tax.exempt} ${demonymOf(state)} isentos (crianças, reformados e baixos rendimentos). Orçamento: ${eur(tax.budgetAfter)} para pedidos e obras. Satisfação com o imposto: ${tax.satisfaction}%.` : `Imposto local diário sem cobrança hoje: o orçamento da Junta já está no teto (${eur(tax.budgetAfter)}), por isso ninguém pagou. ${tax.exempt} ${demonymOf(state)} isentos. Satisfação fiscal: ${tax.satisfaction}%.`,
			locationId: "praca"
		});
		const loans = stepLoanRepayments(state);
		for (const loan of loans.defaulted) {
			const svc = state.services.find((x) => x.id === loan.serviceId);
			if (svc && !svc.permanentlyClosed) closeAndListForSale(state, svc, `Incumprimento grave do empréstimo da Junta: ${loan.missedPayments} prestações em falta e ${eur(loan.outstanding)} ainda em dívida.`);
		}
		const pub = stepPublicServicesEconomy(state);
		if (pub && state.clock.day === 1 && (pub.waterBilled > 0 || pub.powerBilled > 0 || pub.healthFunded > 0 || pub.educationFunded > 0 || pub.waterProfitShare > 0 || pub.powerProfitShare > 0)) {
			const shareText = pub.waterProfitShare > 0 || pub.powerProfitShare > 0 ? ` Do lucro do dia anterior das redes (água ${eur(pub.waterProfit)}, luz ${eur(pub.powerProfit)}), a parte da Junta foi ${eur(pub.waterProfitShare + pub.powerProfitShare)}, por as redes terem nascido com subsídio.` : "";
			addDiaryEntry(state, {
				category: "governo",
				title: "Água, luz, saúde e educação (pagamento diário)",
				text: `Faturas diárias de hoje de ${pub.households} casa(s) e dos edifícios que consomem (água ${eur(pub.waterFromBuildings)} e luz ${eur(pub.powerFromBuildings)} vindos de edifícios): água ${eur(pub.waterBilled)} e luz ${eur(pub.powerBilled)} no total, pagas a quem gere cada rede.${shareText} Saúde (${eur(pub.healthFunded)}) e educação (${eur(pub.educationFunded)}) são grátis para os habitantes e foram pagas pela Junta com os impostos.`,
				locationId: "praca"
			});
		}
		stepOutcomeEvaluations(state);
		stepAutonomousTaxPolicy(state);
		stepImpeachmentCheck(state, newDay);
	}
	if (state.pendingDecision && state.clock.totalTicks > state.pendingDecision.expiresTick) {
		const card = state.pendingDecision;
		state.pendingDecision = null;
		state.lastDecisionTick = state.clock.totalTicks;
		setProposalCooldown(state, card, card.businessId && ESSENTIAL_BUSINESSES.includes(card.businessId) ? 168 : 336);
		recordGovernmentOutcome(state, card.title, "expirada", 0, card);
		if (card.kind === "subsidio_servico") {
			const s = state.services.find((x) => x.id === card.targetId);
			if (s && !s.permanentlyClosed) {
				recordSubsidyOutcome(state, s, "expirado");
				if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) closeAndListForSale(state, s, `O pedido de empréstimo expirou e a consulta pública era maioritariamente contra (${card.publicOpinion.oppose} contra, ${card.publicOpinion.support} a favor).`);
			}
		}
		const requester = state.residents.find((r) => r.id === card.requesterId);
		if (requester) {
			shiftMood(requester, card.kind === "evento_inicial" ? -2 : -8);
			addMemory(state, requester, {
				type: "evento",
				summary: `O meu pedido à Junta («${card.title}») ficou sem resposta.`,
				importance: 6,
				valence: -5,
				locationId: "praca"
			});
			postToWall(state, requester, `O meu pedido à Junta ficou sem resposta… «${card.title}» fica a aguardar na lista da Junta.`);
		}
		addDiaryEntry(state, {
			category: "governo",
			title: `Pedido a aguardar: ${card.title}`,
			text: "A Junta não deliberou a tempo. O pedido não se perde: fica na lista do Governo Local a aguardar e volta a ser apresentado.",
			residentIds: card.requesterId ? [card.requesterId] : [],
			locationId: "praca"
		});
	}
	if (state.pendingDecision && newDay && ensureGovernment(state).budget < (state.pendingDecision.budgetCost ?? 0)) {
		const card = state.pendingDecision;
		state.pendingDecision = null;
		recordGovernmentOutcome(state, card.title, "expirada", 0, card);
		addDiaryEntry(state, {
			category: "governo",
			title: `Pedido a aguardar por falta de orçamento: ${card.title}`,
			text: `O pedido custava ${eur(card.budgetCost ?? 0)} e a Junta só tem ${eur(ensureGovernment(state).budget)}; foi retirado para não bloquear outros pedidos e volta a ser apresentado quando houver verba.`,
			residentIds: card.requesterId ? [card.requesterId] : [],
			locationId: "praca"
		});
	}
	if (state.pendingDecision && gov.autonomyMode !== false && state.clock.totalTicks >= (state.pendingDecision.voteTick ?? state.pendingDecision.tick + 36)) executeAutonomousVote(state, resolveDecision);
	if (state.pendingDecision) return;
	if (representWaitingRequest(state)) return;
	const fNeed = foundingNeed(state);
	const essential = fNeed && ESSENTIAL_BUSINESSES.includes(fNeed.businessId);
	if (!newDay && !fNeed) return;
	const cooldown = essential || isEarlyGame(state) ? 24 : fNeed ? 48 : PROPOSAL_COOLDOWN_TICKS;
	if (state.clock.totalTicks - (state.lastDecisionTick ?? -9999) < cooldown) return;
	const living = state.residents.filter((r) => r.alive && !r.emigrated);
	const adults = living.filter((r) => r.age >= 18);
	if (adults.length === 0) return;
	const base = {
		id: `gov_${state.clock.totalTicks}`,
		tick: state.clock.totalTicks,
		expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
		cost: 1
	};
	let card = null;
	const budget = ensureGovernment(state).budget;
	const canPropose = (key, cost) => budget >= cost && !proposalOnCooldown(state, key);
	const foundingCard = () => {
		const need = foundingNeed(state);
		if (!need || !canPropose(`novo_servico:${need.businessId}`, 400)) return null;
		const founder = living.find((r) => r.age >= 18 && r.age <= 60 && !r.workplaceServiceId && !r.isClergy && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed));
		const b = NEW_BUSINESSES.find((x) => x.id === need.businessId);
		if (!founder || !b) return null;
		const essential = isEssentialBusiness(b.id);
		return {
			...base,
			kind: "novo_servico",
			targetId: founder.id,
			requesterId: founder.id,
			requesterName: founder.name,
			budgetCost: 400,
			businessId: b.id,
			title: `Construir ${b.name}`,
			body: essential ? `${founder.name} pede à Junta licença e apoio para construir ${b.name}: ${need.reason}. É serviço essencial, por isso o apoio é a fundo perdido, pago pelos impostos. É o próximo marco da fundação de ${state.villageName}.` : `${founder.name} pede à Junta licença e um ${loanTermsText(400)} para construir ${b.name}: ${need.reason}. Negócio não recebe subsídio a fundo perdido — reembolsa a Junta todos os meses. É o próximo marco da fundação de ${state.villageName}.`,
			approveLabel: essential ? "Autorizar a construção" : "Autorizar e emprestar",
			rejectLabel: "Adiar",
			facts: [
				`População: ${living.length} habitantes; serviços existentes: ${state.services.filter((x) => !x.permanentlyClosed).length}.`,
				`Fundador: ${founder.name}, ${founder.age} anos, com ${eur(founder.money)} próprios.`,
				essential ? "Serviço essencial: apoio a fundo perdido (impostos), sem reembolso." : `Empréstimo sem juros: 420 prestações diárias de ${eur(loanDailyPayment(400))}; 90 dias de prestações em falta encerram o negócio e põem-no à venda.`,
				`Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
			],
			consequence: essential ? `${b.name} nasce no mapa com ${founder.firstName} ao leme. Custa ${eur(400)} do orçamento, a fundo perdido.` : `${b.name} nasce no mapa com ${founder.firstName} ao leme e uma dívida de ${eur(400)} à Junta, paga em prestações diárias de ${eur(loanDailyPayment(400))}.`,
			rejectConsequence: `A aldeia continua sem ${b.name} — a necessidade fica e o pedido volta após o período de espera.`
		};
	};
	if (essential) card = foundingCard();
	for (const s of state.services) {
		if (s.permanentlyClosed || PUBLIC_SERVICES.includes(s.type)) continue;
		const elig = subsidyEligibility(state, s);
		if (!elig.eligible && elig.approvedInWindow >= 2 && (s.cash < 60 || s.insolvencyDays > 0)) closeAndListForSale(state, s, elig.reason);
	}
	const forSale = state.services.find((s) => s.forSale && state.clock.totalTicks - (s.forSale.lastProposalTick ?? 0) >= 336);
	if (!card && forSale && canPropose(`compra_servico:${forSale.id}`, 0)) {
		const cand = bestBuyerCandidate(state, forSale);
		if (cand) {
			forSale.forSale.lastProposalTick = state.clock.totalTicks;
			card = {
				...base,
				kind: "compra_servico",
				targetId: forSale.id,
				requesterId: cand.buyer.id,
				requesterName: cand.buyer.name,
				budgetCost: 0,
				title: `Proposta de compra: ${forSale.name}`,
				body: `${cand.buyer.name} propõe à Junta adquirir ${forSale.name}, encerrado e à venda por ${eur(forSale.forSale.price)}, e reabri-lo com nova gestão. Atributos do candidato (competência, formação, rigor, meios): ${cand.score} pontos${cand.previousScore ? `, contra ${cand.previousScore} do anterior dono` : ""}.`,
				approveLabel: "Autorizar a venda",
				rejectLabel: "Recusar a proposta",
				facts: [
					`Preço de venda: ${eur(forSale.forSale.price)} (metade ao anterior dono, metade à Junta; orçamento não gasta).`,
					`Candidato: ${cand.buyer.name}, ${cand.buyer.age} anos, com ${eur(cand.buyer.money)} próprios.`,
					`Motivo do encerramento: ${forSale.forSale.reason}`
				],
				consequence: `${forSale.name} reabre com ${cand.buyer.firstName} ao leme; a Junta recebe metade do preço.`,
				rejectConsequence: `${forSale.name} continua encerrado e à venda; nova proposta só daqui a pelo menos 14 dias.`
			};
		}
	}
	const houses = state.locations.filter((l) => l.type === "casa");
	const capacity = houses.reduce((a, h) => a + h.capacity, 0);
	const crowded = houses.some((h) => (h.residentIds?.length ?? 0) >= h.capacity);
	const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed);
	if (!card && slot && canPropose("nova_casa", 900) && (living.length > capacity * .7 || crowded)) {
		const requester = pickOne(state, adults.filter((r) => r.age >= 22 && r.age <= 60));
		card = {
			...base,
			kind: "nova_casa",
			targetId: requester.id,
			requesterId: requester.id,
			requesterName: requester.name,
			budgetCost: 900,
			title: "Licença e apoio para uma nova casa",
			body: `${requester.name} pede autorização e apoio da Junta para construir uma nova moradia — as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares).`,
			approveLabel: "Autorizar a construção",
			rejectLabel: "Recusar por agora",
			facts: [
				`Habitantes: ${living.length} para ${capacity} lugares nas ${houses.length} casas (${Math.round(living.length / Math.max(1, capacity) * 100)}% de ocupação).`,
				crowded ? "Há pelo menos uma casa completamente cheia." : "A ocupação passou dos 70% — a pressão vai crescer.",
				`Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
			],
			consequence: "Nasce uma casa nova no mapa e uma família ganha espaço. Custa 900€ do orçamento.",
			rejectConsequence: "As casas continuam cheias: casais novos têm dificuldade em sair de casa dos pais e a pressão habitacional volta a gerar pedido."
		};
	}
	if (!card && housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed) && canPropose("apartamentos", 1800) && (living.length > capacity * .7 || crowded)) {
		const target = apartmentCandidate(state);
		const requester = pickOne(state, adults.filter((r) => r.age >= 22 && r.age <= 60)) ?? pickOne(state, adults);
		if (target && requester) {
			const isTipLot = target.id.startsWith("lote_apartamentos");
			const moradores = (target.residentIds ?? []).map((id) => state.residents.find((r) => r.id === id)?.name).filter(Boolean);
			card = isTipLot ? {
				...base,
				kind: "apartamentos",
				targetId: target.id,
				requesterId: requester.id,
				requesterName: requester.name,
				budgetCost: APARTMENT_COST,
				title: `Apartamentos no ${target.name}`,
				body: `${requester.name} traz à Junta o problema do espaço: todos os lotes destinados a habitação estão esgotados e as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares). A proposta é erguer no ${target.name} um prédio de 4 pisos com 4 frações para vários agregados — nas pontas da aldeia, para não tapar as vistas.`,
				approveLabel: "Autorizar o prédio",
				rejectLabel: "Recusar por agora",
				facts: [
					`Lotes destinados a habitação: todos ocupados, nenhum livre. Habitantes: ${living.length} para ${capacity} lugares (${Math.round(living.length / Math.max(1, capacity) * 100)}% de ocupação).`,
					`Sítio: ${target.name}, lote reservado a apartamentos — nenhuma casa é demolida e ninguém é deslocado.`,
					`Prédio com 4 frações e capacidade 20. Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
				],
				consequence: `Nasce um prédio de apartamentos numa ponta da aldeia, com lugar para vários agregados. Custa ${eur(APARTMENT_COST)} do orçamento.`,
				rejectConsequence: "Com os lotes esgotados e sem prédio, as casas continuam cheias: casais novos não têm onde morar, colonos esperam e a pressão habitacional volta a gerar pedido."
			} : {
				...base,
				kind: "apartamentos",
				targetId: target.id,
				requesterId: requester.id,
				requesterName: requester.name,
				budgetCost: APARTMENT_COST,
				title: `Apartamentos no lugar de ${target.name}`,
				body: `${requester.name} traz à Junta o problema do espaço: todos os lotes destinados a habitação estão esgotados e as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares). A proposta é demolir ${target.name}${target.builtYear ? `, a moradia mais antiga da aldeia (${target.builtYear})` : ""}, e erguer no mesmo lote um prédio de 4 pisos com 4 frações para vários agregados.`,
				approveLabel: "Autorizar demolição e prédio",
				rejectLabel: "Recusar por agora",
				facts: [
					`Lotes destinados a habitação: todos ocupados, nenhum livre. Habitantes: ${living.length} para ${capacity} lugares (${Math.round(living.length / Math.max(1, capacity) * 100)}% de ocupação).`,
					`Casa a demolir: ${target.name}${target.builtYear ? ` (${target.builtYear})` : ""}, capacidade ${target.capacity} → prédio com 4 frações e capacidade ${Math.max(20, target.capacity + 12)}.`,
					moradores.length ? `Moradores atuais realojados numa fração do prédio, sem sair do lugar: ${moradores.join(", ")}.` : "A casa está desabitada — ninguém é deslocado.",
					`O nome e a história de ${target.name} ficam registados no edifício e no diário. Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
				],
				consequence: `Nasce um prédio de apartamentos no mapa, com lugar para vários agregados e os antigos moradores realojados. Custa ${eur(APARTMENT_COST)} do orçamento.`,
				rejectConsequence: "Com os lotes esgotados e sem prédio, as casas continuam cheias: casais novos não têm onde morar, colonos esperam e a pressão habitacional volta a gerar pedido."
			};
		}
	}
	if (!card && !essential && fNeed) card = foundingCard();
	if (!card && !fNeed) {
		const lp = lodgingPressure(state);
		const problem = (state.villageProblems ?? []).find((p) => p.kind === "alojamento" && p.severity >= 2) ?? detectVillageProblems(state).find((p) => p.kind === "alojamento" && p.severity >= 2);
		if (problem && lp.pressured) {
			const existing = state.services.find((x) => (x.lodgingRooms ?? 0) > 0 && !x.permanentlyClosed);
			const turismoGrad = adults.find((r) => !r.workplaceServiceId && (r.education?.completedAreas ?? []).includes("turismo"));
			const requester = (existing?.ownerId ? adults.find((r) => r.id === existing.ownerId) : void 0) ?? turismoGrad ?? adults.find((r) => !r.workplaceServiceId && !r.isClergy) ?? pickOne(state, adults);
			const cost = existing ? 450 : 800;
			if (canPropose("alojamento", cost)) card = {
				...base,
				kind: "alojamento",
				targetId: existing?.id ?? requester.id,
				requesterId: requester.id,
				requesterName: requester.name,
				budgetCost: cost,
				title: existing ? `Ampliar o alojamento: ${existing.name}` : "Construir alojamento para visitantes (Pensão Maré Alta)",
				body: `${requester.name} traz à Junta um problema que os números mostram: ${problem.detail} Sem camas, os turistas reclamam no mural, gastam menos e partem mais cedo.`,
				approveLabel: existing ? "Autorizar e emprestar" : "Autorizar e emprestar",
				rejectLabel: "Recusar por agora",
				consequence: existing ? `${existing.name} ganha +4 quartos (${lodgingOccupied(state)}/${lodgingCapacity(state)} ocupados hoje) e os visitantes passam a pagar dormida na aldeia. É um ${loanTermsText(cost)} — alojamento é negócio, não subsídio.` : `Abre a Pensão Maré Alta com 6 quartos, gerida por ${requester.firstName} (ofício de turismo/hotelaria): visitantes pagam dormida e ficam mais tempo. É um ${loanTermsText(cost)} — alojamento é negócio, não subsídio.`,
				facts: [
					`Visitantes agora: ${state.visitors?.length ?? 0}; quartos: ${lodgingOccupied(state)}/${lodgingCapacity(state)} ocupados.`,
					problem.detail,
					`Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
				],
				rejectConsequence: "Visitantes continuam sem cama: reclamam, gastam menos, partem mais cedo e a pressão volta a gerar pedido."
			};
		}
	}
	if (!card && !essential) card = foundingCard();
	if (!card) {
		const qualified = living.filter((r) => r.age >= 18 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 150 && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed) && (r.education?.completedAreas ?? []).some((a) => nextBusinessAvailable(state, a))).sort((a, b) => Number(/à procura/.test(b.profession)) - Number(/à procura/.test(a.profession)) || a.age - b.age)[0];
		const founder = qualified ?? living.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 400 && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed));
		const biz = founder ? (founder.education?.completedAreas ?? []).map((a) => nextBusinessAvailable(state, a)).find(Boolean) ?? nextBusinessAvailable(state) : null;
		if (biz && founder && canPropose(`novo_servico:${biz.id}`, 700) && living.length >= (qualified ? 12 : 16)) {
			const formed = (founder.education?.completedAreas ?? []).includes(biz.area);
			const essentialBiz = isEssentialBusiness(biz.id);
			card = {
				...base,
				kind: "novo_servico",
				targetId: founder.id,
				requesterId: founder.id,
				requesterName: founder.name,
				budgetCost: 700,
				businessId: biz.id,
				title: `Autorização para abrir: ${biz.name}`,
				body: essentialBiz ? `${founder.name} quer abrir ${biz.name} — serviço essencial (saúde/educação), por isso pede licença e apoio a fundo perdido da Junta, pago pelos impostos.` : formed ? `${founder.name} concluiu a formação na área e quer abrir ${biz.name} — um ofício novo para a aldeia. Pede licença e um ${loanTermsText(700)} para construir/abrir o negócio: subsídio a fundo perdido é só para serviços essenciais.` : `${founder.name} quer abrir ${biz.name} e pede licença e um ${loanTermsText(700)}. Um negócio novo traz emprego e vida à aldeia, mas reembolsa a Junta todos os meses.`,
				approveLabel: essentialBiz ? "Autorizar a abertura" : "Autorizar e emprestar",
				rejectLabel: "Recusar por agora",
				facts: [
					`Fundador: ${founder.name}, ${founder.age} anos, com ${eur(founder.money)} próprios${formed ? " e formação concluída na área" : ""}.`,
					`População atual: ${living.length} habitantes; serviços existentes: ${state.services.filter((x) => !x.permanentlyClosed).length}.`,
					essentialBiz ? "Serviço essencial: apoio a fundo perdido (impostos), sem reembolso." : `Empréstimo sem juros: 420 prestações diárias de ${eur(loanDailyPayment(700))}; 90 dias de prestações em falta encerram o negócio e põem-no à venda.`,
					`Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
				],
				consequence: essentialBiz ? `${biz.name} abre portas com ${founder.firstName} ao leme. Custa 700€ do orçamento, a fundo perdido.` : `${biz.name} abre portas com ${founder.firstName} ao leme e uma dívida de 700€ à Junta, paga em prestações diárias de ${eur(loanDailyPayment(700))}.`,
				rejectConsequence: `${founder.firstName} continua sem colocação${formed ? " apesar da formação" : ""} e a aldeia fica sem este ofício — pode emigrar ou voltar a pedir.`
			};
		}
	}
	if (!card) {
		const struggling = state.services.find((s) => !s.permanentlyClosed && !PUBLIC_SERVICES.includes(s.type) && (s.cash < 60 || s.insolvencyDays > 0) && !activeLoanFor(state, s.id) && subsidyEligibility(state, s).eligible && canPropose(`subsidio_servico:${s.id}`, 250));
		if (struggling) {
			const owner = adults.find((r) => r.id === struggling.ownerId) ?? pickOne(state, adults);
			const diag = subsidyDiagnosis(state, struggling);
			const elig = subsidyEligibility(state, struggling);
			const opinion = publicOpinionOnSubsidy(state, struggling);
			card = {
				...base,
				kind: "subsidio_servico",
				targetId: struggling.id,
				requesterId: owner.id,
				requesterName: owner.name,
				budgetCost: 250,
				title: `Empréstimo para ${struggling.name}`,
				body: `${owner.name} pede um ${loanTermsText(250)}. Não é subsídio a fundo perdido — negócio reembolsa a Junta todos os meses. Não é aleatório: o pedido nasce porque a caixa de ${struggling.name} caiu para ${eur(struggling.cash)}${struggling.insolvencyDays > 0 ? ` e já acumula ${struggling.insolvencyDays} dia(s) de insolvência` : ""}. ${diag.motive} Consulta pública: ${opinion.support} apoiam, ${opinion.oppose} opõem-se, ${opinion.undecided} indecisos.`,
				facts: [
					...diag.facts,
					elig.reason,
					`Consulta pública: ${opinion.supportPct}% de apoio (${opinion.support} a favor, ${opinion.oppose} contra, ${opinion.undecided} indecisos).`
				],
				publicOpinion: opinion,
				approveLabel: "Aprovar empréstimo",
				rejectLabel: "Recusar",
				consequence: `O negócio recebe 250€ (caixa passa a ${eur(struggling.cash + 250)}), os dias de insolvência são zerados e ganha fôlego — mas fica a dever 250€ à Junta, em 420 prestações diárias de ${eur(loanDailyPayment(250))} pagas da caixa. Com 90 dias de prestações em falta, encerra e é posto à venda. Fica em cooldown de 60 dias e conta para o limite de 2 apoios em 180 dias.`,
				rejectConsequence: opinion.oppose > opinion.support ? `A consulta pública é maioritariamente contra: recusar encerra ${struggling.name} e põe-no à venda, para outro habitante com melhores atributos propor adquiri-lo e reabri-lo.` : `Sem empréstimo, ${struggling.name} continua com ${eur(struggling.cash)} de caixa e só pode voltar a pedir após 30 dias de cooldown; se esgotar os apoios sem viabilidade, encerra e é vendido.`
			};
		}
	}
	if (!card) {
		const poor = adults.find((r) => r.money < 25 && canPropose(`ajuda_residente:${r.id}`, 120));
		if (poor) card = {
			...base,
			kind: "ajuda_residente",
			targetId: poor.id,
			requesterId: poor.id,
			requesterName: poor.name,
			budgetCost: 120,
			title: `Apoio social para ${poor.firstName}`,
			body: `${poor.name} está quase sem dinheiro e pede, com discrição, um apoio da Junta para atravessar o mês.`,
			approveLabel: "Aprovar apoio",
			rejectLabel: "Recusar",
			facts: [
				`Dinheiro atual de ${poor.name}: ${eur(poor.money)}.`,
				`Idade: ${poor.age} anos · Profissão: ${poor.profession}.`,
				`Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`
			],
			consequence: `${poor.firstName} recebe 120€ e ânimo. Custa 120€ do orçamento.`,
			rejectConsequence: `${poor.firstName} continua quase sem dinheiro, com ânimo em queda; a rede familiar/social pode aguentar, mas o pedido tende a voltar.`
		};
	}
	if (!card && !fNeed && (canPropose("obras", 350) || canPropose("festa", 180)) && chance(state, .16)) {
		const requester = pickOne(state, adults);
		if (chance(state, .6) ? canPropose("obras", 350) : !canPropose("festa", 180)) card = {
			...base,
			kind: "obras",
			targetId: requester.id,
			requesterId: requester.id,
			requesterName: requester.name,
			budgetCost: 350,
			title: "Obras de melhoramento na Praça e passeios",
			body: `${requester.name} propõe obras da Junta: reparar passeios e bancos${state.services.some((sv) => sv.id === "srv_luz" && !sv.permanentlyClosed) ? " e a iluminação" : ""} da Praça da Aldeia.`,
			approveLabel: "Aprovar as obras",
			rejectLabel: "Adiar",
			facts: [`População que beneficia: ${living.length} habitantes.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)} (as obras são ${Math.round(350 / Math.max(1, ensureGovernment(state).budget) * 100)}% do saldo).`],
			consequence: "A aldeia fica mais bonita e toda a gente ganha ânimo. Custa 350€ do orçamento.",
			rejectConsequence: "Nada se perde de imediato — passeios e iluminação ficam como estão e o orçamento fica para pedidos urgentes."
		};
		else card = {
			...base,
			kind: "festa",
			targetId: requester.id,
			requesterId: requester.id,
			requesterName: requester.name,
			budgetCost: 180,
			title: "Festa da aldeia na Praça",
			body: `${requester.name} pede apoio da Junta para uma festa na Praça da Aldeia, com música${state.services.some((sv) => !sv.permanentlyClosed) ? " e bancas dos serviços" : " e bancas dos colonos"}.`,
			approveLabel: "Aprovar a festa",
			rejectLabel: "Recusar",
			facts: [`População: ${living.length} habitantes; visitantes agora: ${state.visitors?.length ?? 0}.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
			consequence: "Festa na Praça e serviços animados. Custa 180€ do orçamento.",
			rejectConsequence: "Sem festa apoiada desta vez; os serviços perdem um dia de movimento extra, sem dano permanente."
		};
	}
	if (!card && newDay && isEarlyGame(state)) {
		const requester = pickOne(state, adults);
		if (requester) card = nextEarlyChoiceCard(state, requester);
	}
	if (card) presentProposal(state, card);
}
/** Cartão respondível de um pedido da lista: o guardado, ou
*  reconstruído (saves antigos só tinham título/estado). */
function cardForGovernmentRequest(state, req) {
	const inferred = req.kind ? {
		kind: req.kind,
		cost: req.cost
	} : inferGovernmentRequest(req.title);
	if (!inferred && !req.card) return null;
	const kind = req.card?.kind ?? inferred.kind;
	const cost = req.card?.budgetCost ?? (req.cost || inferred.cost);
	const requester = state.residents.find((r) => r.id === (req.card?.requesterId ?? req.requesterId)) ?? state.residents.find((r) => r.name === req.requesterName && r.alive && !r.emigrated) ?? state.residents.find((r) => r.alive && !r.emigrated && r.age >= 22 && r.age <= 60);
	const baseCard = req.card ? { ...req.card } : {
		id: req.id,
		tick: req.tick,
		expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
		title: req.title,
		kind,
		targetId: req.targetId,
		businessId: req.businessId,
		requesterId: requester?.id,
		requesterName: req.requesterName ?? requester?.name,
		budgetCost: cost,
		cost: 1,
		body: kind === "nova_casa" ? `${req.requesterName ?? requester?.name ?? "Um habitante"} pediu licença e apoio da Junta para construir uma nova moradia. O pedido ficou sem resposta e continua a aguardar deliberação.` : `O pedido «${req.title}» ficou sem resposta e continua a aguardar deliberação da Junta.`,
		approveLabel: kind === "nova_casa" ? "Autorizar a construção" : "Aprovar",
		rejectLabel: "Recusar por agora",
		facts: [`Custo: ${eur(cost)} do orçamento da Junta (saldo: ${eur(ensureGovernment(state).budget)}).`],
		consequence: kind === "nova_casa" ? `Nasce uma casa nova no mapa. Custa ${eur(cost)} do orçamento.` : void 0
	};
	return {
		...baseCard,
		id: req.id,
		tick: state.clock.totalTicks,
		expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
		budgetCost: cost,
		requesterId: baseCard.requesterId ?? requester?.id,
		requesterName: baseCard.requesterName ?? requester?.name,
		targetId: baseCard.targetId ?? (kind === "nova_casa" || kind === "obras" || kind === "festa" || kind === "ajuda_residente" ? requester?.id : req.targetId)
	};
}
/** Reapresenta o pedido «a aguardar» mais antigo com aviso.
*  Devolve true se apresentou (um pedido de cada vez). */
function representWaitingRequest(state) {
	if (state.pendingDecision) return false;
	const gov = ensureGovernment(state);
	const waiting = (gov.requests ?? []).filter((r) => r.status === "aguardar" && r.noticeSnoozedTick == null && state.clock.totalTicks - r.updatedTick >= 48).sort((a, b) => a.updatedTick - b.updatedTick);
	for (const req of waiting) {
		const card = cardForGovernmentRequest(state, req);
		if (!card) continue;
		if (gov.budget < Math.min(card.budgetCost ?? 0, card.rejectBudgetCost ?? card.budgetCost ?? 0)) continue;
		presentProposal(state, card);
		return true;
	}
	return false;
}
function resolveDecision(state, approve) {
	const card = state.pendingDecision;
	if (!card) return {
		ok: false,
		message: "Sem pedidos pendentes na Junta."
	};
	const gov = ensureGovernment(state);
	const cost = card.budgetCost ?? 0;
	const requester = state.residents.find((r) => r.id === card.requesterId);
	if (approve && gov.budget < cost) return {
		ok: false,
		message: `Orçamento insuficiente: a Junta tem ${eur(gov.budget)} e o pedido custa ${eur(cost)}. O pedido continua à espera.`
	};
	if (card.kind === "evento_inicial") {
		const chosenCost = approve ? cost : card.rejectBudgetCost ?? 0;
		if (gov.budget < chosenCost) return {
			ok: false,
			message: `Orçamento insuficiente para a opção ${approve ? "A" : "B"}: a Junta tem ${eur(gov.budget)} e custa ${eur(chosenCost)}. Escolhe a outra opção.`
		};
		state.pendingDecision = null;
		state.lastDecisionTick = state.clock.totalTicks;
		gov.budget = Math.round((gov.budget - chosenCost) * 100) / 100;
		if (chosenCost > 0) recordLedger(state, `${card.title} — opção ${approve ? "A" : "B"}`, -chosenCost);
		recordGovernmentOutcome(state, `${card.title} (opção ${approve ? "A" : "B"})`, "aprovada", chosenCost, card);
		const result = applyEarlyChoice(state, card, approve);
		if (requester) {
			shiftMood(requester, 4);
			addMemory(state, requester, {
				type: "evento",
				summary: `A Junta escolheu a opção ${approve ? "A" : "B"} em «${card.title}».`,
				importance: 5,
				valence: 4,
				locationId: "praca"
			});
			postToWall(state, requester, `A Junta deliberou «${card.title}»: opção ${approve ? "A" : "B"}. ${result}`);
		}
		addDiaryEntry(state, {
			category: "governo",
			title: `Arranque: ${card.title} — opção ${approve ? "A" : "B"}`,
			text: `${result} Custo: ${eur(chosenCost)} do orçamento (saldo: ${eur(gov.budget)}).`,
			residentIds: card.requesterId ? [card.requesterId] : [],
			locationId: "praca"
		});
		return {
			ok: true,
			message: result
		};
	}
	state.pendingDecision = null;
	state.lastDecisionTick = state.clock.totalTicks;
	if (!approve) {
		setProposalCooldown(state, card, rejectedCooldownTicks(card));
		recordGovernmentOutcome(state, card.title, "rejeitada", 0, card);
		if (card.kind === "subsidio_servico") {
			const s = state.services.find((x) => x.id === card.targetId);
			if (s && !s.permanentlyClosed) {
				recordSubsidyOutcome(state, s, "recusado");
				if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) closeAndListForSale(state, s, `A Junta recusou o empréstimo e a consulta pública era maioritariamente contra (${card.publicOpinion.oppose} contra, ${card.publicOpinion.support} a favor): ${card.publicOpinion.reasons.filter((r) => r.stance === "opoe-se").map((r) => r.text).join("; ")}.`);
			}
		}
		if (requester) {
			shiftMood(requester, -6);
			addMemory(state, requester, {
				type: "evento",
				summary: `A Junta recusou o meu pedido («${card.title}»).`,
				importance: 6,
				valence: -5,
				locationId: "praca"
			});
			postToWall(state, requester, `A Junta recusou o meu pedido: «${card.title}». Paciência — volto a tentar.`);
		}
		addDiaryEntry(state, {
			category: "governo",
			title: `Junta recusou: ${card.title}`,
			text: `Após deliberação, o pedido de ${card.requesterName ?? "um habitante"} foi recusado. O orçamento fica intacto (${eur(gov.budget)}).`,
			residentIds: card.requesterId ? [card.requesterId] : [],
			locationId: "praca"
		});
		return {
			ok: true,
			message: `Pedido recusado pela Junta: ${card.title}.`
		};
	}
	gov.budget = Math.round((gov.budget - cost) * 100) / 100;
	recordLedger(state, card.title, -cost);
	if (gov.proposalCooldowns) delete gov.proposalCooldowns[proposalCooldownKey(card)];
	recordGovernmentOutcome(state, card.title, "aprovada", cost, card);
	let msg = "";
	if (card.kind === "nova_casa") {
		const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed);
		if (slot) {
			buildNewHouse(state, slot);
			msg = "Licença aprovada: uma nova casa foi construída.";
		} else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = "Não há terreno livre — o orçamento foi devolvido.";
		}
	} else if (card.kind === "apartamentos") {
		const result = card.targetId && housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed) ? buildApartments(state, card.targetId) : null;
		if (result) {
			msg = result.oldName.startsWith("lote da ponta") ? `Licença aprovada: nasceu o ${result.location.name} no ${result.oldName} (${result.location.units} frações, capacidade ${result.capacityAfter}), sem demolir casa nenhuma.` : `Licença aprovada: a antiga ${result.oldName} deu lugar ao ${result.location.name} (${result.location.units} frações, capacidade ${result.capacityBefore} → ${result.capacityAfter}); moradores realojados no prédio.`;
			for (const id of result.residentIds) {
				const r = state.residents.find((x) => x.id === id);
				if (r) addMemory(state, r, {
					type: "evento",
					summary: `A nossa casa antiga (${result.oldName}) foi demolida e fomos realojados no ${result.location.name}, no mesmo lugar.`,
					importance: 7,
					valence: 3,
					locationId: result.location.id
				});
			}
		} else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed) ? "Já não é possível construir apartamentos ali — o orçamento foi devolvido." : "Ainda há lotes de habitação livres: não se demole casa nenhuma para apartamentos. O orçamento foi devolvido e o próximo pedido será uma moradia nova.";
		}
	} else if (card.kind === "novo_servico") {
		const founder = state.residents.find((r) => r.id === card.targetId);
		const service = founder ? openNextBusiness(state, founder, card.businessId) : null;
		if (service && !isEssentialBusiness(card.businessId)) {
			createJuntaLoan(state, service, cost, founder?.name);
			msg = `Licença aprovada: abriu ${service.name}! Os ${eur(cost)} da Junta são empréstimo sem juros — 420 prestações diárias de ${eur(loanDailyPayment(cost))} a partir de amanhã.`;
		} else if (service) msg = `Licença aprovada: abriu ${service.name}! Serviço essencial, apoio a fundo perdido.`;
		else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = "Não foi possível abrir o serviço — orçamento devolvido.";
		}
	} else if (card.kind === "alojamento") {
		const founder = state.residents.find((r) => r.id === card.requesterId) ?? requester;
		const result = founder ? buildOrExpandLodging(state, founder) : null;
		if (result) {
			const lodging = state.services.find((x) => (x.lodgingRooms ?? 0) > 0 && !x.permanentlyClosed);
			if (lodging) createJuntaLoan(state, lodging, cost, founder?.name);
			msg = `Licença aprovada: ${result} Os ${eur(cost)} da Junta são empréstimo sem juros — 420 prestações diárias de ${eur(loanDailyPayment(cost))}.`;
		} else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = "Não foi possível criar alojamento — orçamento devolvido.";
		}
	} else if (card.kind === "obras") {
		for (const r of state.residents) if (r.alive && !r.emigrated) shiftMood(r, 3);
		msg = "Obras aprovadas: Praça e passeios renovados.";
	} else if (card.kind === "subsidio_servico") {
		const s = state.services.find((x) => x.id === card.targetId);
		if (s && !s.permanentlyClosed) {
			s.cash = Math.round((s.cash + cost) * 100) / 100;
			s.insolvencyDays = 0;
			recordSubsidyOutcome(state, s, "aprovado", cost);
			createJuntaLoan(state, s, cost, requester?.name);
			msg = `Empréstimo de ${eur(cost)} entregue a ${s.name}: sem juros, 420 prestações diárias de ${eur(loanDailyPayment(cost))} a partir de amanhã (cooldown de 60 dias; limite de 2 apoios em 180 dias).`;
		} else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = "O negócio já não existe — orçamento devolvido, sem empréstimo.";
		}
	} else if (card.kind === "compra_servico") {
		const s = state.services.find((x) => x.id === card.targetId);
		const buyer = state.residents.find((x) => x.id === card.requesterId && x.alive && !x.emigrated);
		if (s?.forSale && buyer) {
			const juntaShare = Math.min(buyer.money, s.forSale.price) - Math.round(Math.min(buyer.money, s.forSale.price) / 2);
			msg = transferServiceSale(state, s, buyer);
			const settled = settleLoanOnSale(state, s.id, juntaShare);
			if (settled) msg = `${msg} ${settled}`;
		} else msg = "A venda já não está disponível.";
	} else if (card.kind === "ajuda_residente") {
		const r = state.residents.find((x) => x.id === card.targetId && x.alive && !x.emigrated);
		if (r) {
			r.money += cost;
			shiftMood(r, 14);
			msg = `Apoio de ${eur(cost)} entregue a ${r.firstName}.`;
		} else {
			gov.budget += cost;
			recordLedger(state, `Devolução: ${card.title}`, cost);
			msg = "A pessoa já não está na aldeia — orçamento devolvido.";
		}
	} else if (card.kind === "festa") {
		triggerEvent(state, "festa");
		msg = "Festa na Praça aprovada e apoiada pela Junta!";
	}
	if (requester && requester.alive && !requester.emigrated) {
		shiftMood(requester, 10);
		addMemory(state, requester, {
			type: "evento",
			summary: `A Junta aprovou o meu pedido («${card.title}»).`,
			importance: 7,
			valence: 7,
			locationId: "praca"
		});
		postToWall(state, requester, `Boas notícias: a Junta aprovou o meu pedido — «${card.title}»! 🎉`);
	}
	addDiaryEntry(state, {
		category: "governo",
		title: `Junta aprovou: ${card.title}`,
		text: `${msg} Custo: ${eur(cost)} do orçamento (saldo: ${eur(gov.budget)}).`,
		residentIds: card.requesterId ? [card.requesterId] : [],
		locationId: "praca",
		isMilestone: true
	});
	checkEarlyObjective(state);
	return {
		ok: true,
		message: msg
	};
}
/** Fração máxima da receita que alimenta o jackpot (os restantes 45% ficam sempre nos cofres da Junta). */
var LOTTERY_PRIZE_SHARE = .55;
var LOTTERY_COUNCIL_SHARE = .44999999999999996;
function ensureLottery(state) {
	if (!state.lottery) state.lottery = {
		drawCount: 0,
		jackpot: 0,
		totalTicketsSold: 0,
		totalRevenue: 0,
		totalPrizesPaid: 0,
		totalCouncilNet: 0,
		currentTickets: [],
		history: []
	};
	return state.lottery;
}
function drawThreeNumbers(state) {
	const set = /* @__PURE__ */ new Set();
	let guard = 0;
	while (set.size < 3 && guard < 40) {
		set.add(nextInt(state, 1, 15));
		guard++;
	}
	return [...set].sort((a, b) => a - b);
}
function round2(v) {
	return Math.round(v * 100) / 100;
}
/** Passo diário da lotaria: vendas voluntárias durante a semana e extração da tômbola ao domingo. */
function stepLottery(state, newDay) {
	if (!newDay) return;
	const lot = ensureLottery(state);
	const gov = ensureGovernment(state);
	const alreadyBought = new Set(lot.currentTickets.map((t) => t.residentId));
	let dailySales = 0;
	for (const r of state.residents) {
		if (!r.alive || r.emigrated || r.age < 18) continue;
		if (alreadyBought.has(r.id)) continue;
		if (r.money < 40) continue;
		const opennessBoost = r.personality.abertura / 100 * .1;
		const spareBoost = r.money > 200 ? .08 : .03;
		if (!chance(state, .12 + opennessBoost + spareBoost)) continue;
		r.money = round2(r.money - 2);
		lot.currentTickets.push({
			residentId: r.id,
			residentName: r.name,
			numbers: drawThreeNumbers(state)
		});
		alreadyBought.add(r.id);
		dailySales += 2;
		lot.totalTicketsSold += 1;
		lot.totalRevenue = round2(lot.totalRevenue + 2);
		const prizeAdd = round2(2 * LOTTERY_PRIZE_SHARE);
		const councilAdd = round2(2 - prizeAdd);
		lot.jackpot = round2(lot.jackpot + prizeAdd);
		lot.totalCouncilNet = round2(lot.totalCouncilNet + councilAdd);
		gov.budget = Math.min(BUDGET_CAP, round2(gov.budget + councilAdd));
	}
	if (dailySales > 0) {
		const councilDaily = round2(dailySales * LOTTERY_COUNCIL_SHARE);
		gov.ledger = gov.ledger ?? [];
		gov.ledger.unshift({
			tick: state.clock.totalTicks,
			label: `Lotaria da Aldeia — receita de bilhetes (${Math.round(dailySales / 2)} bilhetes)`,
			amount: councilDaily
		});
		recordWheelFlow(state, "habitantes", "junta", "Lotaria da Aldeia", councilDaily);
	}
	if (state.clock.weekday !== 0 || lot.currentTickets.length === 0) return;
	lot.drawCount += 1;
	const drawnNumbers = drawThreeNumbers(state);
	const ticketsSold = lot.currentTickets.length;
	const weekRevenue = round2(ticketsSold * 2);
	let winnerTicket = lot.currentTickets.find((t) => t.numbers.every((n, i) => n === drawnNumbers[i]));
	if (!winnerTicket && chance(state, .18)) winnerTicket = [...lot.currentTickets].sort((a, b) => {
		const ma = a.numbers.filter((n) => drawnNumbers.includes(n)).length;
		return b.numbers.filter((n) => drawnNumbers.includes(n)).length - ma;
	})[0];
	let prizePaid = 0;
	let winnerId = null;
	let winnerName = null;
	if (winnerTicket && lot.jackpot > 0) {
		const winner = state.residents.find((r) => r.id === winnerTicket.residentId && r.alive && !r.emigrated);
		if (winner) {
			const maxAllowedPrize = Math.max(0, round2(lot.totalRevenue - lot.totalPrizesPaid - .5));
			prizePaid = Math.min(lot.jackpot, maxAllowedPrize);
			if (prizePaid > 0) {
				winner.money = round2(winner.money + prizePaid);
				winner.mood = Math.min(100, winner.mood + 25);
				lot.totalPrizesPaid = round2(lot.totalPrizesPaid + prizePaid);
				lot.jackpot = round2(Math.max(0, lot.jackpot - prizePaid));
				winnerId = winner.id;
				winnerName = winner.name;
				addDiaryEntry(state, {
					category: "evolucao",
					title: `🎰 Lotaria da Aldeia: ${winner.firstName} ganhou ${prizePaid.toFixed(2)}€!`,
					text: `No sorteio #${lot.drawCount} (números ${drawnNumbers.join(" - ")}), ${winner.name} levou o prémio acumulado de ${prizePaid.toFixed(2)}€. Venderam-se ${ticketsSold} bilhetes esta semana.`,
					residentIds: [winner.id],
					isMilestone: prizePaid >= 30
				});
			}
		}
	}
	lot.history.unshift({
		drawNumber: lot.drawCount,
		tick: state.clock.totalTicks,
		day: state.clock.day,
		month: state.clock.month,
		year: state.clock.year,
		drawnNumbers,
		ticketsSold,
		revenue: weekRevenue,
		prizePaid,
		winnerId,
		winnerName,
		jackpotAfter: lot.jackpot
	});
	lot.history = lot.history.slice(0, 20);
	lot.currentTickets = [];
}
// src/engine/social.ts
function promisesFor(state) {
	const has = (id) => state.services.some((sv) => sv.id === id && !sv.permanentlyClosed);
	const out = [
		"mais bancos e sombra na praça",
		"festas populares todo o ano",
		"caminhos e passeios arranjados"
	];
	if (has("srv_pesca") && has("srv_mercado")) out.push("apoiar a pesca e o mercado");
	else if (has("srv_mercado")) out.push("apoiar o mercado da aldeia");
	if (state.locations.some((l) => l.id === "praia")) out.push("arranjar os caminhos para a praia");
	if (has("srv_cafe")) out.push("um café com preços justos para todos");
	if (!has("srv_agua")) out.push("água canalizada para todas as casas");
	if (!has("srv_luz")) out.push("luz nas ruas e nas casas");
	if (!has("srv_saude")) out.push("um posto de saúde na aldeia");
	return out;
}
function stepSocial(state, newDay) {
	if (!newDay) return;
	const alive = state.residents.filter((r) => r.alive && !r.emigrated);
	for (const r of alive.filter((x) => x.birthMonth === state.clock.month && x.birthDay === state.clock.day)) {
		const guests = alive.filter((x) => x.id !== r.id && ((r.relationships[x.id]?.friendship ?? 0) > 20 || r.parentIds.includes(x.id) || r.childIds.includes(x.id) || r.partnerId === x.id));
		shiftMood(r, 18);
		guests.forEach((g) => shiftMood(g, 7));
		addMemory(state, r, {
			type: "familia",
			summary: `Fiz ${r.age} anos rodeado de quem gosto.`,
			importance: 8,
			valence: 8,
			locationId: "praca"
		});
		addDiaryEntry(state, {
			category: "evento",
			title: `🎂 Aniversário de ${r.firstName} (${r.age} anos)`,
			text: guests.length ? `${guests.map((g) => g.firstName).join(", ")} juntaram-se na praça para cantar os parabéns a ${r.name}.` : `${r.name} celebrou o aniversário em família${state.services.some((sv) => sv.id === "srv_padaria" && !sv.permanentlyClosed) ? ", com bolo da padaria" : ""}.`,
			residentIds: [r.id, ...guests.map((g) => g.id)],
			locationId: "praca"
		});
		state.wallPosts?.unshift({
			id: `wall_bday_${state.clock.totalTicks}_${r.id}`,
			tick: state.clock.totalTicks,
			residentId: r.id,
			residentName: r.name,
			text: `Hoje faço ${r.age} anos! Obrigado a quem passou pela praça 🎂`,
			mood: Math.round(r.mood),
			likes: guests.length + 3,
			comments: guests.slice(0, 2).map((g) => ({
				residentName: g.firstName,
				text: "Parabéns! 🎉"
			}))
		});
	}
	if (state.clock.weekday === 5) {
		const hosts = alive.filter((r) => r.age >= 18);
		const host = hosts.length ? hosts[Math.floor(state.clock.totalTicks / 24) % hosts.length] : void 0;
		if (host) {
			const guests = alive.filter((x) => x.id !== host.id && (host.relationships[x.id]?.friendship ?? 0) > 15).slice(0, 4);
			if (guests.length >= 2) {
				shiftMood(host, 10);
				guests.forEach((g) => {
					shiftMood(g, 9);
					const rel = host.relationships[g.id];
					if (rel) rel.friendship = Math.min(100, rel.friendship + 3);
				});
				addDiaryEntry(state, {
					category: "evento",
					title: `Jantar em casa de ${host.firstName}`,
					text: `${guests.map((g) => g.firstName).join(", ")} jantaram em casa de ${host.name} — conversa até tarde.`,
					residentIds: [host.id, ...guests.map((g) => g.id)],
					locationId: host.homeId
				});
			}
		}
	}
	if (ensureGovernment(state).nextElectionYear === state.clock.year && state.clock.month === 10 && state.clock.day >= 5 && state.clock.day < 12) {
		if (!state.campaign || state.campaign.year !== state.clock.year) {
			const cands = [...alive].filter((r) => r.age >= 25).sort((a, b) => b.personality.extroversao + b.personality.amabilidade - (a.personality.extroversao + a.personality.amabilidade)).slice(0, 3);
			state.campaign = {
				year: state.clock.year,
				candidateIds: cands.map((c) => c.id),
				promises: Object.fromEntries(cands.map((c) => [c.id, pickOne(state, promisesFor(state))]))
			};
			addDiaryEntry(state, {
				category: "evento",
				title: "Começou a campanha para a Junta",
				text: cands.map((c) => `${c.name} promete ${state.campaign.promises[c.id]}`).join("; ") + ".",
				residentIds: cands.map((c) => c.id),
				locationId: "praca",
				isMilestone: true
			});
		} else {
			const cands = state.campaign.candidateIds.map((id) => alive.find((r) => r.id === id)).filter(Boolean);
			const speaker = cands[state.clock.day % cands.length];
			if (speaker) addDiaryEntry(state, {
				category: "evento",
				title: `Comício de ${speaker.firstName} na praça`,
				text: `Cartazes, megafone e promessa de ${state.campaign.promises[speaker.id]}. A aldeia ouviu — e opinou.`,
				residentIds: [speaker.id],
				locationId: "praca"
			});
		}
	}
	if (state.clock.month === 10 && state.clock.day > 12 && state.campaign?.year === state.clock.year) state.campaign = null;
}
// src/engine/interactions.ts
/**
* Trocas comerciais exigem pelo menos um acesso exterior funcional
* (estação de comboio, paragem/autocarro de estrada ou cais).
*/
function hasExternalTradeAccess(state) {
	return hasVisitorAccess(state);
}
/** Catálogo de bens transacionáveis e preço base por unidade (€). */
var GOODS = {
	peixe: {
		label: "peixe",
		basePrice: 3.2
	},
	marisco: {
		label: "marisco",
		basePrice: 6.5
	},
	sal: {
		label: "sal",
		basePrice: 1.1
	},
	turismo: {
		label: "pacotes de turismo",
		basePrice: 9
	},
	queijo: {
		label: "queijo",
		basePrice: 5.8
	},
	leite: {
		label: "leite",
		basePrice: 1.6
	},
	"lã": {
		label: "lã",
		basePrice: 4.2
	},
	cereais: {
		label: "cereais",
		basePrice: 1.9
	},
	"hortícolas": {
		label: "hortícolas",
		basePrice: 2.4
	},
	frutas: {
		label: "frutas",
		basePrice: 2.8
	},
	ovos: {
		label: "ovos",
		basePrice: 2.4
	},
	azeite: {
		label: "azeite",
		basePrice: 7.5
	},
	madeira: {
		label: "madeira",
		basePrice: 4.8
	},
	pedra: {
		label: "pedra e tijolo",
		basePrice: 4.2
	},
	ferro: {
		label: "minério de ferro",
		basePrice: 4.6
	},
	ferramentas: {
		label: "ferramentas e ferragens",
		basePrice: 16.5
	},
	materiais: {
		label: "materiais de obra",
		basePrice: 8.5
	},
	ervas: {
		label: "ervas medicinais",
		basePrice: 2.4
	},
	medicamentos: {
		label: "medicamentos",
		basePrice: 5.5
	},
	roupa_la: {
		label: "roupa de lã",
		basePrice: 15
	},
	moveis: {
		label: "móveis",
		basePrice: 28
	},
	pao: {
		label: "pão e broa",
		basePrice: 2.6
	},
	farinha: {
		label: "farinha",
		basePrice: 1.6
	},
	cogumelos: {
		label: "cogumelos",
		basePrice: 5.5
	},
	mel: {
		label: "mel",
		basePrice: 6.8
	}
};
/** Transporte plausível entre biomas. */
function transportBetween(from, to) {
	if (from === "costa" && to === "costa") return "barco";
	if (from === "montanha" || to === "montanha") return "comboio";
	return "autocarro";
}
var transportLabel = (t) => t === "comboio" ? "de comboio" : t === "barco" ? "de barco" : t === "autocarro" ? "de autocarro" : "de carrinha pela estrada";
/**
* Transporte que existe mesmo nesta aldeia: comboio só com estação,
* barco só com cais (e parceira costeira), autocarro só com o serviço
* aberto. Sem nada disto, a carga/pessoa vai de carrinha pela estrada
* — nunca «de comboio» numa aldeia sem estação.
*/
function realTransport(state, toBiome) {
	const preferred = transportBetween(ensureVillageProfile(state).biome, toBiome);
	const hasStation = state.locations.some((l) => l.id === "estacao_comboio");
	const hasPier = state.locations.some((l) => l.id === "cais" && l.type === "cais");
	const hasBus = state.services.some((sv) => sv.id === "srv_autocarro" && !sv.permanentlyClosed);
	if (preferred === "comboio" && hasStation) return "comboio";
	if (preferred === "barco" && hasPier) return "barco";
	if (hasBus) return "autocarro";
	if (hasStation) return "comboio";
	if (hasPier && toBiome === "costa") return "barco";
	return "carrinha";
}
/** Transporte anunciado por outra aldeia, corrigido ao que cá existe. */
function plausibleArrivalTransport(state, announced) {
	if (announced === "comboio" && !state.locations.some((l) => l.id === "estacao_comboio")) return "carrinha";
	if (announced === "barco" && !state.locations.some((l) => l.id === "cais" && l.type === "cais")) return "carrinha";
	if (announced === "autocarro" && !state.services.some((sv) => sv.id === "srv_autocarro" && !sv.permanentlyClosed)) return "carrinha";
	return announced ?? "carrinha";
}
/**
* Quem produz mesmo um bem: o serviço primário do bioma (pesca na
* costa, queijaria/celeiro/serraria fora dela) com dono/funcionários
* vivos. Turismo nasce da pensão/café. Sem serviço ou sem gente,
* não há produção nem exportação — o stock inicial dos colonos é
* provisão trazida, não peixe pescado por ninguém.
*/
function producerOf(state, good) {
	const profile = ensureVillageProfile(state);
	const isFarmGood = good === "cereais" || good === "hortícolas" || good === "frutas";
	const isLivestockGood = good === "leite" || good === "lã" || good === "ovos";
	const craftedMap = {
		ervas: ["srv_ervanaria"],
		medicamentos: ["srv_farmacia"],
		madeira: [
			"srv_serraria",
			"srv_carpintaria",
			"srv_pesca"
		],
		pedra: ["srv_pedreira"],
		ferro: ["srv_mina_ferro"],
		ferramentas: ["srv_serralharia"],
		materiais: ["srv_construcao", "srv_serralharia"],
		roupa_la: ["srv_tear"],
		moveis: ["srv_carpintaria"],
		pao: ["srv_padaria"],
		farinha: ["srv_quinta", "srv_mercado"]
	};
	const isCraftedGood = good in craftedMap;
	if (!profile.specialties.includes(good) && !isFarmGood && !isLivestockGood && !isCraftedGood) return null;
	const serviceIds = isCraftedGood ? craftedMap[good] : isFarmGood ? ["srv_quinta", "srv_pesca"] : isLivestockGood ? ["srv_pecuaria", "srv_pesca"] : good === "turismo" ? ["srv_pensao", "srv_cafe"] : ["srv_pesca"];
	for (const id of serviceIds) {
		if (id === "srv_pesca" && !profile.specialties.includes(good)) continue;
		const svc = state.services.find((sv) => sv.id === id && !sv.permanentlyClosed);
		if (!svc) continue;
		const workerIds = [svc.ownerId, ...svc.employeeIds ?? []].filter((x) => Boolean(x));
		const workerNames = [...new Set(workerIds)].map((id2) => state.residents.find((r) => r.id === id2)).filter((r) => r && r.alive && !r.emigrated).map((r) => r.name);
		if (workerNames.length > 0) return {
			serviceId: svc.id,
			serviceName: svc.name,
			workerNames
		};
	}
	return null;
}
var originText = (good, producer) => good === "peixe" || good === "marisco" ? `pescado por ${producer.workerNames.join(" e ")} (${producer.serviceName})` : `produzido por ${producer.workerNames.join(" e ")} (${producer.serviceName})`;
/** Preço com escassez: bem em falta na recetora vale mais. */
function tradePrice(good, quantity, buyerLacks, sellerSurplus) {
	const base = GOODS[good]?.basePrice ?? 3;
	const scarcity = buyerLacks ? 1.35 : 1;
	const glut = sellerSurplus > 150 ? .85 : 1;
	return Math.min(900, Math.max(5, Math.round(base * quantity * scarcity * glut)));
}
function ensureInterVillage(state) {
	ensureVillageProfile(state);
	state.interVillage ??= {
		partners: [],
		processedExchangeIds: [],
		lastTradeDayKey: "",
		lastMigrationDayKey: "",
		lastIdeaDayKey: "",
		log: [],
		totalTradeRevenue: 0,
		totalTradeSpent: 0,
		migrantsIn: 0,
		migrantsOut: 0
	};
	const iv = state.interVillage;
	iv.partners ??= [];
	iv.processedExchangeIds ??= [];
	iv.log ??= [];
	return iv;
}
function dayKey(state) {
	return `${state.clock.year}-${state.clock.month}-${state.clock.day}`;
}
function aliveResidents(state) {
	return state.residents.filter((r) => r.alive && !r.emigrated);
}
function logExchange(state, text) {
	const iv = ensureInterVillage(state);
	iv.log.unshift({
		tick: state.clock.totalTicks,
		text
	});
	iv.log = iv.log.slice(0, 30);
}
function wallAnnouncement(state, text) {
	const adults = aliveResidents(state).filter((r) => r.age >= 18);
	if (adults.length === 0) return;
	const author = [...adults].sort((a, b) => b.personality.extroversao - a.personality.extroversao)[0];
	state.wallPosts ??= [];
	state.wallPosts.unshift({
		id: `wall_troca_${state.clock.totalTicks}_${author.id}`,
		tick: state.clock.totalTicks,
		residentId: author.id,
		residentName: author.name,
		text,
		mood: Math.round(author.mood),
		likes: 4,
		comments: []
	});
	state.wallPosts = state.wallPosts.slice(0, 60);
}
/** Parceiras procedurais (fallback sem rede/sem aldeias reais). */
function proceduralPartners(state) {
	return generateNeighborVillages(state.villageProfile?.layoutFingerprint, state.clock).map((n) => ({
		id: n.id,
		name: n.name,
		biome: n.biome,
		specialties: n.specialties,
		lacks: n.lacks,
		population: n.population,
		real: false
	}));
}
function dedupePartners(partners, excludeId) {
	const byKey = /* @__PURE__ */ new Map();
	for (const p of partners) {
		if (excludeId && p.id === excludeId) continue;
		const key = `${p.name.trim().toLowerCase()}|${p.biome}`;
		const existing = byKey.get(key);
		if (!existing || p.population > existing.population) byKey.set(key, p);
	}
	return [...byKey.values()];
}
function knownPartners(state) {
	const real = dedupePartners(ensureInterVillage(state).partners.filter((p) => p.real), state.villageProfile?.id);
	if (real.length >= 4) return real;
	const bots = proceduralPartners(state);
	const seenIds = new Set(real.map((p) => p.id));
	const seenNames = new Set(real.map((p) => p.name.trim().toLowerCase()));
	const combined = [...real];
	for (const bot of bots) {
		if (combined.length >= 6 && real.length > 0) break;
		if (seenIds.has(bot.id) || seenNames.has(bot.name.trim().toLowerCase())) continue;
		seenIds.add(bot.id);
		seenNames.add(bot.name.trim().toLowerCase());
		combined.push(bot);
	}
	return combined;
}
var RECIPES = [
	{
		needs: ["peixe", "azeite"],
		name: "peixe grelhado com azeite novo"
	},
	{
		needs: ["queijo", "cereais"],
		name: "broa com queijo curado"
	},
	{
		needs: ["leite", "mel"],
		name: "leite com mel das colmeias"
	},
	{
		needs: ["cogumelos", "hortícolas"],
		name: "refogado de cogumelos da floresta"
	},
	{
		needs: ["marisco", "sal"],
		name: "mariscada de domingo"
	}
];
function stepInterVillage(state, newDay) {
	if (!newDay) return;
	const profile = ensureVillageProfile(state);
	const iv = ensureInterVillage(state);
	const pop = Math.max(1, aliveResidents(state).length);
	for (const good of profile.specialties) {
		const producer = producerOf(state, good);
		if (!producer) continue;
		const perDay = Math.min(30, producer.workerNames.length * 7);
		profile.resources[good] = Math.min(400, (profile.resources[good] ?? 0) + perDay);
	}
	for (const good of Object.keys(GOODS)) {
		const have = profile.resources[good] ?? 0;
		if (have <= 0) continue;
		const use = profile.specialties.includes(good) ? pop * .35 : pop * .5;
		profile.resources[good] = Math.max(0, Math.round(have - use));
	}
	if (chance(state, .3)) {
		const recipe = RECIPES.find((r) => r.needs.every((g) => (profile.resources[g] ?? 0) >= 8));
		if (recipe) {
			for (const g of recipe.needs) profile.resources[g] -= 6;
			for (const r of aliveResidents(state)) r.mood = Math.min(100, r.mood + 2);
			logExchange(state, `Receita nova na aldeia: ${recipe.name}.`);
			if (chance(state, .5)) addDiaryEntry(state, {
				category: "economia",
				title: `Receita nova: ${recipe.name}`,
				text: `Com produtos vindos de outras aldeias, ${state.villageName} provou ${recipe.name}. O comércio também se come.`
			});
		}
	}
	stepEntrepostoTrade(state);
	if (!iv.partners.some((p) => p.real) && iv.lastTradeDayKey !== dayKey(state) && chance(state, .45)) {
		const drafts = planOutgoingExchanges(state, proceduralPartners(state));
		for (const draft of drafts) applyOutgoingSent(state, draft, `local_${draft.id}`);
	}
}
/**
* Autonomous inter-Entreposto trade: the allocated manager communicates with
* partner Entrepostos to import goods the village lacks (filling supply gaps)
* and export surplus specialties. Runs at most once per simulated day.
*/
function stepEntrepostoTrade(state) {
	if (!hasExternalTradeAccess(state)) return {
		imported: 0,
		exported: 0
	};
	const iv = ensureInterVillage(state);
	if (!(state.locations.some((l) => l.id === "entreposto") || state.services.some((s) => s.id === "srv_entreposto" && !s.permanentlyClosed)) || !iv.managerResidentId) return {
		imported: 0,
		exported: 0
	};
	const manager = state.residents.find((r) => r.id === iv.managerResidentId && r.alive && !r.emigrated);
	if (!manager) return {
		imported: 0,
		exported: 0
	};
	const today = dayKey(state);
	if (iv.lastTradeDayKey === today) return {
		imported: 0,
		exported: 0
	};
	const profile = ensureVillageProfile(state);
	const gov = ensureGovernment(state);
	const partners = knownPartners(state).filter((p) => p.id !== profile.id);
	if (partners.length === 0) return {
		imported: 0,
		exported: 0
	};
	let imported = 0;
	let exported = 0;
	const IMPORT_BUDGET_RESERVE = 800;
	const needCandidates = Object.keys(GOODS).filter((g) => profile.lacks.includes(g) && (profile.resources[g] ?? 0) < 15 || (profile.resources[g] ?? 0) < 10).sort((a, b) => (profile.resources[a] ?? 0) - (profile.resources[b] ?? 0));
	for (const good of needCandidates) {
		const partner = partners.find((p) => p.specialties.includes(good));
		if (!partner) continue;
		const qty = 10;
		const price = tradePrice(good, qty, true, 120);
		if (gov.budget < price + IMPORT_BUDGET_RESERVE) continue;
		const label = GOODS[good]?.label ?? good;
		recordLedger(state, `Entreposto — Importação (${qty} ${label} de ${partner.name})`, -price);
		profile.resources[good] = Math.round(((profile.resources[good] ?? 0) + qty) * 100) / 100;
		iv.totalTradeSpent = Math.round(((iv.totalTradeSpent ?? 0) + price) * 100) / 100;
		logExchange(state, `${manager.name} negociou com o Entreposto de ${partner.name}: importou ${qty} de ${label} por ${eur(price)} para suprir carência da aldeia.`);
		addDiaryEntry(state, {
			category: "economia",
			title: `Entreposto importou ${label}`,
			text: `${manager.name} contactou o Entreposto de ${partner.name} e adquiriu ${qty} unidades de ${label} por ${eur(price)}.`,
			locationId: "entreposto",
			residentIds: [manager.id]
		});
		imported = 1;
		break;
	}
	for (const good of profile.specialties) {
		const stock = profile.resources[good] ?? 0;
		if (stock < 45) continue;
		const partner = partners.find((p) => p.lacks.includes(good));
		if (!partner) continue;
		const qty = 15;
		const price = tradePrice(good, qty, true, stock);
		const label = GOODS[good]?.label ?? good;
		profile.resources[good] = Math.max(0, Math.round((stock - qty) * 100) / 100);
		recordLedger(state, `Entreposto — Exportação (${qty} ${label} para ${partner.name})`, price);
		iv.totalTradeRevenue = Math.round(((iv.totalTradeRevenue ?? 0) + price) * 100) / 100;
		logExchange(state, `${manager.name} fechou negócio com o Entreposto de ${partner.name}: vendeu ${qty} de ${label} por ${eur(price)}.`);
		exported = 1;
		break;
	}
	if (imported > 0 || exported > 0) iv.lastTradeDayKey = today;
	return {
		imported,
		exported
	};
}
var draftCounter = 0;
function planOutgoingExchanges(state, partners) {
	if (!hasExternalTradeAccess(state)) return [];
	const profile = ensureVillageProfile(state);
	const iv = ensureInterVillage(state);
	const drafts = [];
	const today = dayKey(state);
	const others = partners.filter((p) => p.id !== profile.id);
	if (others.length === 0) return drafts;
	const manager = iv.managerResidentId ? state.residents.find((r) => r.id === iv.managerResidentId && r.alive && !r.emigrated) : null;
	if (iv.lastTradeDayKey !== today && manager) outer: for (const good of profile.specialties) {
		const producer = producerOf(state, good);
		if (!producer) continue;
		const stock = profile.resources[good] ?? 0;
		if (stock < 70) continue;
		for (const partner of others) {
			if (!partner.lacks.includes(good)) continue;
			const quantity = Math.min(60, Math.floor((stock - 40) / 2));
			if (quantity < 10) continue;
			drafts.push({
				id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
				kind: "comercio",
				fromVillageId: profile.id,
				fromVillageName: state.villageName,
				fromBiome: profile.biome,
				toVillageId: partner.id,
				toVillageName: partner.name,
				good,
				quantity,
				price: tradePrice(good, quantity, true, stock),
				transport: realTransport(state, partner.biome),
				originName: manager ? `Entreposto de ${state.villageName} (${manager.name})` : originText(good, producer),
				createdTick: state.clock.totalTicks
			});
			break outer;
		}
	}
	const lastMig = iv.lastMigrationDayKey;
	if ((!lastMig || Date.parse(today) - Date.parse(lastMig) >= 6048e5) && aliveResidents(state).length >= 10) {
		const candidate = aliveResidents(state).filter((r) => r.age >= 19 && r.age <= 45 && !r.isClergy && !r.partnerId && (!r.workplaceServiceId || r.personality.abertura > 75) && r.mood < 55).sort((a, b) => a.mood - b.mood)[0];
		const destination = others.filter((p) => p.population < 40).sort((a, b) => a.population - b.population)[0];
		if (candidate && destination && (!candidate.workplaceServiceId || chance(state, .6))) drafts.push({
			id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
			kind: "migracao",
			fromVillageId: profile.id,
			fromVillageName: state.villageName,
			fromBiome: profile.biome,
			toVillageId: destination.id,
			toVillageName: destination.name,
			resident: structuredClone(candidate),
			transport: realTransport(state, destination.biome),
			createdTick: state.clock.totalTicks
		});
	}
	if (iv.lastIdeaDayKey !== today && chance(state, .5)) {
		const partner = pickOne(state, others);
		const author = aliveResidents(state).filter((r) => r.age >= 16)[0];
		const news = state.recentNews?.[0];
		const ideas = [
			news ? `Contam em ${state.villageName}: ${news}` : "",
			`Em ${state.villageName} começámos a trocar ${profile.specialties[0] ?? "produtos"} com as aldeias vizinhas. Resulta!`,
			`Ideia de ${state.villageName}: festa da praça com produtos de cada bioma. Quem alinha?`,
			`Rumor de ${state.villageName}: dizem que o próximo inverno vai ser rigoroso. Preparem lenha e queijo.`
		].filter(Boolean);
		drafts.push({
			id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
			kind: "ideia",
			fromVillageId: profile.id,
			fromVillageName: state.villageName,
			fromBiome: profile.biome,
			toVillageId: partner.id,
			toVillageName: partner.name,
			text: pickOne(state, ideas),
			authorName: author?.name ?? state.villageName,
			createdTick: state.clock.totalTicks
		});
	}
	return drafts;
}
/** Aplica localmente o envio confirmado (deduz stock, marca emigrante). */
function applyOutgoingSent(state, draft, exchangeId) {
	if (!hasExternalTradeAccess(state)) return;
	const profile = ensureVillageProfile(state);
	const iv = ensureInterVillage(state);
	const today = dayKey(state);
	if (draft.kind === "comercio" && draft.good && draft.quantity) {
		const producer = producerOf(state, draft.good);
		if (!producer || (profile.resources[draft.good] ?? 0) < draft.quantity) return;
		profile.resources[draft.good] = Math.max(0, (profile.resources[draft.good] ?? 0) - draft.quantity);
		iv.lastTradeDayKey = today;
		if (exchangeId.startsWith("local_") && draft.price) {
			const producerService = state.services.find((sv) => sv.id === producer.serviceId);
			if (producerService) {
				producerService.cash = Math.round((producerService.cash + draft.price) * 100) / 100;
				producerService.dailyRevenue = Math.round((producerService.dailyRevenue + draft.price) * 100) / 100;
			}
			iv.totalTradeRevenue += draft.price;
		}
		const text = `${state.villageName} enviou ${draft.quantity} de ${GOODS[draft.good]?.label ?? draft.good}, ${originText(draft.good, producer)}, ${transportLabel(plausibleArrivalTransport(state, draft.transport))} para ${draft.toVillageName} (${eur(draft.price ?? 0)}).`;
		logExchange(state, text);
		addDiaryEntry(state, {
			category: "economia",
			title: `Exportação para ${draft.toVillageName}`,
			text
		});
		wallAnnouncement(state, `🚚 Saiu carga de ${GOODS[draft.good]?.label ?? draft.good} para ${draft.toVillageName}. O comércio entre aldeias está vivo!`);
	}
	if (draft.kind === "migracao" && draft.resident) {
		const resident = state.residents.find((r) => r.id === draft.resident.id);
		if (resident && resident.alive && !resident.emigrated) {
			const succession = emigrateResident(state, resident, draft.toVillageName);
			iv.lastMigrationDayKey = today;
			iv.migrantsOut += 1;
			const text = `${resident.name} partiu ${transportLabel(plausibleArrivalTransport(state, draft.transport))} para viver em ${draft.toVillageName}, levando memórias e saudades de ${state.villageName}.${succession.length ? ` ${succession.join(" ")}` : ""}`;
			logExchange(state, text);
			addDiaryEntry(state, {
				category: "relacao",
				title: `${resident.firstName} mudou-se para ${draft.toVillageName}`,
				text,
				residentIds: [resident.id],
				isMilestone: true
			});
			wallAnnouncement(state, `🧳 ${resident.firstName} foi viver para ${draft.toVillageName}. Boa sorte — volta para visitar!`);
		}
	}
	if (draft.kind === "ideia") {
		iv.lastIdeaDayKey = today;
		logExchange(state, `Ideia partilhada com ${draft.toVillageName}: ${draft.text ?? ""}`);
	}
}
// src/engine/simulation.ts
/** Cria o estado inicial completo (determinístico pela semente) */
function createInitialWorld(customConfig = {}, seed = 20250501, referenceDate, villageName = DEFAULT_VILLAGE_NAME, setup) {
	const config = normalizeSimulationConfig({
		...setup ? buildSetupConfig(setup.biome) : {},
		...customConfig,
		...setup ? { biome: setup.biome } : {}
	});
	const clock = createInitialClock(referenceDate);
	const weather = createInitialWeather(clock);
	const biome = config.biome ?? "costa";
	const known = [...setup?.knownLayoutFingerprints ?? [], ...generateNeighborVillages().map((n) => n.layoutFingerprint)];
	const { layoutSeed, fingerprint } = setup ? uniqueLayoutSeed(seed ^ biome.length * 0x9e3779b1, biome, known) : {
		layoutSeed: void 0,
		fingerprint: ""
	};
	const all = createInitialLocations(layoutSeed, biome);
	const foundingIds = [
		"praca",
		"casa_1",
		"casa_2",
		"cemiterio",
		"junta"
	];
	const locations = setup ? all.locations.filter((l) => foundingIds.includes(l.id)) : all.locations;
	if (setup) {
		ensureCemeteryLocation(locations, layoutSeed);
		ensureJuntaLocation(locations, layoutSeed);
	}
	const edges = setup ? buildPathNetwork(locations, biome) : all.edges;
	const everyone = createInitialResidents(all.locations, clock.year, 14);
	const colonistAges = {
		res_1: 31,
		res_2: 29,
		res_4: 34,
		res_5: 32
	};
	const residents = setup ? everyone.filter((r) => r.id in colonistAges).map((r) => {
		r.age = colonistAges[r.id];
		r.birthYear = clock.year - r.age;
		r.homeId = r.id === "res_1" || r.id === "res_2" ? "casa_1" : "casa_2";
		r.locationId = r.homeId;
		r.targetLocationId = r.homeId;
		r.workplaceServiceId = null;
		r.money = 900;
		r.profession = r.gender === "F" ? "Colona" : "Colono";
		r.lifeGoal = `Fundar ${villageName} e vê-la crescer`;
		r.childIds = [];
		r.parentIds = [];
		return r;
	}) : createInitialResidents(locations, clock.year, 14);
	if (setup) {
		for (const loc of locations) if (loc.type === "casa") loc.residentIds = residents.filter((r) => r.homeId === loc.id).map((r) => r.id);
		const colonistIds = new Set(residents.map((r) => r.id));
		for (const r of residents) for (const targetId of Object.keys(r.relationships)) if (!colonistIds.has(targetId)) delete r.relationships[targetId];
	}
	const services = setup ? [] : createInitialServices(residents, biome);
	for (const svc of services) {
		if (svc.type === "agua" || svc.type === "luz") {
			svc.utilityBilledMonthKey = `${clock.year}-${clock.month}`;
			svc.utilityBilledDayKey = `${clock.year}-${clock.month}-${clock.day}`;
		}
		if (svc.id === "srv_saude" || svc.id === "srv_escola") {
			svc.publicFundedMonthKey = `${clock.year}-${clock.month}`;
			svc.publicFundedDayKey = `${clock.year}-${clock.month}-${clock.day}`;
		}
	}
	const nowMs = Date.now();
	if (setup) residents.forEach((r, i) => {
		const o = setup.residentOverrides?.[i];
		if (o?.firstName?.trim()) {
			r.firstName = o.firstName.trim();
			r.name = `${r.firstName} ${r.lastName}`;
		}
		if (o?.temperament) r.temperament = o.temperament;
		if (o?.personality) {
			const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
			r.personality = {
				abertura: clamp(o.personality.abertura),
				conscienciosidade: clamp(o.personality.conscienciosidade),
				extroversao: clamp(o.personality.extroversao),
				amabilidade: clamp(o.personality.amabilidade),
				neuroticismo: clamp(o.personality.neuroticismo)
			};
		}
	});
	const state = {
		version: 3,
		villageName,
		seed,
		rngState: createSeed(seed),
		config,
		lastRealTimestampMs: nowMs,
		clock,
		weather,
		mapWidth: 64,
		mapHeight: 42,
		locations,
		edges,
		services,
		residents,
		visitors: [],
		activeDialogues: [],
		dialogueMemory: {
			recentFragments: [],
			recentTopics: []
		},
		rumors: [],
		activeEvents: [],
		diary: [],
		dailySummaries: [],
		newspapers: [],
		photos: [],
		destiny: {
			points: 2,
			maxPoints: 3,
			lastRegenRealMs: nowMs,
			cooldownUntilRealMs: 0,
			totalInterventions: 0
		},
		statsHistory: [],
		juntaPresidentId: null,
		counters: {
			diary: 0,
			memory: 0,
			dialogue: 0,
			rumor: 0,
			event: 0,
			house: locations.reduce((max, l) => {
				const m = /^casa_(\d+)$/.exec(l.id);
				return m ? Math.max(max, Number(m[1])) : max;
			}, 0),
			resident: maxResidentNumber(residents),
			service: services.length,
			summary: 0,
			newspaper: 0,
			photo: 0,
			visitor: 0
		},
		todayCashCirculation: 0,
		lastStatsDayKey: "",
		wallPosts: [],
		pendingDecision: null,
		lastDecisionTick: -9999,
		achievements: [],
		campaign: null,
		billboards: [],
		recentNews: [`Começa mais uma nova página na história de ${villageName}`],
		villageProfile: {
			...createVillageProfile(villageName, biome, nowMs, setup?.demonym),
			foundedYear: clock.year,
			layoutSeed,
			layoutFingerprint: fingerprint || layoutFingerprint(locations),
			...setup ? { founding: {
				nextArrivalTick: clock.totalTicks + 48,
				arrivals: 0,
				earlyEvents: 0,
				startedTick: clock.totalTicks,
				objectiveDeadlineTick: clock.totalTicks + 168,
				earlyChoiceIndex: 0
			} } : {}
		}
	};
	const ze = state.residents.find((r) => r.firstName === "Zé Manel");
	if (ze && locations.some((l) => l.id === "pesca")) addMemory(state, ze, {
		type: "trabalho",
		summary: "A última madrugada no mar rendeu bom robalo fresco.",
		importance: 6,
		valence: 7,
		locationId: "pesca"
	});
	const antonio = state.residents.find((r) => r.firstName === "António");
	if (antonio && locations.some((l) => l.id === "cafe")) addMemory(state, antonio, {
		type: "social",
		summary: "A esplanada do Café Atlântico encheu no fim de semana passado.",
		importance: 5,
		valence: 6,
		locationId: "cafe"
	});
	addDiaryEntry(state, {
		category: "evolucao",
		title: `Início da crónica de ${villageName}`,
		text: setup ? `Dois casais de colonos ${state.villageProfile?.demonym ?? ""} fundaram ${villageName}: uma praça, duas casas e nenhum serviço ainda. Objetivo dos primeiros 7 dias: água, luz e saúde — um pedido à Junta por dia e prémio do subsídio legislativo se cumprir a tempo. O orçamento inicial da Junta inclui 900€ desse subsídio; novos colonos chegam já nos primeiros dias.` : `Arranca a simulação autónoma do Kinvale: ${residents.length} ${state.villageProfile?.demonym ?? "habitantes"} e ${services.length} serviços ativos.`,
		locationId: "praca",
		isMilestone: true
	});
	ensureResidentArrivals(state);
	stepEconomy(state, false);
	for (const r of state.residents) decideNextAction(r, state);
	ensureReflections(state, 168);
	ensureWallPosts(state);
	ensureGovernment(state);
	ensureAutoEntreposto(state);
	if (setup && state.government) {
		state.government.budget = 2400;
		recordFoundingLegislativeSubsidy(state);
	}
	ensureEducation(state);
	ensureBillboards(state, false);
	backfillAchievements(state);
	stepEvolution(state, true);
	generateDailySummary(state, state.clock.year, state.clock.month, state.clock.day);
	return state;
}
/** Avança a simulação em exatamente 1 hora simulada (1 tick) */
function stepTick(state, opts) {
	const prevYear = state.clock.year;
	const prevMonth = state.clock.month;
	const prevDay = state.clock.day;
	ensureFoundedYear(state);
	const prevGeneration = generationForTicks(state.clock.totalTicks).generation;
	const { newDay, newMonth, holidayStarted, holidayPostponedNow } = advanceClock(state.clock, state.weather.isSevereStorm, state.weather.realSunriseHour, state.weather.realSunsetHour);
	if (newDay) {
		generateDailySummary(state, prevYear, prevMonth, prevDay);
		decayRelationships(state);
		reflectWeekly(state);
		const lastEd = state.newspapers[0];
		const staleNews = !lastEd || Date.UTC(state.clock.year, state.clock.month - 1, state.clock.day) - Date.UTC(lastEd.year, lastEd.month - 1, lastEd.day) > 6912e5;
		if (state.clock.weekday === 1 || staleNews) generateWeeklyNewspaper(state);
	}
	{
		const gen = generationForTicks(state.clock.totalTicks);
		if (gen.generation > prevGeneration) addDiaryEntry(state, {
			category: "evolucao",
			title: `Começa a ${ordinalGeneration(gen.generation)} geração de ${state.villageName}`,
			text: `Vinte e cinco anos depois, ${state.villageName} entra na sua ${ordinalGeneration(gen.generation)} geração (ano ${gen.yearsSinceFounding} desde a fundação). Os filhos dos fundadores são agora os mais velhos da terra, e os ${demonymOf(state)} mais novos herdam as casas, os ofícios e as histórias.`,
			locationId: "praca",
			isMilestone: true
		});
	}
	if (holidayStarted) addDiaryEntry(state, {
		category: "evento",
		title: `Hoje celebra-se ${holidayStarted}`,
		text: state.clock.holidayPostponed ? `As celebrações ao ar livre de ${holidayStarted} foram adiadas devido ao temporal.` : `${state.villageName} veste-se a rigor: as celebrações de ${holidayStarted} são na Praça da Aldeia.`,
		locationId: "praca"
	});
	else if (holidayPostponedNow && state.clock.activeHoliday) addDiaryEntry(state, {
		category: "tempo",
		title: `${state.clock.activeHoliday} adiada pelo mau tempo`,
		text: `O vento e a chuva forte obrigaram a adiar os festejos exteriores de ${state.clock.activeHoliday}.`,
		locationId: "praca"
	});
	const weatherRes = stepWeather(state);
	if (weatherRes.changed && weatherRes.condition === "temporal") addDiaryEntry(state, {
		category: "tempo",
		title: `Temporal aproximou-se de ${state.villageName}`,
		text: `O céu carregou-se sobre o Atlântico com vento de ${Math.round(state.weather.windKmh)} km/h e chuva intensa.`,
		locationId: state.locations.some((l) => l.id === "praia") ? "praia" : "praca"
	});
	stepVisitors(state, newDay);
	stepEvents(state, newDay);
	stepLifecycle(state, newDay, newMonth);
	stepFounding(state, newDay);
	stepCommunityGarden(state, newDay);
	stepEducation(state, newDay);
	stepEconomy(state, newDay);
	stepStaffing(state, newDay);
	for (const r of state.residents) {
		if (!r.alive || r.emigrated) continue;
		updateNeeds(r, state);
		decideNextAction(r, state);
	}
	stepSocial(state, newDay);
	stepAchievements(state, newDay);
	stepLottery(state, newDay);
	stepVillageProblems(state, newDay);
	stepDecisions(state, newDay);
	stepWall(state, newDay);
	stepBillboards(state, newDay);
	stepInterVillage(state, newDay);
	if (!opts?.skipDialogues) stepDialogues(state);
	stepEvolution(state, newDay);
}
/** Avança N horas simuladas de uma só vez */
function stepTicks(state, count, opts) {
	const safeCount = Math.max(1, Math.min(43800, Math.floor(count)));
	const keepLast = opts?.skipDialoguesBeforeLast;
	for (let i = 0; i < safeCount; i++) stepTick(state, keepLast !== void 0 && i < safeCount - keepLast ? { skipDialogues: true } : void 0);
}
// src/engine/serverSim.ts
/**
* Teto por corrida e por aldeia: 31 dias simulados (31 horas reais
* devidas). Se o agendamento falhar mais tempo, o resto fica devido
* para a corrida seguinte — a âncora só anda os ticks corridos.
* Mantém cada invocação curta e dentro dos limites gratuitos.
*/
var SERVER_SIM_MAX_TICKS_PER_RUN = 744;
/** Ticks devidos desde a âncora real (0 se a aldeia está «em dia»). */
function owedTicks(state, nowMs) {
	const anchor = state.lastRealTimestampMs;
	if (!Number.isFinite(anchor) || anchor <= 0) return 0;
	const elapsed = nowMs - anchor;
	if (elapsed < 15e4) return 0;
	return Math.floor(elapsed / REAL_MS_PER_SIMULATED_HOUR);
}
/**
* Avança a aldeia no servidor até `nowMs` (com teto por corrida).
* Muta `state` (cópia vinda da Neon) e devolve o que correu.
* Sem browser: nada aqui toca em window/document/localStorage.
*/
function advanceVillageOnServer(state, nowMs, maxTicks = 744) {
	state.visitors = Array.isArray(state.visitors) ? state.visitors : [];
	state.wallPosts = Array.isArray(state.wallPosts) ? state.wallPosts : [];
	state.newspapers = Array.isArray(state.newspapers) ? state.newspapers : [];
	state.dailySummaries = Array.isArray(state.dailySummaries) ? state.dailySummaries : [];
	state.statsHistory = Array.isArray(state.statsHistory) ? state.statsHistory : [];
	state.achievements = Array.isArray(state.achievements) ? state.achievements : [];
	state.billboards = Array.isArray(state.billboards) ? state.billboards : [];
	state.photos = [];
	state.config = normalizeSimulationConfig(state.config);
	normalizeLegacyTimeState(state, nowMs);
	ensureVillageProfile(state);
	if (Array.isArray(state.locations) && state.locations.length > 0) {
		const seed = state.villageProfile?.layoutSeed ?? (() => {
			const identity = state.villageProfile?.id ?? state.villageName ?? "aldeia";
			let h = 0x811c9dc5;
			for (let i = 0; i < identity.length; i++) h = Math.imul(h ^ identity.charCodeAt(i), 16777619);
			return (h >>> 0) % 1e5 + 1;
		})();
		const juntaCreated = ensureJuntaLocation(state.locations, seed);
		const reorganized = reorganizeLocationsToLotPlan(state.locations, seed);
		if (juntaCreated && reorganized.moved === 0) reorganized.movedIds.push("junta");
		if (state.villageProfile) {
			const seedAssigned = state.villageProfile.layoutSeed === void 0;
			state.villageProfile.layoutSeed ??= seed;
			if (seedAssigned || juntaCreated || reorganized.moved > 0) state.villageProfile.layoutFingerprint = layoutFingerprint(state.locations);
		}
		if (reorganized.moved === 0 && Array.isArray(state.edges) && (juntaCreated || hasDiagonalStreets(state.edges))) state.edges = buildPathNetwork(state.locations, state.villageProfile?.biome ?? state.config?.biome ?? "costa");
		if (reorganized.moved > 0) {
			snapPeopleToMovedLocations(state.locations, reorganized.movedIds, state.residents ?? []);
			snapPeopleToMovedLocations(state.locations, reorganized.movedIds, state.visitors ?? []);
			state.edges = buildPathNetwork(state.locations, state.villageProfile?.biome ?? state.config?.biome ?? "costa");
			state.diary = Array.isArray(state.diary) ? state.diary : [];
			state.recentNews = Array.isArray(state.recentNews) ? state.recentNews : [];
			state.counters = state.counters ?? {};
			state.counters.diary ??= state.diary.length;
			addDiaryEntry(state, {
				category: "evolucao",
				title: "Aldeia reorganizada por lotes",
				text: `A Junta reorganizou a aldeia pelo plano de lotes: ${reorganized.moved} edifício(s) mudaram para o lote da sua zona — comércio à volta da praça, casas nas fileiras de habitação, cemitério ao lado da igreja, estação e paragem juntas na saída este, apartamentos nas pontas e a Junta a fechar a avenida central com a praça na outra ponta — nenhum edifício em cima das estradas. Ninguém perdeu a casa nem o trabalho: moradores e serviços ficaram os mesmos, só o mapa ficou arrumado, com ruas e respiro entre edifícios.`,
				locationId: "praca",
				isMilestone: true
			});
		}
	}
	ensureGovernment(state);
	ensureEducation(state);
	ensureWallPosts(state);
	backfillAchievements(state);
	const owed = owedTicks(state, nowMs);
	const ticksRun = Math.min(owed, Math.max(0, Math.floor(maxTicks)));
	if (ticksRun > 0) {
		stepTicks(state, ticksRun, { skipDialoguesBeforeLast: 24 });
		state.lastRealTimestampMs += ticksRun * REAL_MS_PER_SIMULATED_HOUR;
	}
	return {
		ticksRun,
		owedBefore: owed,
		totalTicks: state.clock.totalTicks
	};
}
export { SERVER_SIM_MAX_TICKS_PER_RUN, advanceVillageOnServer, createInitialWorld, owedTicks };
