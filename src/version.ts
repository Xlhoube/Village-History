/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.19'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '⚖️ Equilíbrio financeiro da Junta e negócios: reserva mínima de 250€ nos cofres antes de aprovar novos negócios não essenciais, e empréstimos com prestações mais suaves (14 meses e folga de caixa de 60€).',
  ],
}
