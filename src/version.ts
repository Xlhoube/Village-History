/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.94'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A aldeia passa a ter cemitério sempre — também nas aldeias de colonos e em saves antigos, num lote afastado da praça. Toca nele no mapa para consultar os mortos: lápides com anos, idade, profissão, causa da morte, família e chegada, e toque para abrir a ficha completa. As campas no mapa são as reais: cemitério vazio, sem lápides.',
  ],
}
