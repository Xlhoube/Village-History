/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.35'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O Presidente da Junta aparece agora identificado em todo o lado: lista de habitantes, ficha, residentes em destaque, mapa clássico, mapa Godot e Governo.',
    'Na fundação, o colono mais velho preside interinamente até à primeira eleição — e é essa pessoa que todas as etiquetas mostram.',
  ],
}
