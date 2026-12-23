/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.83'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A água e a luz afinal têm clientes: as casas e também os edifícios que consomem (café, padaria, escola…) pagam fatura mensal a quem gere cada rede — e a primeira fatura sai logo quando a rede abre, sem esperar pela viragem do mês. Na ficha da rede vês agora os clientes ligados e as faturas deste mês.',
  ],
}
