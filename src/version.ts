/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.80'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Negócios já não recebem subsídio a fundo perdido: construir ou salvar um negócio é empréstimo da Junta, sem juros, reembolsável em 10 prestações mensais pagas da caixa do negócio. Subsídio a fundo perdido fica só para serviços essenciais (água, luz, saúde, educação). Com 3 prestações em falta, o negócio encerra e é posto à venda; o Governo Local mostra os empréstimos por liquidar.',
  ],
}
