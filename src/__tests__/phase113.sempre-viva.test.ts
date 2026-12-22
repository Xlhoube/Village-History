// Aldeia sempre viva: sem interruptor nas Definições, sem opt-in no
// servidor — todas as aldeias da nuvem avançam de hora em hora, e o
// anti-duplo-avanço (lock + revisão + só tempo devido) mantém-se.
import { describe, expect, it } from 'vitest'
import configModal from '../components/ConfigModal.tsx?raw'
import cloud from '../engine/cloud.ts?raw'
import simulacao from '../../api/_simulacao.ts?raw'
import handler from '../../api/simulacao.ts?raw'
import db from '../../api/_db.ts?raw'

describe('aldeia sempre viva no servidor', () => {
  it('Definições sem interruptor nem secção do servidor', () => {
    expect(configModal).not.toContain('Aldeia viva no servidor')
    expect(configModal).not.toContain('Avançar a aldeia no servidor')
    expect(configModal).not.toContain('toggleServerSim')
    expect(configModal).not.toContain('setServerSimEnabled')
  })

  it('cliente já não liga/desliga nada no servidor', () => {
    expect(cloud).not.toContain('setServerSimEnabled')
    expect(cloud).not.toContain('fetchServerSimStatus')
    expect(cloud).not.toContain("'desativar'")
  })

  it('corrida do servidor não filtra por opt-in', () => {
    expect(simulacao).not.toContain('server_sim_enabled = true AND')
    expect(simulacao).not.toContain('AND server_sim_enabled = true')
    expect(simulacao).toContain('WHERE last_real_ts IS NOT NULL')
    // Anti-duplo-avanço intacto: lock reclamado + gravação condicional
    // à revisão, só tempo devido.
    expect(simulacao).toContain('sim_lock_token = $2')
    expect(simulacao).toContain('WHERE id = $1 AND revision = $2 AND sim_lock_token = $9')
    expect(simulacao).toContain('SERVER_SIM_MIN_OWED_TICKS')
  })

  it('handler nunca desliga e a coluna legada nasce ativa', () => {
    expect(handler).toContain('const enabled = true')
    expect(handler).not.toContain("action === 'ativar'")
    expect(db).toContain('server_sim_enabled BOOLEAN NOT NULL DEFAULT true')
  })
})
