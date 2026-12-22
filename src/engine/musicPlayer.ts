// Player de música da barra: faixas em ficheiro (public/music/*.mp3,
// geradas no ACE-Step/Suno e colocadas no repo) + faixa generativa
// WebAudio que segue hora/tempo da aldeia. Sem ficheiro ainda, a faixa
// cai para a generativa — nunca silêncio nem erro ao utilizador.

export interface MusicTrack {
  id: string
  title: string
  kind: 'generativa' | 'ficheiro'
  /** Caminho público do MP3 (só kind=ficheiro). */
  src?: string
}

export const MUSIC_TRACKS: MusicTrack[] = [
  { id: 'generativa', title: 'Ambiente da aldeia (generativa)', kind: 'generativa' },
  { id: 'dia', title: 'Aldeia de dia', kind: 'ficheiro', src: '/music/aldeia-dia.mp3' },
  { id: 'noite', title: 'Aldeia à noite', kind: 'ficheiro', src: '/music/aldeia-noite.mp3' },
  { id: 'festa', title: 'Festa na praça', kind: 'ficheiro', src: '/music/aldeia-festa.mp3' },
]

export const DEFAULT_TRACK_ID = 'generativa'

export function trackById(id: string | undefined | null): MusicTrack {
  return MUSIC_TRACKS.find((t) => t.id === id) ?? MUSIC_TRACKS[0]
}

/** Próxima faixa da lista, com volta ao início. */
export function nextTrackId(currentId: string | undefined | null): string {
  const idx = MUSIC_TRACKS.findIndex((t) => t.id === currentId)
  return MUSIC_TRACKS[(idx + 1) % MUSIC_TRACKS.length].id
}
