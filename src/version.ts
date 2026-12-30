/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.10'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🧶 Nova Oficina de Tear & Tecelagem (Tecelão/Tecelã): transforma a lã das ovelhas da Quinta Pecuária em Roupa de Lã, com procura reforçada no outono e inverno.',
  ],
}
