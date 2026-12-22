import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseGodotMessage } from '../engine/godotMap'

describe('phase85 arranque fiável do mapa Godot', () => {
  const sw = readFileSync('public/sw.js', 'utf8')
  const map = readFileSync('src/components/GodotMap.tsx', 'utf8')
  const shell = readFileSync('godot/web_shell.html', 'utf8')
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  const vercel = readFileSync('vercel.json', 'utf8')

  it('SW nunca serve Godot em cache nem envenena a shell da app', () => {
    expect(sw).toContain("url.pathname.startsWith('/godot/')")
    expect(sw).toContain('isShell')
    expect(sw).toContain("aldeia-viva-v7") // purga cache antiga misturada
  })

  it('assets Godot revalidam sempre (sem mistura de versões)', () => {
    expect(vercel).not.toContain('stale-while-revalidate=604800')
  })

  it('handshake: boot/progresso, ready repetido até ack, erro reportado', () => {
    expect(shell).toContain('aldeia-godot-boot')
    expect(shell).toContain('aldeia-godot-error')
    expect(shell).toContain('onProgress')
    expect(gd).toContain('__aldeiaReadyAck')
    expect(map).toContain('__aldeiaReadyAck = true')
    expect(parseGodotMessage({ type: 'aldeia-godot-boot' })).toEqual({ type: 'boot' })
    expect(parseGodotMessage({ type: 'aldeia-godot-error', message: 'x' })).toEqual({ type: 'error', message: 'x' })
  })

  it('timeout generoso com retry automático e aviso visível', () => {
    expect(map).toContain('90_000')
    expect(map).toContain('setAttempt(1)')
    expect(map).toContain('A carregar o mapa')
    expect(map).toContain('v=${APP_VERSION}')
  })

  it('pedido à Junta sempre visível (sticky)', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).toContain('junta-request')
    expect(readFileSync('src/index.css', 'utf8')).toContain('.junta-request{position:sticky')
  })
})
