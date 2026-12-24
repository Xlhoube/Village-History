/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.95'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O comércio entre aldeias deixou de inventar: sem pescador (ou queijaria/celeiro/serraria) com gente a trabalhar, não há produção nem exportação do bem — o stock inicial dos colonos é provisão, não peixe pescado por ninguém. O transporte também é o que existe: comboio só com estação, barco só com cais, autocarro só com o serviço aberto; sem nada disto, a carga vai de carrinha pela estrada. E o diário da exportação diz quem produziu, por exemplo «pescado por Zé Manel (Pesca do Zé Manel)».',
  ],
}
