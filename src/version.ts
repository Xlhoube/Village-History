/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.26'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Serviços mínimos dos primeiros colonos: água, luz e saúde são os primeiros pedidos à Junta, antes de mercado e padaria.',
    'Sem água/luz/saúde a vida pesa (saúde e energia com teto, ruas e janelas às escuras, fonte seca); aprovar cada um instala a infraestrutura no mapa.',
  ],
}
