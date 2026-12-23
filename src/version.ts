/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.88'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Arranque guiado: objetivo visível «serviços mínimos em 7 dias» (água, luz, saúde) com barra de progresso e próximo passo, uma decisão da Junta por dia nos primeiros 14 dias e eventos pequenos de escolha A/B quando não há pedido de construção — as duas opções têm consequência real e ficam no diário.',
    'Subsídio legislativo do Governo para a Junta: 900€ de instalação incluídos no orçamento inicial da fundação, transferência mensal (base + por habitante) e prémio de 300€ por cumprir o objetivo em 7 dias — tudo registado no livro de caixa e visível no Governo Local.',
    'Recompensa no mapa: a fonte da praça só corre depois de aprovar a água e os candeeiros/janelas só acendem depois de aprovar a luz.',
  ],
}
