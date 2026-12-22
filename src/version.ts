/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.56'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Edifícios com identidade no mapa 3D: o posto de luz é agora uma subestação a sério (transformador, isoladores, cabos e vedação), a água tem depósito com escada e válvula, e cada serviço e casa ganhou o seu detalhe — toldos, montra da padaria, ambulância, baloiço da escola, chaminés e jardins.',
  ],
}
