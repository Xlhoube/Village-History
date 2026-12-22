// Visitar aldeias na barra superior: botão junto ao Governo abre a
// lista de vizinhas reais (comparação incluídas) e a visita só-leitura.
import { describe, expect, it } from 'vitest'
import topbar from '../components/TopBar.tsx?raw'
import modal from '../components/VisitNeighborsModal.tsx?raw'
import app from '../App.tsx?raw'

describe('phase86 visitar aldeias na barra', () => {
  it('botão na barra, ao lado do Governo', () => {
    expect(topbar).toContain('id="visit-neighbors-btn"')
    expect(topbar).toContain('Visitar aldeias')
    expect(topbar.indexOf('visit-neighbors-btn')).toBeLessThan(topbar.indexOf('id="destiny-btn"'))
    expect(app).toContain('onOpenVisitNeighbors={() => setVisitNeighborsOpen(true)}')
  })

  it('lista reais sem duplicadas nem a nossa, visita mapa/mural/jornal', () => {
    expect(modal).toContain('listCloudVillages()')
    expect(modal).toContain('fetchCloudVillageVisit')
    expect(modal).toContain('ownVillageId')
    expect(modal).toContain('<VisitVillage')
    expect(modal).toContain('só leitura')
    // Sem rede, vizinhas procedurais como recurso.
    expect(modal).toContain('generateNeighborVillages()')
  })
})
