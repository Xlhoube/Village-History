/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.44'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Cada aldeia nova nasce com desenho próprio: edifícios e casas em sítios sorteados da sua semente, sem sobreposições — já não nascem todos nos mesmos lugares. E visitar uma vizinha mostra-a como vês a tua: o mesmo mapa Godot navegável, com os edifícios e habitantes reais dela, só leitura.',
  ],
}
