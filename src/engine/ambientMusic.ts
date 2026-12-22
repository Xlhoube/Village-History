// Música ambiente generativa da Aldeia Viva — WebAudio puro, sem ficheiros.
//
// Não é um loop: a harmonia anda por uma cadeia de Markov sobre acordes
// diatónicos, a melodia é um passeio aleatório com pausas, e as camadas da
// natureza (mar, chuva, pássaros) entram e saem conforme a hora do dia, a
// estação e a meteorologia da aldeia. Duas sessões nunca soam iguais.
// Só arranca após gesto do utilizador (política de autoplay dos browsers).

import type { Season, WeatherCondition } from '../types/simulation'

export interface MusicContext {
  hour: number
  season: Season
  condition: WeatherCondition
  windKmh: number
  holiday: boolean
}

export interface MusicPrefs {
  enabled: boolean
  /** 0..1 (mapeado para ganho baixo: ambiente, não concerto) */
  volume: number
  /** Faixa manual do player da barra (ver musicPlayer.ts) */
  trackId?: string
  /** Repetir a faixa em ficheiro em loop */
  loop?: boolean
  /**
   * Música automática conforme a altura da aldeia (dia/noite/festa).
   * Ligado por defeito; escolher uma faixa à mão desliga-o e a escolha
   * manual sobrepõe-se até voltar a ligar o automático no player.
   */
  auto?: boolean
}

export const MUSIC_PREFS_KEY = 'aldeia-viva-musica'
export const DEFAULT_MUSIC_PREFS: MusicPrefs = { enabled: true, volume: 0.55, trackId: 'generativa', loop: true, auto: true }

export function parseMusicPrefs(raw: string | null | undefined): MusicPrefs {
  if (!raw) return { ...DEFAULT_MUSIC_PREFS }
  try {
    const parsed = JSON.parse(raw) as Partial<MusicPrefs>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_MUSIC_PREFS.enabled,
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : DEFAULT_MUSIC_PREFS.volume,
      trackId: typeof parsed.trackId === 'string' && parsed.trackId ? parsed.trackId : DEFAULT_MUSIC_PREFS.trackId,
      loop: typeof parsed.loop === 'boolean' ? parsed.loop : DEFAULT_MUSIC_PREFS.loop,
      // Preferências antigas (sem o campo) migram para automático ligado.
      auto: typeof parsed.auto === 'boolean' ? parsed.auto : DEFAULT_MUSIC_PREFS.auto,
    }
  } catch {
    return { ...DEFAULT_MUSIC_PREFS }
  }
}

export function readMusicPrefs(storage?: Pick<Storage, 'getItem'> | null): MusicPrefs {
  try {
    return parseMusicPrefs((storage ?? localStorage).getItem(MUSIC_PREFS_KEY))
  } catch {
    return { ...DEFAULT_MUSIC_PREFS }
  }
}

export function storeMusicPrefs(prefs: MusicPrefs, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    ;(storage ?? localStorage).setItem(MUSIC_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Modo privado: vale só para esta sessão.
  }
}

// ---------------------------------------------------------------------------
// Teoria musical mínima (pura e testável)
// ---------------------------------------------------------------------------

export type DayPart = 'madrugada' | 'amanhecer' | 'dia' | 'entardecer' | 'noite'

export function dayPartForHour(hour: number): DayPart {
  if (hour < 5) return 'madrugada'
  if (hour < 9) return 'amanhecer'
  if (hour < 18) return 'dia'
  if (hour < 21) return 'entardecer'
  return 'noite'
}

export interface MusicProfile {
  dayPart: DayPart
  /** Nota MIDI da tónica */
  rootMidi: number
  /** Intervalos do modo (semitons desde a tónica) */
  mode: number[]
  modeName: string
  /** Segundos médios entre acordes */
  chordSeconds: number
  /** Probabilidade de nota melódica por passo */
  melodyDensity: number
  /** Ganho relativo das camadas da natureza */
  sea: number
  rain: number
  birds: number
  /** Brilho do filtro (Hz) */
  brightness: number
}

const MODES: Record<string, number[]> = {
  // Lídio: luminoso, manhã de sol
  lidio: [0, 2, 4, 6, 7, 9, 11],
  // Jónio (maior): dia claro
  maior: [0, 2, 4, 5, 7, 9, 11],
  // Mixolídio: fim de tarde costeiro
  mixolidio: [0, 2, 4, 5, 7, 9, 10],
  // Dórico: noite serena, nem triste nem alegre
  dorico: [0, 2, 3, 5, 7, 9, 10],
  // Eólio: madrugada/inverno/temporal
  menor: [0, 2, 3, 5, 7, 8, 10],
}

/** Perfil sonoro para o estado atual da aldeia. */
export function musicProfileFor(ctx: MusicContext): MusicProfile {
  const part = dayPartForHour(ctx.hour)
  const stormy = ctx.condition === 'temporal'
  const rainy = ctx.condition === 'chuva' || stormy
  const sunny = ctx.condition === 'sol' || ctx.condition === 'onda_calor'

  let modeName: string
  if (stormy || part === 'madrugada') modeName = 'menor'
  else if (part === 'noite') modeName = 'dorico'
  else if (part === 'amanhecer') modeName = sunny ? 'lidio' : 'maior'
  else if (part === 'entardecer') modeName = 'mixolidio'
  else modeName = sunny && (ctx.season === 'verao' || ctx.season === 'primavera') ? 'lidio' : 'maior'
  if (ctx.season === 'inverno' && part === 'dia' && !sunny) modeName = 'dorico'

  // Tónica muda com a estação: a aldeia "afina" diferente ao longo do ano.
  const rootBySeason: Record<Season, number> = { primavera: 50, verao: 53, outono: 48, inverno: 46 } // Ré, Fá, Dó, Sib
  const nightDrop = part === 'noite' || part === 'madrugada' ? -2 : 0

  const birdsBase = part === 'amanhecer' ? 0.9 : part === 'dia' ? 0.55 : part === 'entardecer' ? 0.3 : 0
  const birdsSeason = ctx.season === 'primavera' ? 1 : ctx.season === 'verao' ? 0.85 : ctx.season === 'outono' ? 0.45 : 0.18

  return {
    dayPart: part,
    rootMidi: rootBySeason[ctx.season] + nightDrop,
    mode: MODES[modeName],
    modeName,
    chordSeconds: part === 'noite' || part === 'madrugada' ? 11 : rainy ? 9 : 7.5,
    melodyDensity: stormy ? 0.16 : part === 'noite' || part === 'madrugada' ? 0.3 : ctx.holiday ? 0.62 : 0.5,
    sea: Math.min(1, 0.45 + ctx.windKmh / 70 + (stormy ? 0.35 : 0)),
    rain: stormy ? 0.85 : rainy ? 0.55 : 0,
    birds: rainy ? 0 : birdsBase * birdsSeason,
    brightness: stormy ? 900 : rainy ? 1400 : part === 'noite' || part === 'madrugada' ? 1700 : 3200,
  }
}

/** Acordes diatónicos do modo: graus (0-based) com tríade + sétima suave. */
export function chordForDegree(mode: number[], degree: number): number[] {
  const pick = (step: number) => {
    const idx = degree + step
    return mode[((idx % 7) + 7) % 7] + 12 * Math.floor(idx / 7)
  }
  return [pick(0), pick(2), pick(4), pick(6)]
}

/**
 * Próximo grau harmónico (cadeia de Markov): prefere movimentos suaves
 * (I→vi→IV→V…), evita repetir o mesmo acorde e raramente salta longe.
 * `rand` injetável para testes determinísticos.
 */
export function nextChordDegree(current: number, rand: () => number): number {
  const transitions: Record<number, [number, number][]> = {
    0: [[5, 3], [3, 3], [4, 2], [1, 1.4], [2, 1]],
    1: [[4, 3], [3, 2], [0, 1.2], [5, 1]],
    2: [[5, 3], [3, 2], [1, 1.4], [4, 1]],
    3: [[0, 2.6], [4, 2.6], [1, 1.6], [5, 1.2]],
    4: [[0, 3.4], [5, 2.2], [3, 1.2]],
    5: [[3, 3], [1, 2], [4, 1.8], [0, 1.4]],
    6: [[0, 3.4], [2, 1.6], [5, 1.2]],
  }
  const options = (transitions[current] ?? transitions[0]).filter(([d]) => d !== current)
  const total = options.reduce((sum, [, w]) => sum + w, 0)
  let roll = rand() * total
  for (const [degree, weight] of options) {
    roll -= weight
    if (roll <= 0) return degree
  }
  return options[options.length - 1][0]
}

/**
 * Nota melódica seguinte: passeio aleatório por graus da escala, com
 * atração suave para notas do acorde e para o registo central.
 * Devolve grau absoluto (pode passar da oitava) ou null = pausa.
 */
export function nextMelodyDegree(
  current: number,
  chordDegree: number,
  density: number,
  rand: () => number,
): number | null {
  if (rand() > density) return null
  const chordTones = [0, 2, 4, 6].map((s) => chordDegree + s)
  const roll = rand()
  let next: number
  if (roll < 0.42) {
    // nota do acorde mais próxima
    next = chordTones.reduce((best, t) => (Math.abs(t - current) < Math.abs(best - current) ? t : best), chordTones[0])
    if (next === current && rand() < 0.6) next += rand() < 0.5 ? 2 : -2
  } else if (roll < 0.86) {
    next = current + (rand() < 0.5 ? -1 : 1) * (rand() < 0.72 ? 1 : 2)
  } else {
    next = current + (rand() < 0.5 ? -1 : 1) * (3 + Math.floor(rand() * 3))
  }
  // registo confortável: graus 4..16 (aprox. duas oitavas acima da tónica)
  if (next < 4) next += 2 + Math.floor(rand() * 3)
  if (next > 16) next -= 2 + Math.floor(rand() * 3)
  return next
}

export function degreeToMidi(rootMidi: number, mode: number[], degree: number): number {
  const idx = ((degree % 7) + 7) % 7
  return rootMidi + mode[idx] + 12 * Math.floor(degree / 7)
}

export const midiToFreq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)

// ---------------------------------------------------------------------------
// Motor WebAudio
// ---------------------------------------------------------------------------

interface NoiseLayer {
  gain: GainNode
  filter: BiquadFilterNode
}

export class AmbientMusicEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicBus: GainNode | null = null
  private sea: NoiseLayer | null = null
  private rain: NoiseLayer | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private profile: MusicProfile = musicProfileFor({ hour: 10, season: 'primavera', condition: 'sol', windKmh: 12, holiday: false })
  private chordDegree = 0
  private melodyDegree = 9
  private nextChordAt = 0
  private nextNoteAt = 0
  private nextBirdAt = 0
  private volume = DEFAULT_MUSIC_PREFS.volume
  private running = false
  private rand: () => number

  constructor(rand: () => number = Math.random) {
    this.rand = rand
  }

  get isRunning(): boolean {
    return this.running
  }

  setContext(ctx: MusicContext): void {
    this.profile = musicProfileFor(ctx)
    if (this.ctx && this.running) this.applyNatureLevels()
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    if (this.ctx && this.master) {
      // curva suave; teto baixo de propósito (ambiente)
      this.master.gain.setTargetAtTime(this.volume * this.volume * 0.5, this.ctx.currentTime, 0.4)
    }
  }

  async start(): Promise<void> {
    if (typeof window === 'undefined') return
    if (!this.ctx) this.buildGraph()
    if (!this.ctx) return
    if (this.ctx.state === 'suspended') await this.ctx.resume()
    if (this.running) return
    this.running = true
    const now = this.ctx.currentTime
    this.nextChordAt = now + 0.1
    this.nextNoteAt = now + 1.2
    this.nextBirdAt = now + 3 + this.rand() * 6
    this.applyNatureLevels()
    this.timer = setInterval(() => this.schedule(), 420)
    this.schedule()
  }

  stop(): void {
    this.running = false
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35)
    }
    // suspende depois do fade para não gastar bateria
    const ctx = this.ctx
    if (ctx) setTimeout(() => { if (!this.running) void ctx.suspend().catch(() => {}) }, 900)
  }

  dispose(): void {
    this.stop()
    if (this.ctx) void this.ctx.close().catch(() => {})
    this.ctx = null
    this.master = null
    this.musicBus = null
    this.sea = null
    this.rain = null
  }

  private buildGraph(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    this.ctx = ctx

    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -24
    compressor.ratio.value = 6
    compressor.connect(ctx.destination)

    this.master = ctx.createGain()
    this.master.gain.value = 0
    this.master.connect(compressor)

    // Eco suave (delay com realimentação filtrada) = espaço da aldeia
    const delay = ctx.createDelay(1.2)
    delay.delayTime.value = 0.38
    const feedback = ctx.createGain(); feedback.gain.value = 0.32
    const delayFilter = ctx.createBiquadFilter(); delayFilter.type = 'lowpass'; delayFilter.frequency.value = 1800
    const wet = ctx.createGain(); wet.gain.value = 0.22
    delay.connect(delayFilter); delayFilter.connect(feedback); feedback.connect(delay)
    delayFilter.connect(wet); wet.connect(this.master)

    this.musicBus = ctx.createGain()
    this.musicBus.gain.value = 0.9
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = this.profile.brightness
    this.musicBus.connect(tone); tone.connect(this.master); tone.connect(delay)

    this.sea = this.makeNoiseLayer(420, 'lowpass')
    this.rain = this.makeNoiseLayer(2600, 'bandpass')
    this.setVolume(this.volume)
  }

  private makeNoiseLayer(freq: number, type: BiquadFilterType): NoiseLayer {
    const ctx = this.ctx!
    const seconds = 4
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < data.length; i++) {
      // ruído rosa-ish (integrado) — mar/chuva sem aspereza
      const white = Math.random() * 2 - 1
      last = (last + 0.04 * white) / 1.04
      data[i] = last * 3.2
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    const gain = ctx.createGain()
    gain.gain.value = 0
    source.connect(filter); filter.connect(gain); gain.connect(this.master!)
    source.start()
    return { gain, filter }
  }

  private applyNatureLevels(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    // Mar a respirar: nível base + ondulação lenta e irregular via automação
    if (this.sea) {
      const base = this.profile.sea * 0.16
      this.sea.gain.gain.cancelScheduledValues(t)
      this.sea.gain.gain.setTargetAtTime(base, t, 1.6)
      for (let i = 1; i <= 4; i++) {
        const swell = base * (0.72 + this.rand() * 0.62)
        this.sea.gain.gain.linearRampToValueAtTime(swell, t + i * (3.4 + this.rand() * 2.6))
      }
      this.sea.filter.frequency.setTargetAtTime(340 + this.profile.sea * 320, t, 2)
    }
    if (this.rain) {
      this.rain.gain.gain.setTargetAtTime(this.profile.rain * 0.11, t, 1.8)
    }
  }

  private schedule(): void {
    if (!this.ctx || !this.running) return
    const ahead = this.ctx.currentTime + 1.4
    while (this.nextChordAt < ahead) {
      this.playChord(this.nextChordAt)
      const jitter = 0.82 + this.rand() * 0.45
      this.nextChordAt += this.profile.chordSeconds * jitter
      this.chordDegree = nextChordDegree(this.chordDegree, this.rand)
    }
    while (this.nextNoteAt < ahead) {
      const degree = nextMelodyDegree(this.melodyDegree, this.chordDegree, this.profile.melodyDensity, this.rand)
      if (degree !== null) {
        this.melodyDegree = degree
        this.playPluck(degreeToMidi(this.profile.rootMidi, this.profile.mode, degree), this.nextNoteAt)
      }
      // ritmo irregular: colcheias espaçadas, nunca metrónomo
      const step = [1.1, 1.65, 2.2, 2.75, 3.6][Math.floor(this.rand() * 5)]
      this.nextNoteAt += step * (this.profile.dayPart === 'noite' || this.profile.dayPart === 'madrugada' ? 1.35 : 1)
    }
    if (this.profile.birds > 0.04 && this.nextBirdAt < ahead) {
      if (this.rand() < this.profile.birds) this.playBird(this.nextBirdAt)
      this.nextBirdAt = this.ctx.currentTime + 2.5 + this.rand() * 11
    }
    // renova a respiração do mar de vez em quando
    if (this.rand() < 0.05) this.applyNatureLevels()
  }

  private playChord(at: number): void {
    if (!this.ctx || !this.musicBus) return
    const ctx = this.ctx
    const { rootMidi, mode } = this.profile
    const intervals = chordForDegree(mode, this.chordDegree)
    const dur = this.profile.chordSeconds * 1.7
    intervals.forEach((interval, i) => {
      const midi = rootMidi + interval + (i === 0 ? -12 : 0)
      const osc = ctx.createOscillator()
      osc.type = i === 0 ? 'sine' : 'triangle'
      osc.frequency.value = midiToFreq(midi)
      osc.detune.value = (this.rand() - 0.5) * 7
      const gain = ctx.createGain()
      const peak = i === 0 ? 0.11 : 0.045 / (1 + i * 0.35)
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(peak, at + 1.8 + i * 0.35)
      gain.gain.setTargetAtTime(peak * 0.55, at + 2.4, 2.2)
      gain.gain.setTargetAtTime(0, at + dur - 2.4, 1.1)
      osc.connect(gain); gain.connect(this.musicBus!)
      osc.start(at); osc.stop(at + dur + 1)
    })
  }

  private playPluck(midi: number, at: number): void {
    if (!this.ctx || !this.musicBus) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = midiToFreq(midi)
    const harmonic = ctx.createOscillator()
    harmonic.type = 'triangle'
    harmonic.frequency.value = midiToFreq(midi) * 2
    const gain = ctx.createGain()
    const hGain = ctx.createGain(); hGain.gain.value = 0.18
    const peak = 0.075 + this.rand() * 0.05
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + 0.035)
    gain.gain.exponentialRampToValueAtTime(0.0008, at + 2.6 + this.rand() * 1.6)
    osc.connect(gain); harmonic.connect(hGain); hGain.connect(gain); gain.connect(this.musicBus)
    osc.start(at); harmonic.start(at)
    osc.stop(at + 4.5); harmonic.stop(at + 4.5)
  }

  private playBird(at: number): void {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const chirps = 2 + Math.floor(this.rand() * 3)
    const base = 2400 + this.rand() * 1500
    for (let i = 0; i < chirps; i++) {
      const start = at + i * (0.16 + this.rand() * 0.12)
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      const f0 = base * (0.92 + this.rand() * 0.2)
      osc.frequency.setValueAtTime(f0, start)
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.14 + this.rand() * 0.22), start + 0.06)
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.94, start + 0.13)
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(0.016 + this.rand() * 0.014, start + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.0006, start + 0.15)
      osc.connect(gain); gain.connect(this.master)
      osc.start(start); osc.stop(start + 0.2)
    }
  }
}
