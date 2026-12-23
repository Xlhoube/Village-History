// Tipos partilhados pela biblioteca extensa de diálogos (templates pt-PT).
// As falas podem usar apenas estes marcadores, substituídos no momento da
// conversa: {a} {b} {aldeia} {local} {profissao} {profissaoB} {gosto}
// {gostoB} {medo} {objetivo} {valor} {noticia} {temperatura} {vento}
// {estacao} {servico} {origem} {visitante} {motivo} {gentilico} {festa}
// {evento} {memoria} {anos}

export interface DialogueScene {
  /** Identificador estável e único (usado na memória anti-repetição). */
  id: string
  /** Tema curto mostrado na interface. */
  topic: string
  openers: readonly string[]
  replies: readonly string[]
}

export type DialogueSceneBook = Record<string, readonly DialogueScene[]>
