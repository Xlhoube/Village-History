/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.74'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Trabalhadores conforme a demanda: quando os clientes, a fila à porta ou a procura (alunos, doentes, casas ligadas) superam a capacidade de produção da equipa, o serviço contrata um habitante desempregado (qualificado na saúde, escola, água e luz) e produz/atende mais; com excesso sustentado durante uma semana, o trabalhador a mais é dispensado. A ficha de cada serviço mostra demanda vs capacidade.',
  ],
}
