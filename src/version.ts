/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.30.22'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '👥 Motor Demográfico e de Emprego: pirâmide etária, taxa de emprego, ocupação habitacional e alertas automáticos de serviços essenciais sem equipa nas Estatísticas.',
  ],
}
