/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.79'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Pedidos à Junta em lista: o Governo Local mostra agora todos os pedidos com estado — 🟡 Por aprovar, ⏳ A aguardar, 🟢 Aprovado, 🔴 Recusado. Um pedido sem resposta (como o da nova casa) já não se perde: fica a aguardar e volta a ser apresentado. Saves antigos recuperam a lista do histórico.',
  ],
}
