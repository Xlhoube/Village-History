// Marcos/conquistas da aldeia
import type { WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { BUDGET_CAP, ensureGovernment } from './government'

export const ACHIEVEMENT_CENTRAL_GOV_GRANT = 200
export type AchievementTier = 1 | 2 | 3 | 4
export const ACHIEVEMENT_TIER_LABEL: Record<AchievementTier, string> = {
  1: '🥉 Tier 1',
  2: '🥈 Tier 2',
  3: '🥇 Tier 3',
  4: '💎 Tier 4',
}
export interface AchievementDef {
  id: string
  tier: AchievementTier
  reward: number
  title: string
  description: string
  test: (w: WorldState) => boolean
  progress: (w: WorldState) => [number, number]
}
const alive = (w: WorldState) => w.residents.filter((r) => r.alive && !r.emigrated).length
const maxMoney = (w: WorldState) => Math.max(0, ...w.residents.filter((r) => r.alive).map((r) => r.money))
const daysPassed = (w: WorldState) => Math.floor(w.clock.totalTicks / 24)
/** Nascimento a sério: anúncio de gravidez («esperam um bebé») não conta. */
export const hasRealBirth = (w: WorldState) => w.diary.some((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento de'))

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  // Tier 1 — arranque (objetivos baixos, prémios 75€–100€)
  { id: 'pop8', tier: 1, reward: 75, title: 'Primeiros vizinhos', description: '8 residentes vivos', test: (w) => alive(w) >= 8, progress: (w) => [alive(w), 8] },
  { id: 'jornal3', tier: 1, reward: 75, title: 'Primeiras edições', description: '3 edições da Gazeta', test: (w) => w.newspapers.length >= 3, progress: (w) => [w.newspapers.length, 3] },
  { id: 'album3', tier: 1, reward: 75, title: 'Primeiras memórias', description: '3 fotos diárias no álbum', test: (w) => w.photos.length >= 3, progress: (w) => [w.photos.length, 3] },
  { id: 'mural5', tier: 1, reward: 75, title: 'Primeiras conversas', description: '5 posts no mural', test: (w) => (w.wallPosts?.length ?? 0) >= 5, progress: (w) => [w.wallPosts?.length ?? 0, 5] },
  { id: 'rico1500', tier: 1, reward: 100, title: 'Primeiras poupanças', description: 'Um residente passou dos 1.500€', test: (w) => maxMoney(w) >= 1500, progress: (w) => [Math.min(1500, maxMoney(w)), 1500] },
  { id: 'presidente', tier: 1, reward: 100, title: 'Junta eleita', description: 'Há presidente da Junta', test: (w) => Boolean(w.juntaPresidentId), progress: (w) => [w.juntaPresidentId ? 1 : 0, 1] },
  { id: 'primeiro_casamento', tier: 1, reward: 100, title: 'Primeiro casamento', description: 'Celebrou-se um casamento', test: (w) => w.diary.some((d) => d.category === 'casamento'), progress: (w) => [w.diary.some((d) => d.category === 'casamento') ? 1 : 0, 1] },
  { id: 'primeiro_bebe', tier: 1, reward: 100, title: 'Primeiro bebé', description: 'Nasceu uma criança na aldeia', test: (w) => hasRealBirth(w), progress: (w) => [hasRealBirth(w) ? 1 : 0, 1] },

  // Tier 2 — consolidação (objetivos médios, prémios 150€–200€)
  { id: 'pop20', tier: 2, reward: 200, title: 'Aldeia a crescer', description: '20 residentes vivos', test: (w) => alive(w) >= 20, progress: (w) => [alive(w), 20] },
  { id: 'jornal10', tier: 2, reward: 150, title: 'Gazeta consolidada', description: '10 edições da Gazeta', test: (w) => w.newspapers.length >= 10, progress: (w) => [w.newspapers.length, 10] },
  { id: 'album7', tier: 2, reward: 150, title: 'Semana em imagens', description: '7 fotos diárias no álbum', test: (w) => w.photos.length >= 7, progress: (w) => [w.photos.length, 7] },
  { id: 'mural20', tier: 2, reward: 150, title: 'Mural animado', description: '20 posts no mural', test: (w) => (w.wallPosts?.length ?? 0) >= 20, progress: (w) => [w.wallPosts?.length ?? 0, 20] },
  { id: 'ano1', tier: 2, reward: 200, title: 'Um ano de história', description: 'A crónica fez um ano', test: (w) => w.clock.totalTicks >= 24 * 365, progress: (w) => [Math.min(365, daysPassed(w)), 365] },
  { id: 'rico', tier: 2, reward: 200, title: 'Prosperidade', description: 'Um residente passou dos 5.000€', test: (w) => maxMoney(w) >= 5000, progress: (w) => [Math.min(5000, maxMoney(w)), 5000] },

  // Tier 3 — maturidade (objetivos altos, prémios 300€–350€)
  { id: 'pop30', tier: 3, reward: 350, title: 'Quase uma vila', description: '30 residentes vivos', test: (w) => alive(w) >= 30, progress: (w) => [alive(w), 30] },
  { id: 'jornal30', tier: 3, reward: 300, title: 'Arquivo da Gazeta', description: '30 edições da Gazeta', test: (w) => w.newspapers.length >= 30, progress: (w) => [w.newspapers.length, 30] },
  { id: 'album30', tier: 3, reward: 300, title: 'Álbum histórico', description: '30 fotos diárias no álbum', test: (w) => w.photos.length >= 30, progress: (w) => [w.photos.length, 30] },
  { id: 'mural60', tier: 3, reward: 300, title: 'Praça faladora', description: '60 posts no mural', test: (w) => (w.wallPosts?.length ?? 0) >= 60, progress: (w) => [w.wallPosts?.length ?? 0, 60] },
  { id: 'ano5', tier: 3, reward: 350, title: 'Cinco anos de crónica', description: '5 anos de história', test: (w) => w.clock.totalTicks >= 24 * 365 * 5, progress: (w) => [Math.min(365 * 5, daysPassed(w)), 365 * 5] },
  { id: 'rico15000', tier: 3, reward: 350, title: 'Fortuna local', description: 'Um residente passou dos 15.000€', test: (w) => maxMoney(w) >= 15000, progress: (w) => [Math.min(15000, maxMoney(w)), 15000] },

  // Tier 4 — legado (objetivos muito altos, prémios 500€–600€)
  { id: 'pop50', tier: 4, reward: 500, title: 'Vila florescente', description: '50 residentes vivos', test: (w) => alive(w) >= 50, progress: (w) => [alive(w), 50] },
  { id: 'ano10', tier: 4, reward: 500, title: 'Uma década de história', description: '10 anos de história', test: (w) => w.clock.totalTicks >= 24 * 365 * 10, progress: (w) => [Math.min(365 * 10, daysPassed(w)), 365 * 10] },
  { id: 'rico50000', tier: 4, reward: 600, title: 'Mecenas da terra', description: 'Um residente passou dos 50.000€', test: (w) => maxMoney(w) >= 50000, progress: (w) => [Math.min(50000, maxMoney(w)), 50000] },
]

export function stepAchievements(state: WorldState, newDay: boolean, silent = false): number {
  if (!newDay) return 0
  state.achievements ??= []
  let n = 0
  for (const d of ACHIEVEMENT_DEFS) {
    if (state.achievements.some((a) => a.id === d.id) || !d.test(state)) continue
    state.achievements.unshift({ id: d.id, title: d.title, description: d.description, tick: state.clock.totalTicks })
    n++
    if (!silent) {
      const gov = ensureGovernment(state)
      gov.budget = Math.min(BUDGET_CAP, Math.round((gov.budget + d.reward) * 100) / 100)
      gov.ledger = gov.ledger ?? []
      gov.ledger.unshift({ tick: state.clock.totalTicks, label: `Governo Central — Marco: ${d.title}`, amount: d.reward })
      addDiaryEntry(state, {
        category: 'evolucao',
        title: `🏆 Marco (${ACHIEVEMENT_TIER_LABEL[d.tier]}): ${d.title}`,
        text: `${d.description} (+${d.reward}€ do Governo Central para a Junta)`,
        isMilestone: true,
      })
    }
  }
  return n
}
/** Saves antigos: desbloquear já o que a história passada já cumpriu, sem spam no diário. */
export function backfillAchievements(state: WorldState): number {
  // Saves antigos desbloquearam «Primeiro bebé» só com a gravidez: retirar até nascer mesmo.
  if (!hasRealBirth(state)) state.achievements = (state.achievements ?? []).filter((a) => a.id !== 'primeiro_bebe')
  return stepAchievements(state, true, true)
}
export const ACHIEVEMENT_TOTAL = ACHIEVEMENT_DEFS.length
