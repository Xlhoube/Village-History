/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.106'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Estradas e caminhos direitos, alinhados ao plano de lotes: as ruas passam a ser horizontais e verticais com cantos a 90°, entre as fileiras de lotes, em vez de atalhos diagonais entre edifícios. Vale para todas as aldeias — ao abrir/atualizar, a rede de caminhos é regenerada direita (também nas aldeias no servidor), sem mexer em casas, moradores nem serviços. Os habitantes andam pelas ruas novas.',
  ],
}
