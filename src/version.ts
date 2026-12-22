/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.42'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Mapa Godot a arrancar a sério: a cache já não mistura versões antigas/novas do mapa (era isso que o deixava em branco), o arranque anuncia progresso, repete o sinal até a app confirmar e tenta outra vez sozinho antes de desistir.',
    'Enquanto o mapa carrega pela primeira vez, vês um aviso discreto em vez de um ecrã vazio.',
    'O pedido à Junta fica sempre visível no topo enquanto decides, mesmo com o mapa a carregar.',
  ],
}
