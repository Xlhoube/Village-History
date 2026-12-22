/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.5'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Rede multi-aldeia ligada: a tua aldeia guarda-se na nuvem (Neon) e segue-te entre aparelhos com um código de ligação.',
    'Aldeias vizinhas reais para visitar em só leitura: mapa, mural e jornal de outros jogadores.',
    'Sem nuvem ou sem rede, a aldeia continua a viver neste aparelho como sempre.',
  ],
}
