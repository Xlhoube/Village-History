/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.13'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Nova opção «Apagar aldeia» na página principal: confirmação a escrever o nome da aldeia, apaga neste aparelho e na nuvem da conta e vai direto para a configuração/fundação. Sem confirmação, nada é apagado.',
  ],
}
