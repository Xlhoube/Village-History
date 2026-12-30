/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.30.21'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🏭 Motor de Produção e Cadeias de Abastecimento: catálogo central de cadeias produtivas, diagnóstico automático de gargalos (alimentação, saúde, têxtil, construção e oficinas) e indicador de autossuficiência na Roda Económica.',
  ],
}
