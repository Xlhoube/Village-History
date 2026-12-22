import { describe, expect, it } from 'vitest'
import { coverCamera } from '../world/renderer/layout'
import villageMap from '../components/VillageMap.tsx?raw'
import mapCanvas from '../world/renderer/mapCanvas.ts?raw'

// Regressão do screenshot do Silvio (22 dez): em retrato o ecrã total
// mostrava a aldeia numa faixa central com relva/mar vazios em cima e
// em baixo — o cover era calculado com a altura intermédia do fullscreen
// e o resize seguinte (barra do browser a esconder) não re-preenchia.
describe('fullscreen cover em retrato (screenshot Silvio)', () => {
  it('cover preenche os dois eixos, centrado na praça, sem vazio', () => {
    // telemóvel ao alto 390x844, mapa 1024x672, praça em (488,344)
    const cover = coverCamera(390, 844, 1024, 672, 488, 344)
    expect(672 * cover.scale).toBeCloseTo(844) // altura cheia
    expect(1024 * cover.scale).toBeGreaterThan(390) // largura cobre (arrastar)
    expect(cover.offsetY).toBeCloseTo(0)
    expect(cover.offsetX).toBeLessThanOrEqual(0)
    expect(cover.offsetX + 1024 * cover.scale).toBeGreaterThanOrEqual(390)
    // praça perto do centro do ecrã
    expect(488 * cover.scale + cover.offsetX).toBeCloseTo(195, 0)
  })

  it('cover em paisagem também cobre sem vazio', () => {
    const cover = coverCamera(844, 390, 1024, 672, 488, 344)
    expect(1024 * cover.scale).toBeCloseTo(844)
    expect(672 * cover.scale).toBeGreaterThan(390)
    expect(cover.offsetX).toBeCloseTo(0)
    expect(cover.offsetY).toBeLessThanOrEqual(0)
    expect(cover.offsetY + 672 * cover.scale).toBeGreaterThanOrEqual(390)
  })

  it('resize em ecrã total volta a preencher (não só ao rodar)', () => {
    expect(villageMap).toContain('fullscreenRef.current && sizeChanged')
    expect(villageMap).not.toContain('fullscreenRef.current && flipped')
    expect(villageMap).toContain('[0, 80, 300, 700]')
  })

  it('fundo fora do mapa sem manchas grandes: padrão fino + mundo estendido', () => {
    expect(mapCanvas).toContain('backdropGrass')
    expect(mapCanvas).toContain('drawBackdrop')
    // as elipses gigantes do backdrop antigo desapareceram
    expect(mapCanvas).not.toContain('22 + (i % 5) * 9')
    expect(mapCanvas).not.toContain("rgba(54,92,58,0.14)")
  })
})
