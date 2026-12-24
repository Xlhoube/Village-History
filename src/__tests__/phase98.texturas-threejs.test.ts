// Texturas do mapa Three.js: procedurais e leves para o telemóvel
// (canvas pequeno, sem downloads), aplicadas a telhados, paredes,
// pedra, madeira, relva, areia, caminhos, folha e água.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase98 texturas Three.js', () => {
  it('texturas procedurais em canvas pequeno, sem ficheiros externos', () => {
    expect(three).toContain("type TexKind = 'telhas' | 'parede' | 'pedra' | 'madeira' | 'relva' | 'areia' | 'terra' | 'folha' | 'agua'")
    expect(three).toContain("const size = kind === 'agua' ? 256 : 128")
    expect(three).toContain('new T.CanvasTexture(c)')
    expect(three).not.toContain('TextureLoader')
    expect(three).not.toMatch(/https?:\/\/[^\s'"]+\.(png|jpe?g|webp)/)
  })

  it('leves no telemóvel: cache partilhada, repeat sem costura, anisotropia limitada', () => {
    expect(three).toContain('texCache')
    expect(three).toContain('tex.wrapS = tex.wrapT = T.RepeatWrapping')
    expect(three).toContain('Math.min(4, renderer.capabilities.getMaxAnisotropy())')
    expect(three).toContain('map.userData.shared')
    expect(three).toContain('bumpMap: tex(kind, rx, ry)')
  })

  it('aplicadas onde se vê: telhas, paredes, pedra, madeira', () => {
    expect(three).toContain("texMat('telhas', color, 0.42, 0.42, 0.85)")
    expect(three).toContain("box(bw, bh, bd, facade, 'parede')")
    expect(three).toContain("texMat('pedra', '#d8cdb6', 7, 7, 1)")
    expect(three).toContain("'#7d5636', 'madeira'")
    expect(three).toContain("'#9c7a50', 'madeira'")
  })

  it('aplicadas no chão: relva, areia, terra dos caminhos, folha e água', () => {
    expect(three).toContain("texMat('relva', groundColors[biome]")
    expect(three).toContain("texMat('areia', MAP_PALETTE.sand, 2, 64, 1)")
    expect(three).toContain("texMat('terra', style.color")
    expect(three).toContain("texMat('folha', '#4c9457', 3, 2)")
    expect(three).toContain("waterTex = tex('agua', 20, 64)")
    expect(three).toContain("waterTex = tex('agua', 1, 64)")
    expect(three).toContain('waterTex.offset.y')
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
