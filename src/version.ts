/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.41'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Correções da auditoria: colonos novos já não nascem com identidade duplicada (e saves afetados são reparados) e casas novas têm sempre nome.',
    'Na fundação, casas e serviços só nascem por pedido à Junta; água, luz e saúde vêm antes de alojamento, pedidos impagáveis não bloqueiam a fila e tipos recusados esperam antes de voltar.',
    'Presidente interino separado do eleito, com primeira eleição no outubro seguinte e sucessão diária; quem emigra ou morre deixa dono/funcionário/casa limpos, com sucessor.',
    'Dinheiro sempre formatado em português (1 234,56€), nunca como número cru.',
  ],
}
