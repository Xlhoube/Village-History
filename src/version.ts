/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.1'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Pop-up de nova versão com as novidades, antes de atualizar.',
    'Governo Local: pedidos à Junta, orçamento e imposto local.',
    'Percurso académico completo e novos ofícios.',
    'A aldeia vive em tempo real: 1 hora real = 1 dia.',
    'Notificações de casamentos, nascimentos e outros eventos especiais.',
  ],
}
