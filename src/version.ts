/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.103'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Sistema financeiro revisto e pagamento diário: salários, faturas de água/luz, saúde/educação, imposto, dotação, subsídio legislativo, empréstimos e parte da Junta no lucro passam a diários (valores mensais divididos por 30). Lacunas fechadas: sem dinheiro sem pagador, apoio social sai da Junta, salários/faturas/financiamentos em falta ficam em atraso registado, painéis só pagos, venda sem caixa inventada e exportação paga ao produtor.',
  ],
}
