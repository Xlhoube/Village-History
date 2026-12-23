/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.90'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Novo botão «⏳ Aguardar» nos avisos da Junta no ecrã principal: remove o aviso sem perder o pedido — fica a aguardar na lista do Governo, respondível lá, e não volta a aparecer.',
  ],
}
