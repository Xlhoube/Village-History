/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.30'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Primeiros dias vivos: o pedido de água à Junta nasce nas primeiras horas da fundação e luz e saúde seguem em dias seguidos — sem acelerar o relógio, muda só a cadência das deliberações.',
    'Os primeiros colonos chegam em dias (não semanas) e a crónica regista o arranque: primeiro conselho na praça, baldes de água, noites à luz de velas.',
  ],
}
