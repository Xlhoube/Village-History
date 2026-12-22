/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.53'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Caminhos a sério: rede de ruas gerada das posições reais dos edifícios de cada aldeia, a ligar praça, serviços e casas contornando edifícios e o mar — os colonos seguem os caminhos pelo trajeto mais curto.',
  ],
}
