/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.93'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A horta comunitária saiu de cima da praça: agora tem lote próprio afastado da aldeia (leiras, vedação e placa 🥕), com caminho até lá e habitantes a irem cuidar dela. Quem já a tinha pago vê-a mudar-se automaticamente, sem pagar outra vez — e nenhum edifício futuro nasce em cima do lote dela.',
  ],
}
