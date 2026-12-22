/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.55'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Texturas no mapa 3D: telhas nos telhados, parede caiada nas casas, pedra na praça, madeira nas portas e no cais, relva, areia da praia e água com espuma — tudo leve para o telemóvel.',
  ],
}
