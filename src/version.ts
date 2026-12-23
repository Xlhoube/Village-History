/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.84'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O pedido da nova casa já não fica esquecido na lista: os pedidos a aguardar voltam a aparecer com aviso, como os negócios, e na lista do Governo Local cada pedido por aprovar ou a aguardar tem botões Aprovar e Recusar para responderes logo ali.',
  ],
}
