/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.96'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Os painéis publicitários deixaram de ser fantasma: só existem com a Oficina Gráfica aberta e onde o sítio existe mesmo — passeio marítimo só na costa já crescida, painel da estação só com estação, o da estrada só com paragem. Sem gráfica não há anúncios nem diário a creditá-la, nenhum serviço anuncia duas vezes ao mesmo tempo (adeus, Mercado repetido) e o diário lista apenas os anúncios agora instalados, cada um no sítio onde ficou. Campanhas antigas em sítios inexistentes são retiradas sozinhas.',
  ],
}
