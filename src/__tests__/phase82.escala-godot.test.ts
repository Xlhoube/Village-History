import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('phase82 escala Godot', () => {
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  it('bonecos menores que edifícios', () => {
    const person = Number(gd.match(/PERSON_SCALE := ([\d.]+)/)?.[1])
    expect(person * 84).toBeLessThan(52) // adulto ~46px
    expect(gd).toContain('CHILD_SCALE')
    expect(gd).toContain('maxf(size.y * 1.95, 112.0)') // serviço >=112px
    expect(gd).toContain('clampf(size.x / 118.0, 0.60, 0.82)') // casa maior
  })
  it('nomes legíveis e dentro do mapa', () => {
    expect(gd).toContain('-1, 16')
    expect(gd).toContain('clampf(p.x, 4.0')
  })
})
