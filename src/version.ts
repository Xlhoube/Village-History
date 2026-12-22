/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.15'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Primeiros habitantes: escolhe gerar aleatório ou escrever nome a nome ao fundar a aldeia.',
    'Botão «Gerar novos aleatórios» e dado em cada habitante para trocar só esse; nomes sem repetidos e personalidades aleatórias, tudo editável depois.',
  ],
}
