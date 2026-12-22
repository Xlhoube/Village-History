/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.43'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Novo botão «Visitar aldeias» na barra superior, ao lado do Governo: lista as aldeias reais da rede (incluindo as de comparação) e abre a visita só de leitura — mapa, mural e jornal — sem sair da tua aldeia.',
  ],
}
