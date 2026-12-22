// Edifícios do mapa Three.js com identidade: o posto de luz é uma
// subestação (transformador, isoladores, cabos, vedação, ⚡), não um
// cubo; cada serviço e as casas têm detalhe reconhecível e leve.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase99 edifícios Three.js', () => {
  it('posto de luz é subestação: transformador com alhetas e conservador', () => {
    expect(three).toContain("loc.type === 'luz'")
    expect(three).toContain('posto de transformação: transformador com alhetas')
    expect(three).toContain('const tankBody = box(2.15, 1.75, 1.55')
    expect(three).toContain('finF')
    expect(three).toContain('conservator')
    expect(three).not.toContain("const base = box(2.6, 2.2, 2.2, '#d8d2c2', 'parede')")
  })

  it('luz: isoladores de porcelana, cabos com barriga e poste de saída', () => {
    expect(three).toContain('const insulator = (h = 0.55)')
    expect(three).toContain('const cable = (ax: number')
    expect(three).toContain('CatmullRomCurve3')
    expect(three).toContain('bushings.push')
    expect(three).toContain('crossarm')
    expect(three).toContain("symbolSign('⚡'")
    expect(three).toContain('vedação de rede à volta do recinto')
    expect(three).toContain('casinha de comando')
  })

  it('água: depósito com faixas, escada, válvula e casa das bombas', () => {
    expect(three).toContain('guarda-corpos no topo do tanque')
    expect(three).toContain('escada de acesso ao tanque')
    expect(three).toContain('válvula de volante vermelha')
    expect(three).toContain('casa das bombas')
    expect(three).toContain("symbolSign('💧'")
  })

  it('cada serviço tem símbolo e identidade à porta', () => {
    expect(three).toContain('SERVICE_SYMBOL')
    for (const sym of ['☕', '🥐', '🧺', '🎒', '✚', '🖨️', '⛪', '🚌', '🚂', '⚓', '🐟']) {
      expect(three).toContain(sym)
    }
    expect(three).toContain('const awning = (w: number, color: string)')
    expect(three).toContain('ambulância estacionada')
    expect(three).toContain('baloiço no recreio')
    expect(three).toContain('montra com cartazes coloridos')
    expect(three).toContain('sacos de farinha')
    expect(three).toContain('rosácea na fachada')
  })

  it('casas e apartamentos com detalhe, sem downloads novos', () => {
    expect(three).toContain('plinto de pedra, cunhais e cornija')
    expect(three).toContain('const chimney = (h = 1.1)')
    expect(three).toContain('jardim da frente: sebe, flores e caminho de pedras')
    expect(three).toContain('caixas de correio')
    expect(three).toContain('janelas laterais')
    expect(three).not.toContain('TextureLoader')
    expect(three).not.toMatch(/https?:\/\/[^\s'"]+\.(png|jpe?g|webp|gltf|glb)/)
  })

  it('versão e changelog sincronizados', () => {
    const versionTs = readFileSync('src/version.ts', 'utf8')
    const versionJson = JSON.parse(readFileSync('public/version.json', 'utf8')) as {
      version: string; notes: string[]
    }
    expect(versionTs).toContain(`APP_VERSION = '${versionJson.version}'`)
    for (const note of versionJson.notes) expect(versionTs).toContain(note)
  })
})
