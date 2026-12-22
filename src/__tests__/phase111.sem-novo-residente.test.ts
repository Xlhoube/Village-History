import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import residents from '../components/ResidentsList.tsx?raw'

describe('Fase 111 — sem opção de novo residente', () => {
  it('janela de residentes não tem botão nem formulário de novo residente', () => {
    expect(residents).not.toContain('Novo residente')
    expect(residents).not.toContain('Adicionar Novo Residente')
    expect(residents).not.toContain('add-resident-btn')
    expect(residents).not.toContain('onAddResident')
    expect(residents).not.toContain('Criar residente')
  })

  it('App já não passa onAddResident à lista de residentes', () => {
    expect(app).not.toContain('onAddResident')
  })

  it('pesquisa e filtro de residentes mantêm-se', () => {
    expect(residents).toContain('Pesquisar residente ou profissão')
    expect(residents).toContain('Filtrar residentes')
    expect(residents).toContain('onSelectResident')
  })
})
