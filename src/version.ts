/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.81'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Quem está dentro de um edifício já não fica encostado à fachada no mapa: anda até à porta, entra e desaparece, e só reaparece quando sai. Vale para casas, café, padaria, mercado, escola, saúde, igreja e restantes serviços fechados, nos dois mapas; na praça, praia, plataforma e outros sítios ao ar livre as pessoas continuam visíveis.',
  ],
}
