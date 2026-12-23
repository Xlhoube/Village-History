import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Regressão (captura do Silvio, 23 dez): com o Menu aberto em mobile,
 * o cartão sticky «Pedido a aguardar resposta» aparecia sobreposto a
 * meio do menu. Causa: a barra superior cria contexto de empilhamento
 * com z-index 30, prendendo o z-index 70 do menu, enquanto o aviso
 * sticky da Junta tem z-index 40 como irmão — 40 > 30, aviso por cima.
 * Correção: barra a 50 (acima do aviso, abaixo dos modais a 60).
 */
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

function zIndexOf(selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const block = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  expect(block, `bloco CSS de ${selector}`).toBeTruthy()
  const z = block![1].match(/z-index:\s*(\d+)/)
  expect(z, `z-index de ${selector}`).toBeTruthy()
  return Number(z![1])
}

describe('Menu por cima do aviso da Junta', () => {
  it('barra superior (contexto do menu) acima do cartão sticky do pedido', () => {
    expect(zIndexOf('.topbar')).toBeGreaterThan(zIndexOf('.junta-request'))
  })

  it('barra continua abaixo dos modais', () => {
    expect(zIndexOf('.topbar')).toBeLessThan(zIndexOf('.modal-backdrop'))
    expect(zIndexOf('.topbar')).toBeLessThan(zIndexOf('.visit-overlay'))
  })

  it('menu mantém z-index próprio alto dentro da barra', () => {
    expect(zIndexOf('.topbar-menu')).toBeGreaterThan(zIndexOf('.junta-request'))
  })
})
