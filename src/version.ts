/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.18'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Menu principal reorganizado em três separadores: Minha aldeia, Conta e Vizinhas — login separado de fundar e de visitar.',
    'Aldeia nova começa como deve ser: dois casais de colonos, uma praça e duas casas — sem serviços.',
    'Novos colonos chegam com as semanas; mercado, padaria, café, saúde e escola nascem por necessidade, com autorização da Junta.',
    'Cada edifício novo é um marco no mapa e no diário. Aldeias existentes ficam exatamente como estavam.',
  ],
}
