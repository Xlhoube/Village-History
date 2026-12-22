/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.32'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Os colonos são imutáveis depois da fundação: já não é possível mudar o nome nem remover um habitante na ficha, nem por importação de um save.',
    'Os nomes continuam a escolher-se e editar-se no menu de fundação, antes de a aldeia ser criada.',
  ],
}
