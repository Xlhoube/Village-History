/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.102'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Auditoria da madrugada: a Junta já não gasta o orçamento em pensão, festa ou obras enquanto falta um serviço aos colonos (mercado/padaria vêm antes do alojamento de visitantes) — era isso que deixava aldeias novas sem mercado durante meses. Fundadores de negócios novos também já não são escolhidos entre quem já é dono de outro serviço.',
  ],
}
