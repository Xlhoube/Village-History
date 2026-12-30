/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.30.23'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '💰 Motor Económico e Fiscal: diagnóstico de saúde financeira (0–100), controlo da reserva de segurança da Junta (250€), liquidez total da aldeia e alertas de negócios em risco nas Contas do Governo.',
  ],
}
