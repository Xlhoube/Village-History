/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.11'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Conta simples: email + palavra-passe em vez de códigos de ligação. Cria conta na página de entrada e entra com o mesmo login no telemóvel ou no PC — a aldeia atual fica ligada à conta, sem perder nada.',
    'Ao criar conta recebes um código de recuperação (mostrado uma vez) para o caso de esqueceres a palavra-passe. O código de ligação antigo continua a funcionar como alternativa.',
  ],
}
