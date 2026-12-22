/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.33'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Música generativa original removida: o player só toca «Aldeia de dia», «Aldeia à noite» e «Festa na praça», a mudar sozinha conforme a hora da aldeia e os dias de festa.',
    'No player da barra, o botão do relógio liga/desliga o modo automático; escolher a próxima faixa à mão sobrepõe-se ao automático até voltares a ligá-lo.',
  ],
}
