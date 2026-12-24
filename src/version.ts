/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.97'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A festa na praça passou a ser visual: bandeirinhas entre postes, cordões de luzes que acendem ao cair da noite, palco do arraial com colunas, bancas às cores e balões na praça — no mapa 3D e no 2D de recurso — e quem lá está dança de braços no ar. Vale para feriados e para a festa da Junta/do arranque (que antes só mexia no ânimo, sem se ver nada); o som de festa também passou a tocar nessas festas, não só nos feriados. Festa adiada pelo temporal não enfeita a praça.',
  ],
}
