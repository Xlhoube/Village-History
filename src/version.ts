/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.37'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O mapa Godot está vivo: colonos passeiam, cão/gato/galinhas andam pela praça, fumo nas chaminés, folhas ao vento e fonte a borbulhar.',
    'Mapa clássico removido: fica só o Godot. Se não arrancar num aparelho, aparece painel para tentar outra vez e a aldeia continua nos menus.',
  ],
}
