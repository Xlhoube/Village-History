/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.23'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A relva ficou limpa e natural: acabou o pontilhado que parecia lixo na lente, ficam manchas suaves de verde.',
    'Corrigido: a aldeia nova já não acorda completa ao recarregar ou sincronizar — começa só com praça e duas casas, e saves afetados são reparados.',
  ],
}
