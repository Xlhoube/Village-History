/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.21'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O mapa ganhou vida ambiente: erva e flores a ondular com o vento, copas das árvores a balançar com as rajadas e folhas/pétalas levadas pelo ar.',
    'Pássaros em bando atravessam a aldeia, gaivotas giram sobre a costa, borboletas esvoaçam nos dias quentes e pirilampos acendem ao entardecer.',
    'Gato, cão e galinhas passeiam pela praça; bandeiras ondulam na praça, igreja e escola; habitantes gesticulam ao conversar, trabalhar, comer e pescar — com respeito por movimento reduzido.',
  ],
}
