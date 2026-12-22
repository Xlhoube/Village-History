/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.17'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Acabou a escolha de dificuldade ao fundar: todas as aldeias começam com os mesmos recursos, justo entre jogadores.',
    'Corrigido: aldeia de floresta já não nasce à beira-mar — sem mar, praia nem cais fora da costa; clareira, serraria e bosque no lugar.',
    'O bioma continua a mudar o que cada aldeia produz e o que lhe falta — é isso que cria o comércio entre aldeias.',
  ],
}
