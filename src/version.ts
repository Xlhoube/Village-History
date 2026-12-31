/* Versão da app + changelog curto.
   Em cada deploy com novidades basta atualizar este ficheiro:
   o script scripts/sync-pwa-version.mjs (corrido em npm run build)
   sincroniza automaticamente public/version.json e a cache do sw.js. */
export const APP_VERSION = '2026.12.31.1'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🍎 Correção da alimentação dos habitantes: os moradores agora consomem frutas, vegetais, leite, ovos e mantimentos disponíveis no Mercado/Quintas (incluindo refeições em casa quando a fome aperta), deixando de passar fome com o inventário cheio.',
  ],
}
