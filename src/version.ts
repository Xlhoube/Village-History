/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.92'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Horta comunitária a sério: depois de semeada vê-se no mapa junto à praça (leiras, culturas, vedação e placa 🥕) e retribui em alimento — colheita diária de legumes distribuída pelos habitantes, com excedente para o mercado e registo no diário. Quem já a tinha pago recupera-a automaticamente.',
  ],
}
