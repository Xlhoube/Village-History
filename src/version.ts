/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.30.24'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🏛️ Motor da Junta (Orquestrador Estratégico): cruza Produção, Demografia/Emprego e Finanças para orientar automaticamente as decisões do Presidente e mostrar o Plano Estratégico no Governo.',
  ],
}
