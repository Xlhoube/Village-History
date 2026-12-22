// Player de música da barra: faixas em ficheiro (public/music/*.mp3,
// geradas no Stable Audio e colocadas no repo) + faixa generativa
// WebAudio que segue hora/tempo da aldeia. Sem ficheiro ainda, a faixa
// cai para a generativa — nunca silêncio nem erro ao utilizador.
//
// Modo automático (ligado por defeito): a faixa segue a altura da
// aldeia — dia, noite e festa em dia de festa/feriado — com crossfade
// entre faixas. Escolher «próxima faixa» é manual e sobrepõe-se ao
// automático até o utilizador voltar a ligar o botão do relógio.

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

// ---------------------------------------------------------------------------
// Modo automático por altura da aldeia
// ---------------------------------------------------------------------------

export interface AutoMusicContext {
  /** Hora simulada da aldeia (0-23). */
  hour: number
  /** Festa/feriado a decorrer (não adiado pelo tempo). */
  festival: boolean
}

/** Duração do crossfade entre faixas (ms). */
export const MUSIC_CROSSFADE_MS = 3000

/**
 * Faixa automática para a altura atual:
 * - festa/feriado durante o dia e a noite de festa (09h-01h): festa;
 * - noite e madrugada (21h-06h): noite;
 * - resto do dia: dia.
 */
export function autoTrackIdFor(ctx: AutoMusicContext): string {
  const hour = ((Math.floor(ctx.hour) % 24) + 24) % 24
  if (ctx.festival && (hour >= 9 || hour < 1)) return 'festa'
  if (hour >= 21 || hour < 6) return 'noite'
  return 'dia'
}

/**
 * Faixa que deve soar: em modo automático manda a altura da aldeia;
 * em manual manda a escolha do utilizador (sobrepõe-se ao automático).
 */
export function effectiveTrackId(
  prefs: { trackId?: string; auto?: boolean },
  ctx: AutoMusicContext,
): string {
  if (prefs.auto !== false) return autoTrackIdFor(ctx)
  return trackById(prefs.trackId).id
}

/**
 * Volumes de crossfade de potência constante (equal-power): a soma da
 * potência mantém-se, sem o «buraco» de volume de um fade linear.
 * `progress` 0..1 → [volume da faixa que sai, volume da que entra],
 * ambos 0..1 para multiplicar pelo volume alvo.
 */
export function crossfadeVolumes(progress: number): [number, number] {
  const p = Math.min(1, Math.max(0, progress))
  const angle = (p * Math.PI) / 2
  return [Math.cos(angle), Math.sin(angle)]
}

/** Volume do <audio> a partir da preferência 0..1 (curva suave). */
export function fileVolumeFor(prefsVolume: number): number {
  const v = Math.min(1, Math.max(0, prefsVolume))
  return Math.min(1, v * v + v * 0.4)
}
