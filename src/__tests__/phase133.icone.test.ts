import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import favicon from '../../public/favicon.svg?raw'

function pngSize(path: string) {
  const b = readFileSync(new URL(path, import.meta.url))
  expect(b.subarray(1, 4).toString()).toBe('PNG')
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

describe('Fase 133 — ícone do jogo legível em pequeno', () => {
  it('favicon com casa, sol, pinheiro e onda em formas grossas', () => {
    for (const cor of ['#ffc94d', '#c1502e', '#fff8ec', '#226e42', '#2e8b9a']) {
      expect(favicon).toContain(cor)
    }
    expect(favicon).toContain('viewBox="0 0 512 512"')
  })
  it('PNGs PWA nos tamanhos do manifest', () => {
    expect(pngSize('../../public/icon-192.png')).toEqual([192, 192])
    expect(pngSize('../../public/icon-512.png')).toEqual([512, 512])
    expect(pngSize('../../public/icon-maskable-512.png')).toEqual([512, 512])
  })
})
