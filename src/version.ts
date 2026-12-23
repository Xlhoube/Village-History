/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.82'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A água e a luz nasceram com subsídio da Junta, por isso agora 25% do lucro mensal de cada rede (faturas cobradas menos despesas de exploração) reverte para a Junta no fecho do mês e aparece nas entradas do Governo Local. Sem lucro, não há transferência.',
  ],
}
