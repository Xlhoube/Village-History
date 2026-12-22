import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { COAST, TILE_SIZE } from '../world/renderer/mapCanvas'

const src = readFileSync(new URL('../world/renderer/mapCanvas.ts', import.meta.url), 'utf8')

describe('aldeia integrada no terreno (sem bloco deslocado)', () => {
  it('costa partilhada: mar/areia/passeio nos mesmos x dentro e fora', () => {
    expect(COAST.sea).toBe(10 * TILE_SIZE)
    expect(COAST.promenade).toBe(15 * TILE_SIZE + 8)
    expect(src).toContain('const seaEdge = COAST.sea')
    expect(src).not.toContain('const seaEdge = 146')
  })
  it('mesma textura de relva dentro e fora do mapa', () => {
    expect(src.match(/grassTile\(world\)/g)?.length).toBeGreaterThanOrEqual(2)
    expect(src).not.toContain('relva com gradiente e manchas')
  })
  it('luz e meteorologia cobrem o terreno visível, não só o retângulo', () => {
    expect(src).toContain('drawLighting(ctx, mapPxW, mapPxH, world, now, view)')
    expect(src).toContain('drawWeather(ctx, mapPxW, mapPxH, dt, world, now, view)')
    expect(src).toContain('fillRect(vx, vy, vw, vh)')
  })
  it('árvores até à borda, sem halo; rotas a sair da aldeia', () => {
    expect(src).toContain('drawBackdropTrees')
    expect(src).not.toContain('mapPxW + 26')
    expect(src).toContain('drawBackdropRoutes')
    expect(src).toContain('sebe viva')
  })
})
