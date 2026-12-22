/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.14'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Correção urgente: fundar nova aldeia e criar conta voltam a funcionar em móvel/PWA — formulário logo junto ao botão, confirmação e erros visíveis no ecrã.',
    'Registo repetido com a mesma palavra-passe inicia sessão em vez de dar erro, e a sincronização antiga já não pode trazer de volta a aldeia anterior depois de fundares outra.',
  ],
}
