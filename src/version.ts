/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.58'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Movimento a sério no mapa: autocarro para Gaia, comboio e barco chegam e partem com as portas a abrir, veleiro sempre ao largo, fumo nas chaminés, bandeira a ondular e folhas, borboletas e pirilampos conforme a hora.',
  ],
}
