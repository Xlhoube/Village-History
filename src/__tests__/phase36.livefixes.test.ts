import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { isLikelyBlankPhotoDataUrl, migrateWorldState } from '../engine/persistence'
import { ensureWallPosts, stepWall } from '../engine/wall'
import { ensureReflections, reflectWeekly } from '../agents/memory'
import { ACHIEVEMENT_DEFS, backfillAchievements } from '../engine/achievements'
import { baselineSkill } from '../agents/skills'

describe('correções ao vivo: mural/reflexão/marcos/fotos/competências', () => {
  it('save antigo ano 2: backfill de mural, reflexões, marcos e competências variadas', () => {
    const w = createInitialWorld({}, 5, new Date('2026-12-22T08:00:00'))
    const raw = JSON.parse(JSON.stringify(w))
    raw.clock.totalTicks = 24 * 380
    raw.clock.year = 2
    raw.wallPosts = []
    raw.achievements = []
    raw.residents.forEach((r: any) => { r.reflections = []; r.skillLevel = 70; r.memories = [] })
    raw.photos = [
      { id:'blank', dateKey:'2-07-23', label:'23/07/2', year:2, month:7, day:23, dataUrl:'data:image/jpeg;base64,'+'A'.repeat(900), caption:'em branco' },
      { id:'real', dateKey:'2-07-25', label:'25/07/2', year:2, month:7, day:25, dataUrl:'data:image/jpeg;base64,'+'B'.repeat(9000), caption:'real' },
    ]
    const m = migrateWorldState(raw)
    expect(m.wallPosts!.length).toBeGreaterThanOrEqual(6)
    expect(m.residents.filter(r=>r.alive&&r.lifeStage!=='bebe').every(r=>(r.reflections?.length??0)>0)).toBe(true)
    expect(m.achievements!.some(a=>a.id==='ano1')).toBe(true)
    expect(m.photos.map(p=>p.id)).toEqual(['real'])
    const skills = m.residents.map(r=>r.skillLevel!)
    expect(new Set(skills.map(s=>Math.round(s))).size).toBeGreaterThan(6)
    expect(skills.every(s=>s===70)).toBe(false)
    expect(Math.max(...skills)-Math.min(...skills)).toBeGreaterThan(25)
  })

  it('mural gera posts todos os dias e backfill não duplica', () => {
    const w = createInitialWorld({}, 11, new Date('2026-12-22T08:00:00'))
    expect(w.wallPosts!.length).toBeGreaterThanOrEqual(6)
    const before = w.wallPosts!.length
    expect(ensureWallPosts(w)).toBe(0)
    expect(w.wallPosts!.length).toBe(before)
    w.wallPosts = []
    stepTicks(w, 24)
    expect(w.wallPosts!.length).toBeGreaterThanOrEqual(2)
    const day = Math.floor(w.clock.totalTicks/24)
    const ids = w.wallPosts!.filter(p=>Math.floor(p.tick/24)===day).map(p=>p.residentId)
    expect(new Set(ids).size).toBe(ids.length)
    stepWall(w, true) // mesmo dia: não duplica autores
    const ids2 = w.wallPosts!.filter(p=>Math.floor(p.tick/24)===day).map(p=>p.residentId)
    expect(new Set(ids2).size).toBe(ids2.length)
  })

  it('reflexão surge mesmo sem memórias recentes e respeita cadência semanal', () => {
    const w = createInitialWorld({}, 9, new Date('2026-12-22T08:00:00'))
    w.residents.forEach(r=>{ r.reflections=[]; r.memories=[] })
    expect(ensureReflections(w)).toBeGreaterThan(0)
    expect(w.residents[0].reflections![0].text.length).toBeGreaterThan(20)
    expect(reflectWeekly(w)).toBe(0) // acabou de refletir
    w.clock.totalTicks += 24*7
    expect(reflectWeekly(w)).toBeGreaterThan(0)
  })

  it('marcos têm progresso para a secção visível e backfill silencioso', () => {
    const w = createInitialWorld({}, 4, new Date('2026-12-22T08:00:00'))
    w.clock.totalTicks = 24*400
    const diaryBefore = w.diary.length
    expect(backfillAchievements(w)).toBeGreaterThan(0)
    expect(w.diary.length).toBe(diaryBefore)
    for (const def of ACHIEVEMENT_DEFS) {
      const [current,target] = def.progress(w)
      expect(target).toBeGreaterThan(0)
      expect(current).toBeGreaterThanOrEqual(0)
    }
  })

  it('competência varia com idade/experiência e foto sólida é detetada', () => {
    const w = createInitialWorld({}, 3, new Date('2026-12-22T08:00:00'))
    const young = { ...w.residents[0], age:19, educationLevel:1 }
    const veteran = { ...w.residents[0], age:58, educationLevel:3 }
    expect(baselineSkill(veteran)).toBeGreaterThan(baselineSkill(young)+15)
    expect(isLikelyBlankPhotoDataUrl('data:image/jpeg;base64,'+'A'.repeat(800))).toBe(true)
    expect(isLikelyBlankPhotoDataUrl('data:image/jpeg;base64,'+'A'.repeat(9000))).toBe(false)
    expect(isLikelyBlankPhotoDataUrl(undefined)).toBe(true)
  })
})
