/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.86'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Balões no mapa só com zoom aproximado: com a aldeia inteira à vista não se vê nenhum; ao aproximar de uma personagem (pinça ou duplo toque) aparecem balões de conversa — linha a linha, quem fala de cada vez — e balões de pensamento lilás de quem está por perto.',
  ],
}
