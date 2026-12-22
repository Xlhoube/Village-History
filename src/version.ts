/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.25'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Menu próprio Cérebro / APIs: estado do Gemini e do OpenRouter, links diretos para criar as chaves grátis, instruções passo a passo para a Vercel e botão Testar ligação. As chaves nunca passam pela app nem pelo chat.',
  ],
}
