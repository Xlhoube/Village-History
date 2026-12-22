/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.31'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A música agora muda sozinha conforme a altura da aldeia: «Aldeia de dia» durante o dia, «Aldeia à noite» a partir das 21h e «Festa na praça» em dias de festa ou feriado — com transição suave entre faixas.',
    'No player da barra, o botão do relógio liga/desliga o modo automático; escolher a próxima faixa à mão sobrepõe-se ao automático até voltares a ligá-lo.',
  ],
}
