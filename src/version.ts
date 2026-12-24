/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.99'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Auditoria da madrugada: sem escola na aldeia, as crianças e jovens estudam em casa (sem frequentar uma Escola Básica fantasma) e, sem igreja, casamentos celebram-se na praça e funerais no cemitério — nada de sinos da Igreja Matriz antes de ela existir. Os fundadores também já não trazem relações para pessoas que não vieram fundar a aldeia.',
  ],
}
