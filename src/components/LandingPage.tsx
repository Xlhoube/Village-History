import { useState } from 'react'
import { BookOpen, CloudRain, GitFork, Moon, Sparkles, Sun, TrainFront, Trash2, Users, Waves } from 'lucide-react'
import { DAY_PHASE_LABELS, formatDateFull, SEASON_LABELS } from '../engine/clock'
import { villageTimeLabelOf } from '../engine/generations'
import { WEATHER_LABELS } from '../engine/weather'
import type { AmbientPrefs } from '../engine/ambientSound'
import type { CloudIdentity } from '../engine/cloud'
import type { WorldState } from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'
import { SetupMenu, type SetupChoices } from './SetupMenu'

interface LandingPageProps {
  world: WorldState | null
  hasSave: boolean
  /** Reinício confirmado: mostrar só a configuração/fundação. */
  restarting?: boolean
  sound: AmbientPrefs
  onSoundChange: (prefs: AmbientPrefs) => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  onEnter: () => void
  onCreateVillage: (choices: SetupChoices) => Promise<void> | void
  cloudPairingCode?: string | null
  onLinkCode?: (code: string) => Promise<string | null>
  accountEmail?: string | null
  onAccount?: (identity: CloudIdentity) => Promise<void>
  onLogout?: () => Promise<void>
  /** Apaga local + nuvem; devolve mensagem de erro ou null. */
  onDeleteVillage?: () => Promise<string | null>
  notice?: string | null
}

const FEATURES = [
  {
    icon: Users,
    title: 'Moradores com vida própria',
    text: 'Personalidades, memórias, relações, empregos, casamentos e filhos — decidem por si, todos os dias.',
  },
  {
    icon: TrainFront,
    title: 'O mundo lá fora chega',
    text: 'Comboio e barco trazem parentes, turistas, feirantes e até um circo. Alguns ficam para sempre.',
  },
  {
    icon: BookOpen,
    title: 'Crónica e jornal',
    text: 'Diário da aldeia, resumo de cada dia e jornal semanal com as notícias que importam (e as outras).',
  },
  {
    icon: GitFork,
    title: 'Genealogia viva',
    text: 'Famílias que crescem e se cruzam ao longo de anos simulados, árvore navegável incluída.',
  },
  {
    icon: CloudRain,
    title: 'Tempo real de Valadares',
    text: 'Meteorologia verdadeira de Vila Nova de Gaia, transposta para a estação em que a aldeia vive.',
  },
  {
    icon: Sparkles,
    title: 'Governo Local',
    text: 'Os habitantes pedem à Junta: uma casa, um serviço, obras. Tu deliberas com o orçamento da aldeia.',
  },
]

function HeroScene({ world }: { world: WorldState | null }) {
  const biome = world?.villageProfile?.biome ?? world?.config?.biome ?? 'costa'
  const phase = world?.clock.dayPhase ?? 'dia'
  const night = phase === 'noite' || phase === 'madrugada'
  const sunset = phase === 'por_do_sol' || phase === 'amanhecer'
  return (
    <svg className="landing-scene" viewBox="0 0 640 300" role="img"
      aria-label={biome === 'costa'
        ? (night ? 'A aldeia à noite, com janelas acesas e o mar calmo' : 'A aldeia junto ao mar, com casas, igreja e estação')
        : 'A aldeia entre campos e árvores, com casas, igreja e estação'}>
      <defs>
        <linearGradient id="landing-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={night ? '#16233f' : sunset ? '#f2a65a' : '#a8d4ea'} />
          <stop offset="100%" stopColor={night ? '#2b3d5f' : sunset ? '#f7d9a8' : '#eaf6fb'} />
        </linearGradient>
        <linearGradient id="landing-sea" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={night ? '#1d3a52' : '#2e86a8'} />
          <stop offset="100%" stopColor={night ? '#2c5568' : '#45a3ba'} />
        </linearGradient>
      </defs>
      <rect width="640" height="300" fill="url(#landing-sky)" />
      {night ? (
        <>
          <circle cx="556" cy="52" r="21" fill="#f8f4dc" />
          <circle cx="566" cy="46" r="18" fill="#1d2c4a" opacity="0.85" />
          {[[70, 40], [150, 70], [250, 34], [360, 58], [450, 30], [610, 96], [110, 110], [520, 120]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2.2 : 1.4} fill="#fffbe8" opacity="0.9" />
          ))}
        </>
      ) : (
        <circle cx={sunset ? 120 : 548} cy={sunset ? 150 : 56} r="27" fill="#fbbf24" opacity="0.95" />
      )}
      <g className="landing-clouds" fill="#ffffff" opacity={night ? 0.16 : 0.85}>
        <ellipse cx="150" cy="62" rx="52" ry="15" />
        <ellipse cx="185" cy="52" rx="36" ry="13" />
        <ellipse cx="430" cy="88" rx="60" ry="14" />
      </g>
      {/* mar e praia (só na costa; nos outros biomas, campo/pasto/floresta) */}
      <rect x="0" y="176" width="196" height="124"
        fill={biome === 'costa' ? 'url(#landing-sea)' : biome === 'montanha' ? '#b9c8a4' : biome === 'floresta' ? '#7fae7d' : '#d9c47a'} />
      {biome === 'costa' && (
      <g className="landing-waves" stroke="#ffffff" strokeWidth="3" fill="none" opacity="0.75" strokeLinecap="round">
        <path d="M8 214 q18 -8 36 0 t36 0 t36 0" />
        <path d="M20 248 q18 -8 36 0 t36 0 t36 0" />
        <path d="M4 278 q18 -8 36 0 t36 0 t36 0" />
      </g>
      )}
      <path d="M176 176 L238 176 L268 300 L196 300 Z" fill="#ead8b1" />
      {/* colina da aldeia */}
      <path d="M238 300 L238 206 Q360 168 470 190 Q580 208 640 196 L640 300 Z" fill={night ? '#33523f' : '#8db379'} />
      {/* casas */}
      {[
        [292, 196, '#f6ead2', '#b8542f'], [348, 182, '#ffffff', '#a34a28'], [470, 190, '#f3e2c7', '#b8542f'],
        [524, 204, '#ffffff', '#8f4a2d'], [404, 206, '#fbf3df', '#c05f36'],
      ].map(([x, y, wall, roof], i) => (
        <g key={i}>
          <rect x={Number(x)} y={Number(y)} width="44" height="34" rx="3" fill={String(wall)} />
          <path d={`M${Number(x) - 5} ${Number(y)} L${Number(x) + 22} ${Number(y) - 19} L${Number(x) + 49} ${Number(y)} Z`} fill={String(roof)} />
          <rect x={Number(x) + 7} y={Number(y) + 9} width="10" height="11" fill={night ? '#ffd97a' : '#7fb2cc'} />
          <rect x={Number(x) + 27} y={Number(y) + 9} width="10" height="11" fill={night ? '#ffca55' : '#7fb2cc'} />
          <rect x={Number(x) + 18} y={Number(y) + 18} width="9" height="16" fill="#6b4a2f" />
        </g>
      ))}
      {/* igreja */}
      <g>
        <rect x="428" y="150" width="34" height="58" fill="#fdfbf7" />
        <path d="M424 150 L445 128 L466 150 Z" fill="#8f4a2d" />
        <rect x="441" y="112" width="8" height="20" fill="#fdfbf7" />
        <path d="M438 112 L445 100 L452 112 Z" fill="#8f4a2d" />
        <circle cx="445" cy="168" r="8" fill={night ? '#ffd97a' : '#7fb2cc'} />
      </g>
      {/* comboio a chegar */}
      <g className="landing-train">
        <rect x="520" y="248" width="104" height="24" rx="7" fill="#2563a6" />
        <rect x="520" y="248" width="104" height="7" rx="3" fill="#f8fafc" />
        {[532, 552, 572, 592].map((x) => (
          <rect key={x} x={x} y="258" width="12" height="9" rx="2" fill={night ? '#ffd97a' : '#bfe0f2'} />
        ))}
        <circle cx="540" cy="276" r="6" fill="#334155" />
        <circle cx="596" cy="276" r="6" fill="#334155" />
      </g>
      <rect x="470" y="282" width="170" height="4" fill="#8d8578" />
      {/* árvores */}
      {[[272, 238], [382, 240], [500, 246], [612, 232]].map(([x, y], i) => (
        <g key={i}>
          <rect x={x - 2} y={y} width="4" height="16" fill="#6b4a2f" />
          <circle cx={x} cy={y - 8} r="15" fill={night ? '#2c5a41' : '#4e8a5a'} />
          <circle cx={x - 11} cy={y} r="10" fill={night ? '#35684c' : '#5d9c6a'} />
        </g>
      ))}
    </svg>
  )
}

export function LandingPage({ world, hasSave, restarting = false, sound, onSoundChange, theme, onThemeChange, onEnter, onCreateVillage, cloudPairingCode, onLinkCode, accountEmail, onAccount, onLogout, onDeleteVillage, notice }: LandingPageProps) {
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTyped, setDeleteTyped] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteNameOk = Boolean(world) &&
    deleteTyped.trim().toLowerCase() === world!.villageName.trim().toLowerCase()
  const confirmDelete = async () => {
    if (!onDeleteVillage || !deleteNameOk || deleteBusy) return
    setDeleteBusy(true); setDeleteError(null)
    const error = await onDeleteVillage()
    setDeleteBusy(false)
    if (error) setDeleteError(error)
    else { setDeleteOpen(false); setDeleteTyped('') }
  }
  const population = world ? world.residents.filter((r) => r.alive && !r.emigrated).length : 0
  const lastEntry = world?.diary[0]
  const headline = world?.newspapers[0]?.leadHeadline

  return (
    <div className="landing">
      <a className="skip-link" href="#landing-entrar">Saltar para entrar na aldeia</a>
      <header className="landing-top">
        <span className="landing-brand"><Waves size={17} aria-hidden="true" /> Aldeia Viva</span>
        <div className="theme-bar" role="group" aria-label="Tema da página">
          {THEME_OPTIONS.map((opt) => (
            <button key={opt.value} type="button"
              className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
              aria-pressed={theme === opt.value}
              onClick={() => onThemeChange(opt.value)}>
              {opt.label}
            </button>
          ))}
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-text">
            <p className="landing-eyebrow">Valadares · Vila Nova de Gaia</p>
            <h1 id="landing-title" className="landing-title">{restarting ? 'Fundar uma nova aldeia' : (world?.villageName ?? 'Valadares')}</h1>
            <p className="landing-lede">
              Uma aldeia costeira que vive sozinha: <strong>1 hora real = 1 dia na aldeia</strong>,
              mesmo com a página fechada. Tu observas, segues quem quiseres — e, muito de vez em
              quando, deliberas na Junta os pedidos dos habitantes.
            </p>

            {world && hasSave && !restarting ? (
              <div className="landing-status" role="status">
                <div className="landing-status-row">
                  <span>🌱 {villageTimeLabelOf(world)} · {String(world.clock.hour).padStart(2, '0')}:00</span>
                  <span>{formatDateFull(world.clock)}</span>
                  <span>{SEASON_LABELS[world.clock.season]} · {DAY_PHASE_LABELS[world.clock.dayPhase]}</span>
                </div>
                <div className="landing-status-row">
                  <span><strong>{population}</strong> residentes</span>
                  <span><strong>{world.visitors?.length ?? 0}</strong> visitantes</span>
                  <span>{WEATHER_LABELS[world.weather.condition]} · {Math.round(world.weather.temperature)}°C</span>
                </div>
                {headline ? (
                  <p className="landing-headline">🗞️ {headline}</p>
                ) : lastEntry ? (
                  <p className="landing-headline">Último acontecimento: {lastEntry.title}</p>
                ) : null}
              </div>
            ) : (
              <p className="landing-status landing-status-new" role="status">
                Uma nova aldeia está pronta a nascer, com os primeiros moradores a acordar junto ao mar.
              </p>
            )}

            <div className="landing-actions">
              <SetupMenu
                hasSave={hasSave && !restarting}
                initialOpen={restarting}
                currentVillageName={restarting ? undefined : world?.villageName}
                sound={sound}
                onSoundChange={onSoundChange}
                theme={theme}
                onThemeChange={onThemeChange}
                onContinue={onEnter}
                onCreate={onCreateVillage}
                cloudPairingCode={cloudPairingCode}
                onLinkCode={onLinkCode}
                accountEmail={accountEmail}
                onAccount={onAccount}
                onLogout={onLogout}
                currentVillageId={world?.villageProfile?.id}
              >
              {notice && <p className="landing-status" role="status">{notice}</p>}
              {world && hasSave && !restarting && onDeleteVillage && (
                <div className="delete-village">
                  {!deleteOpen ? (
                    <button type="button" className="btn danger"
                      onClick={() => { setDeleteOpen(true); setDeleteError(null) }}>
                      <Trash2 size={14} aria-hidden="true" /> Apagar aldeia
                    </button>
                  ) : (
                    <div className="delete-village-confirm" role="alertdialog"
                      aria-label={`Apagar a aldeia ${world.villageName}`}>
                      <p>
                        Apagar <strong>«{world.villageName}»</strong> para sempre,
                        neste aparelho e na nuvem da tua conta? Não há volta atrás.
                        Exporta um backup antes, se quiseres guardar a crónica.
                      </p>
                      <label>
                        Escreve o nome da aldeia para confirmar:
                        <input className="input" value={deleteTyped} autoComplete="off"
                          placeholder={world.villageName}
                          onChange={(e) => setDeleteTyped(e.target.value)} />
                      </label>
                      {deleteError && <p role="alert">{deleteError}</p>}
                      <div className="delete-village-actions">
                        <button type="button" className="btn" disabled={deleteBusy}
                          onClick={() => { setDeleteOpen(false); setDeleteTyped(''); setDeleteError(null) }}>
                          Cancelar
                        </button>
                        <button type="button" className="btn danger"
                          disabled={!deleteNameOk || deleteBusy}
                          onClick={() => { void confirmDelete() }}>
                          {deleteBusy ? 'A apagar…' : 'Apagar para sempre'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <InstallButton />
              <p className="landing-sound-note">
                {sound.enabled
                  ? 'Som ambiente da aldeia — pássaros, grilos, festa, sinos e o comboio, conforme a vida da aldeia.'
                  : 'Podes ligá-lo aqui ou nas Definições, quando quiseres.'}
              </p>
              </SetupMenu>
            </div>
          </div>
          <HeroScene world={restarting ? null : world} />
        </section>

        <section className="landing-features" aria-label="O que acontece na aldeia">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <article key={title} className="landing-feature">
              <span className="landing-feature-icon" aria-hidden="true"><Icon size={18} /></span>
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          ))}
        </section>

        <footer className="landing-footer">
          <span>{world?.clock.dayPhase === 'noite' || world?.clock.dayPhase === 'madrugada'
            ? <><Moon size={14} aria-hidden="true" /> Agora é noite na aldeia — quase toda a gente dorme.</>
            : <><Sun size={14} aria-hidden="true" /> A aldeia está acordada e a mexer.</>}</span>
          <span>Grátis, sem contas. A aldeia guarda-se neste aparelho e, com a nuvem ligada, segue-te para outros aparelhos.</span>
        </footer>
      </main>
    </div>
  )
}
