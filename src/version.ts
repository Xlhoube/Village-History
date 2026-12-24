/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.24.107'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Avenida central e hierarquia de estradas: eixo cívico curto e direito da praça para este, com o edifício da Junta a fechar a ponta este (árvores e bancos nas bermas) e a praça na outra ponta. A faixa da avenida é reservada — nenhum edifício nasce nem fica em cima dela nem das estradas: casas e serviços que estavam na faixa mudaram para os lotes ao lado, sem perder moradores nem serviços, e saves antigos ganham o edifício da Junta. Ruas principais direitas e largas (passeio oeste, rua da estação) e vielas estreitas entre casas, com cantos suaves no mapa 2D.',
  ],
}
