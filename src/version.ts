/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.30.20'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🏗️ Novos edifícios 3D dedicados no mapa para Ervanária, Serraria, Pedreira, Mina de Ferro, Serralharia, Tear e Construtor, com lotes próprios.',
    '⚡ Performance e PWA: carregamento mobile mais rápido (code-splitting), catch-up offline do servidor mais veloz e sincronização automática da versão PWA no build.',
  ],
}
