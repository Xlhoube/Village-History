/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.76'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Eventos só sobre serviços que já existem: sem autocarro não há greve do autocarro, sem pesca não há peixe escasso, fora da costa não há agitação marítima nem turistas de praia, e sem padaria/café/gráfica/luz não há avaria. Uma greve fantasma já ativa desaparece sozinha.',
  ],
}
