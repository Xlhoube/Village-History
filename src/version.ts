/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.98'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Auditoria da madrugada: os visitantes já não chegam nem partem de comboio/barco em aldeias sem estação nem cais — vêm de carrinha pela estrada até à praça, passam o dia só em locais que existem (sem praia/café/mercado fantasmas) e o painel de Visitantes diz as chegadas reais da aldeia. Saves antigos com visitantes fantasmas são reparados ao abrir.',
  ],
}
