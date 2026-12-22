/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.12'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Reiniciar a aldeia vai agora direto para a página de configuração/fundação, com o formulário aberto — sem aldeia vazia nem voltar à antiga. A aldeia atual só é substituída quando a nova for fundada.',
  ],
}
