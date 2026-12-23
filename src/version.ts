/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.77'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Chegadas registadas: cada habitante guarda quem é, quando chegou (tempo da aldeia e data), de onde veio, como chegou e porquê — na ficha (🧭 Chegada à aldeia) e no diário. Os casais de colonos chegam de carrinha/carro próprio pelo caminho enquanto não houver autocarro, estação ou cais; saves antigos são completados a partir do diário, por isso já dá para ver de onde vieram os colonos que chegaram depois dos fundadores.',
  ],
}
