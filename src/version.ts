/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.8'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Menu inicial afinado: vizinhas sem duplicadas, campos legíveis no tema escuro, biomas sem pescador longe do mar, botão para copiar o código de ligação e mapa de visita com rótulos.',
    'O pop-up de nova versão já não cobre o menu inicial, importar avisa que substitui a aldeia e o botão Instalar usa o pedido nativo do Chrome quando existe.',
  ],
}
