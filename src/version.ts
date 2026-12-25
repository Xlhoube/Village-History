/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.25.110'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🎄 Natal na aldeia: de 1 de dezembro a 6 de janeiro (data real) a praça ganha uma árvore de Natal com luzinhas, estrela e prendinhas, a avenida central fica com grinaldas de luzes quentes até à Junta — e a Junta também se enfeita. Aparece na aldeia que já tens, sem começar de novo, nos mapas 3D e 2D, e sai sozinho depois dos Reis.',
  ],
}
