/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.100'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Auditoria da madrugada: ninguém passa a ser dono de dois serviços ao mesmo tempo nem fica funcionário fantasma do serviço anterior ao abrir o seu negócio; a reparação diária desfaz duplicações antigas e pedidos da Junta cujo alvo já não existe devolvem o orçamento em vez de o gastarem no vazio.',
  ],
}
