/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.6'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Aldeias reais já interagem: comércio entre biomas (peixe da costa ⇄ queijo da montanha) de comboio, barco ou autocarro, com preços de escassez.',
    'Habitantes podem mudar-se entre aldeias reais, levando memórias e família longe — com limites e consentimento da aldeia que recebe.',
    'Ideias e rumores viajam entre aldeias e aparecem no mural, no jornal e nas conversas. Sem rede, as vizinhas procedurais fazem de mercado.',
  ],
}
