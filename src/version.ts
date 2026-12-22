/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.72'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Água (20 €/mês por casa) e luz (28 €/mês por casa) são cobradas aos habitantes e geridas por quem administra cada rede. Saúde e educação são grátis e pagas pela Junta com os impostos — tudo explicado e registado no Governo Local.',
  ],
}
