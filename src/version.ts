/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.85'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Os cartões da água, da luz e da saúde no Governo Local ficaram claros: um cartão curto por serviço, com quem paga e a conta corrente do mês — entradas, despesas e resultado. As despesas (incluindo as faturas que os edifícios pagam e os medicamentos da saúde) entram agora nessa conta corrente, e a da Junta mostra as saídas da saúde.',
  ],
}
