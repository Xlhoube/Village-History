/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.31.4'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '💬 Mural estilo Rede Social: avatares coloridos, profissão/idade do autor, botão interativo de Gosto, comentários em fio, enriquecimento por IA das 3 publicações mais recentes e indicador de estado da API de IA.',
  ],
}
