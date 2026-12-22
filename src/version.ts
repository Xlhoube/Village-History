/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.3'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Subsídios com escrutínio: limite/cooldown, consulta pública com razões, e serviço recusado pode encerrar e ser vendido a quem gere melhor.',
    'Pedidos à Junta explicam a causa com números: caixa, clientes, receita e o que acontece se recusares.',
    'A aldeia deteta problemas sozinha (alojamento, habitação, vagas) e pede à Junta.',
    'Pop-up de nova versão com as novidades, antes de atualizar.',
    'A aldeia vive em tempo real: 1 hora real = 1 dia.',
  ],
}
