/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.7'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Ao fundar uma aldeia já escolhes o nome dos habitantes (gentílico) — ex.: os valadarenses de Valadares — com sugestão automática a partir do nome.',
    'O gentílico aparece no jornal, no mural, nas conversas, na Junta e nas visitas a outras aldeias. Aldeias existentes ganham o seu automaticamente.',
  ],
}
