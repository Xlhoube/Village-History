import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { ensureGovernment } from '../engine/government'
import { stepDecisions } from '../engine/decisions'
import {
  captureBaseline,
  computeGini,
  runDemocraticElection,
  runImpeachmentMotion,
  stepAutonomousTaxPolicy,
  stepImpeachmentCheck,
  stepOutcomeEvaluations,
} from '../engine/autonomy'
import { spawnBaby } from '../engine/lifecycle'
import { migrateWorldState } from '../engine/persistence'
import { stepEvents } from '../engine/events'

describe('Democracia autónoma da aldeia', () => {
  it('ativa autonomia total por omissão em aldeias novas e migradas', () => {
    const w = createInitialWorld({}, 151, new Date('2026-12-25T09:00:00'))
    expect(ensureGovernment(w).autonomyMode).toBe(true)
    const raw = JSON.parse(JSON.stringify(w))
    delete raw.government.autonomyMode
    delete raw.government.presidentApproval
    const m = migrateWorldState(raw)
    expect(ensureGovernment(m).autonomyMode).toBe(true)
    expect(ensureGovernment(m).presidentApproval).toBe(60)
  })

  it('Assembleia vota autonomamente pedidos pendentes sem intervenção do utilizador', () => {
    const w = createInitialWorld({}, 152, new Date('2026-12-25T09:00:00'))
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    stepDecisions(w, true)
    expect(w.pendingDecision).not.toBeNull()
    expect(w.pendingDecision?.publicOpinion).toBeTruthy()
    const voteTick = w.pendingDecision!.voteTick!
    w.clock.totalTicks = voteTick
    stepDecisions(w, false)
    expect(w.pendingDecision).toBeNull()
    const votes = ensureGovernment(w).autonomousVotes ?? []
    expect(votes.length).toBeGreaterThanOrEqual(1)
    expect(votes[0].votesFor + votes[0].votesAgainst + votes[0].abstentions).toBeGreaterThan(0)
    expect(votes[0].baseline).toBeTruthy()
    expect(w.diary.some((d) => d.title.startsWith('Assembleia decidiu:'))).toBe(true)
  })

  it('avaliação real regista sucessos e falhas e ajusta aprovação do Presidente', () => {
    const w = createInitialWorld({}, 153, new Date('2026-12-25T09:00:00'))
    const gov = ensureGovernment(w)
    const presId = w.residents.find((r) => r.alive && !r.emigrated && r.age >= 25)!.id
    w.juntaPresidentId = presId
    gov.presidentElectedYear = w.clock.year
    gov.presidentApproval = 60

    const padaria = w.services.find((s) => !s.permanentlyClosed)!
    padaria.cash = 180
    gov.autonomousVotes = [
      {
        id: 'vote_ok',
        tick: 10,
        title: 'Apoiar padaria local',
        kind: 'subsidio_servico',
        decision: 'aprovado',
        cost: 250,
        votesFor: 6,
        votesAgainst: 2,
        abstentions: 0,
        turnoutPct: 88,
        presidentId: presId,
        presidentName: 'Teste',
        presidentStance: 'sim',
        summary: 'Aprovado.',
        topVoices: [],
        targetId: padaria.id,
        baseline: captureBaseline(w, padaria.id),
        evaluateAfterTick: w.clock.totalTicks,
      },
    ]
    stepOutcomeEvaluations(w)
    expect(gov.autonomousVotes[0].evaluation?.verdict).toBe('sucesso')
    expect(gov.presidentApproval).toBeGreaterThan(60)
    expect(gov.presidentGoodDecisions).toBe(1)

    // Agora simula uma falha clara
    const failingSvc = w.services.find((s) => s.id !== padaria.id)!
    failingSvc.cash = 0
    failingSvc.insolvencyDays = 4
    failingSvc.permanentlyClosed = true
    gov.autonomousVotes.unshift({
      id: 'vote_fail',
      tick: 20,
      title: 'Salvar negócio inviável',
      kind: 'subsidio_servico',
      decision: 'aprovado',
      cost: 250,
      votesFor: 5,
      votesAgainst: 3,
      abstentions: 0,
      turnoutPct: 85,
      presidentId: presId,
      presidentName: 'Teste',
      presidentStance: 'sim',
      summary: 'Aprovado.',
      topVoices: [],
      targetId: failingSvc.id,
      baseline: captureBaseline(w, failingSvc.id),
      evaluateAfterTick: w.clock.totalTicks,
    })
    const beforeFail = gov.presidentApproval!
    stepOutcomeEvaluations(w)
    expect(gov.autonomousVotes[0].evaluation?.verdict).toBe('falha')
    expect(gov.presidentApproval!).toBeLessThan(beforeFail)
    expect(gov.presidentBadDecisions).toBe(1)
    expect(w.diary.some((d) => d.title.includes('Balanço (falha):'))).toBe(true)
  })

  it('política fiscal autónoma vota subida/descida do imposto local', () => {
    const w = createInitialWorld({}, 154, new Date('2026-12-25T09:00:00'))
    const gov = ensureGovernment(w)
    gov.budget = 2800
    gov.taxRate = 0.12
    gov.lastTaxReviewTick = -9999
    const rec = stepAutonomousTaxPolicy(w)
    expect(rec).not.toBeNull()
    expect(rec!.kind).toBe('imposto')
    expect(rec!.title).toContain('12% → 10%')
  })

  it('eleições multipartidárias e moção de censura destituem presidente impopular', () => {
    const w = createInitialWorld({}, 155, new Date('2026-12-25T09:00:00'))
    const gov = ensureGovernment(w)
    w.clock.year = 2027
    w.clock.month = 10
    w.clock.day = 12
    stepEvents(w, true)
    const firstPresident = w.juntaPresidentId!
    expect(firstPresident).toBeTruthy()
    expect((gov.electionHistory ?? []).length).toBeGreaterThanOrEqual(1)
    expect(gov.electionHistory![0].candidates.length).toBeGreaterThanOrEqual(2)

    // Torna o presidente muito impopular e dispara verificação de censura
    gov.presidentApproval = 18
    gov.presidentBadDecisions = 3
    gov.lastImpeachmentTick = -9999
    stepImpeachmentCheck(w, true)
    expect(w.juntaPresidentId).not.toBe(firstPresident)
    expect(w.juntaPresidentId).toBeTruthy()
    expect((gov.electionHistory ?? []).some((e) => e.kind === 'mocao_censura')).toBe(true)
    expect((gov.electionHistory ?? []).some((e) => e.kind === 'eleicao_antecipada')).toBe(true)

    // Teste direto de runImpeachmentMotion com alta aprovação mantém o presidente
    gov.presidentApproval = 88
    gov.presidentBadDecisions = 0
    const keepId = w.juntaPresidentId!
    const motion = runImpeachmentMotion(w)
    expect(motion).not.toBeNull()
    expect(w.juntaPresidentId).toBe(keepId)
  })

  it('eleição direta produz resultados e Gini está no intervalo [0, 1]', () => {
    const w = createInitialWorld({}, 156, new Date('2026-12-25T09:00:00'))
    const res = runDemocraticElection(w, 'eleicao')
    expect(res).not.toBeNull()
    expect(res!.record.totalVoters).toBeGreaterThan(0)
    const g = computeGini(w)
    expect(g).toBeGreaterThanOrEqual(0)
    expect(g).toBeLessThanOrEqual(1)
  })

  it('herança comportamental Big Five em spawnBaby reflete os pais', () => {
    const w1 = createInitialWorld({}, 157, new Date('2026-12-25T09:00:00'))
    const w2 = createInitialWorld({}, 157, new Date('2026-12-25T09:00:00'))
    const highMother = w1.residents.find((r) => r.gender === 'F')!
    const highFather = w1.residents.find((r) => r.gender === 'M')!
    highMother.personality.amabilidade = 95
    highFather.personality.amabilidade = 95
    const lowMother = w2.residents.find((r) => r.gender === 'F')!
    const lowFather = w2.residents.find((r) => r.gender === 'M')!
    lowMother.personality.amabilidade = 15
    lowFather.personality.amabilidade = 15
    const babyHigh = spawnBaby(w1, highMother, highFather)
    const babyLow = spawnBaby(w2, lowMother, lowFather)
    expect(babyHigh.personality.amabilidade).toBeGreaterThan(babyLow.personality.amabilidade)
  })

  it('simulação autónoma de 90 dias corre sem intervenção e sem erros', () => {
    const w = createInitialWorld({}, 158, new Date('2026-12-25T09:00:00'))
    stepTicks(w, 24 * 90)
    const gov = ensureGovernment(w)
    expect(gov.budget).toBeGreaterThanOrEqual(0)
    expect((gov.autonomousVotes ?? []).length).toBeGreaterThanOrEqual(1)
    expect((gov.autonomousVotes ?? []).some((v) => v.evaluation != null)).toBe(true)
    expect(w.residents.filter((r) => r.alive && !r.emigrated).length).toBeGreaterThan(0)
  }, 30000)

  it('UI do Governo apresenta autonomia, aprovação e preserva regras existentes', () => {
    const modal = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(modal).toContain('Autonomia total')
    expect(modal).toContain('Aprovação popular')
    expect(modal).toContain('Votações & Avaliações da Aldeia')
    expect(modal).not.toContain('Problemas detetados')
    expect(modal).not.toContain('O teu papel')
    expect(modal).not.toContain('Deliberações recentes')
    expect(modal).not.toContain('Satisfação fiscal')
  })
})
