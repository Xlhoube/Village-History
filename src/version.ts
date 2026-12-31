/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.31.3'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🥾 Chegadas coerentes sem estrada: antes de existir estrada/autocarro, os novos habitantes chegam a pé pelos trilhos ou de carroça pelo caminho de terra (deixam de mencionar carro próprio).',
  ],
}
