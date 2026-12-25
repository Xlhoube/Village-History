/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.25.111'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🗳️ Autonomia total dos habitantes: a Assembleia da Aldeia debate e vota os pedidos do quotidiano e os impostos, avalia sucessos e falhas reais das suas escolhas, e elege ou destitui o Presidente da Junta por moção de censura.',
  ],
}
