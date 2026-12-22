// .61: árvores a balancear bem visível de dia e de noite (piso de
// amplitude mesmo com vento fraco) e limites do mapa sem zona
// cinzenta — horizonte de terreno/água + clamp de pan por zoom/aspeto.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
const ambient = readFileSync('src/world/renderer/ambient.ts', 'utf8')

describe('phase104 árvores visíveis e limites sem cinzento', () => {
  it('balanço suave natural, copa desloca-se um pouco, dia e noite', () => {
    expect(three).toContain('const swayAmp = 0.02 + Math.pow(Math.min(plan.gust, 1.3), 1.6) * 0.055')
    expect(three).toContain('crown.mesh.position.x = crown.bx - bend * 2.0 * crown.lift')
    expect(three).toContain('crown.mesh.rotation.x =')
    // gust não depende da hora: à noite o balanço é o mesmo
    expect(ambient).toContain('clamp(w.windKmh / 38, 0.12, 1.15)')
    expect(ambient).not.toContain('day ? clamp(w.windKmh')
    // noite menos fechada para as silhuetas se lerem a mexer
    expect(three).toContain('hemi.intensity = 0.34 + light * 0.8')
  })

  it('horizonte de terreno e água muito para lá da aldeia', () => {
    expect(three).toContain('new T.PlaneGeometry(MW + 460, MH + 380)')
    expect(three).toContain('new T.PlaneGeometry(170, MH + 380, 24, 40)')
    expect(three).toContain('new T.PlaneGeometry(5.4, MH + 380)')
    expect(three).toContain('new T.Fog(tmpColor.getHex(), 130, 380)')
    expect(three).toContain('arvoredo de fundo para lá dos limites')
  })

  it('pan preso por zoom/aspeto em arrastar, zoom, roda e seguir', () => {
    expect(three).toContain('const clampCamGoal = (useDist = cam.targetDist)')
    expect(three).toContain('const halfW = 0.54 * useDist * aspect')
    expect(three).toContain('clampCamGoal(Math.max(cam.dist, cam.targetDist))')
    expect(three.match(/clampCamGoal\(\)/g)?.length).toBeGreaterThanOrEqual(3)
    // já não há o clamp fixo antigo que deixava fugir para o vazio
    expect(three).not.toContain('gx(MW - 2))')
  })
})
