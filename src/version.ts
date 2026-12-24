/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.105'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Todas as aldeias existentes são reorganizadas para o plano de lotes ao abrir/atualizar: comércio à volta da praça, casas nas fileiras de habitação, saúde e escola juntas, cemitério ao lado da igreja, estação e paragem de autocarro juntas na saída este, horta afastada e apartamentos nas pontas norte e sul. Ninguém perde a casa nem o trabalho — moradores, serviços e história ficam os mesmos, só o mapa fica arrumado, com ruas e respiro entre edifícios. Vale também para as aldeias no servidor.',
  ],
}
