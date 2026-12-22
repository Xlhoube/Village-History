/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.20'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Aldeia fundada por colonos começa só com praça e 2 casas: sem campo de futebol, painéis publicitários, candeeiros nem passeio marítimo no primeiro dia.',
    'A infraestrutura surge com o crescimento: hortas e fonte com os primeiros serviços, passeio e candeeiros a seguir, campo de jogos na aldeia consolidada.',
    'Os painéis publicitários só aparecem quando a Oficina Gráfica abrir; os caminhos nascem dos edifícios.',
  ],
}
