// Movimento contínuo no mapa Three.js: veículos com horários do
// clássico (autocarro/comboio/barco, portas a abrir), veleiro ao
// largo, fumo nas chaminés, bandeira ao vento, partículas leves
// (folhas/borboletas/pirilampos) e animais com patas a mexer.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { boatPhaseAt, busPhaseAt, trainPhaseAt, VEHICLE_TOTAL } from '../world/renderer/vehicles'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase101 movimento Three.js', () => {
  it('linhas do tempo dos veículos: entra, pára de portas abertas, parte', () => {
    expect(busPhaseAt(0)?.phase).toBe('entrar')
    expect(busPhaseAt(4)?.doorsOpen).toBe(true)
    expect(trainPhaseAt(4)?.phase).toBe('parado')
    expect(boatPhaseAt(VEHICLE_TOTAL + 1)).toBeNull()
  })

  it('autocarro/comboio/barco 3D com rodas, portas e faróis', () => {
    expect(three).toContain('makeBus')
    expect(three).toContain('makeTrain')
    expect(three).toContain('makeFerry')
    expect(three).toContain('slidingDoors')
    expect(three).toContain('vehicleLightMat')
    expect(three).toContain("'GAIA'")
  })

  it('horários do clássico + chegadas/partidas de visitantes', () => {
    expect(three).toContain('noteWorldForVehicles')
    expect(three).toContain('hour === 9 || hour === 15')
    expect(three).toContain('hour >= 8 && hour <= 19')
    expect(three).toContain('hour === 11 || hour === 17')
    expect(three).toContain('prevVisitorTransport')
  })

  it('vida contínua: veleiro, fumo, bandeira, partículas, espuma', () => {
    expect(three).toContain('sailboat')
    expect(three).toContain('smokeEmitters.push')
    expect(three).toContain('rebuildSmoke')
    expect(three).toContain('flagMeshes')
    expect(three).toContain('updateAmbientParticles')
    expect(three).toContain('foamStrip')
    expect(three).toContain('ambientPlan(world, nowMs, reduced)')
  })

  it('animais com patas e cabeça a mexer; colonos inclinam-se a andar', () => {
    expect(three).toContain('rig.legs.forEach')
    expect(three).toContain('peck')
    expect(three).toContain('agent.body.rotation.x')
  })

  it('leve e respeita reduced-motion: veículos/partículas desligam', () => {
    expect(three).toContain('reduced ? null : busPhaseAt')
    expect(three).toContain('smokePoints.visible = n > 0 && !reduced')
  })
})
