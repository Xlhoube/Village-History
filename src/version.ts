/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.4'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Menu de configuração antes de jogar: nome, bioma (costa, montanha, planície, floresta), habitantes, dificuldade — ou continua a aldeia atual.',
    'Cada aldeia tem um layout único, gerado só para ela. Visita as aldeias vizinhas em modo só leitura: mapa, mural e jornal.',
    'Cada bioma produz umas coisas e falta-lhe outras, a preparar o comércio entre aldeias.',
    'A aldeia vive em tempo real: 1 hora real = 1 dia.',
  ],
}
