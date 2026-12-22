/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.75'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Apartamentos só quando os lotes destinados a habitação estiverem todos esgotados: havendo um lote livre, a Junta propõe moradia nova e nenhuma casa é demolida — a regra é revalidada na aprovação e a preocupação habitacional já não sugere prédio com lotes livres.',
  ],
}
