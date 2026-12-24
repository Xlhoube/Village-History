/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.108'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Instalar a app outra vez: quem desinstalou e abriu o link não via pop-up nenhum, porque o Chrome suprime o pedido de instalação durante algum tempo depois de desinstalar e o botão ficava escondido no Menu. Agora aparece um aviso próprio no fundo do ecrã, na página de entrada e no jogo: com pedido do Chrome, o botão «Instalar app» abre-o; sem pedido, mostra as instruções do menu ⋮ (Instalar app / Adicionar ao ecrã principal) ou de abrir no Chrome. «Agora não» adia o aviso por 7 dias e, com a app instalada, ele nunca aparece.',
  ],
}
