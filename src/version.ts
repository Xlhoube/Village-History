/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.109'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Cores do mapa mais claras: o terreno, a relva, as manchas de campo, a areia e o céu de dia subiram de luminosidade e a luz do sol/ambiente ficou mais forte, nos mapas 3D e 2D. O mar fica profundo como estava, para continuar a contrastar com a costa, e a noite continua noite.',
  ],
}
