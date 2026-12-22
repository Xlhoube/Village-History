/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.34'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Mapa Godot ligado à aldeia real: casas, serviços e colonos verdadeiros, com cliques nos residentes e edifícios.',
    'No rodapé do mapa podes alternar 🎮 Godot / 🗺️ Clássico; se o Godot não arrancar no teu aparelho, volta sozinho ao clássico.',
  ],
}
