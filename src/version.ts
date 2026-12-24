/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.104'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Plano de lotes por zona: ruas e lotes definidos antes de construir — comércio à volta da praça, habitação em fileiras, saúde e escola juntas, trabalho e utilidades na periferia, estação e paragem de autocarro juntas na saída este, cemitério ao lado da igreja e horta afastada. Casas novas só nascem nos lotes de habitação, com respiro entre edifícios; apartamentos só nos lotes das pontas norte e sul (para não taparem as vistas) e só quando os lotes de casas esgotarem, sem demolir o centro. Aldeias já existentes não se mexem: só os edifícios novos usam os lotes da zona certa.',
  ],
}
