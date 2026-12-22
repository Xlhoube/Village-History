/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.10'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Aldeia viva no servidor (opt-in em Definições → 🌙 Aldeia viva no servidor): ligada, o servidor avança a aldeia 1 dia por hora real mesmo com a app fechada durante dias, e os eventos especiais chegam por push.',
    'Desligado por defeito — nada muda para quem não ligar. Com a app aberta o aparelho continua a mandar: o servidor só avança o tempo devido, com lock, nunca a dobrar.',
  ],
}
