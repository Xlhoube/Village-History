/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.40'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O mapa volta a navegar-se: arrasta para andar pela aldeia, roda do rato ou pinça para zoom, duplo toque/clique aproxima e afasta.',
    'Toque curto num colono ou edifício continua a abrir a ficha — arrastar já não seleciona por engano.',
  ],
}
