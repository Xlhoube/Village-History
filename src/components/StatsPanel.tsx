import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { WorldState } from '../types/simulation'
import { summarizeSeries } from './statsSummary'
import { eur } from '../format'
import { useI18n } from '../i18n'

interface StatsPanelProps {
  world: WorldState
}

export function StatsPanel({ world }: StatsPanelProps) {
  const { t } = useI18n()
  const living = world.residents.filter((r) => r.alive && !r.emigrated)
  const avgWealth = living.length > 0 ? Math.round(living.reduce((a, r) => a + r.money, 0) / living.length) : 0
  const avgHappiness =
    living.length > 0 ? Math.round(living.reduce((a, r) => a + (r.mood + 100) / 2, 0) / living.length) : 0
  const houses = world.locations.filter((l) => l.type === 'casa').length
  const totalCashInServices = Math.round(world.services.reduce((a, s) => a + s.cash, 0))

  // Limitar pontos desenhados para fluidez
  const raw = world.statsHistory
  const data = raw.length > 120 ? raw.filter((_, idx) => idx % Math.ceil(raw.length / 120) === 0 || idx === raw.length - 1) : raw

  const summaries = {
    population: summarizeSeries(raw, 'population', t('stats.seriesResidents')),
    avgWealth: summarizeSeries(raw, 'avgWealth', t('stats.avgWealth'), '€'),
    happinessHealth:
      summarizeSeries(raw, 'avgHappiness', t('stats.avgHappiness'), '%') +
      ' ' +
      summarizeSeries(raw, 'avgHealth', t('stats.avgHealth'), '%'),
    circulation: summarizeSeries(raw, 'totalCashCirculation', t('stats.seriesDailyCirculation'), '€'),
  }

  return (
    <div>
      <div className="kpi-row">
        <div className="card">
          <div className="info-label">{t('stats.livingPopulation')}</div>
          <div className="panel-title">{living.length}</div>
        </div>
        <div className="card">
          <div className="info-label">{t('stats.avgWealth')}</div>
          <div className="panel-title">{eur(avgWealth)}</div>
        </div>
        <div className="card">
          <div className="info-label">{t('stats.avgHappiness')}</div>
          <div className="panel-title">{avgHappiness}%</div>
        </div>
        <div className="card">
          <div className="info-label">{t('stats.housesBuilt')}</div>
          <div className="panel-title">{houses}</div>
        </div>
        <div className="card">
          <div className="info-label">{t('stats.servicesLiquidity')}</div>
          <div className="panel-title">{eur(totalCashInServices)}</div>
        </div>
      </div>

      {data.length < 2 && (
        <div className="card" style={{ marginBottom: 14, color: 'var(--text-secondary)' }}>
          {t('stats.notEnoughDays')}
        </div>
      )}
      <div className="charts-grid">
        <div className="card">
          <h3 className="panel-title" style={{ fontSize: '1rem' }}>{t('stats.chartPopulation')}</h3>
          <div className="chart-box" role="img" aria-label={t('stats.chartAria', { summary: summaries.population })}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4dccf" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area isAnimationActive={false} type="monotone" dataKey="population" name={t('stats.seriesResidents')} stroke="#1f5c99" fill="#d9e8f5" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="chart-summary">{summaries.population}</p>
        </div>

        <div className="card">
          <h3 className="panel-title" style={{ fontSize: '1rem' }}>{t('stats.chartWealth')}</h3>
          <div className="chart-box" role="img" aria-label={t('stats.chartAria', { summary: summaries.avgWealth })}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4dccf" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line isAnimationActive={false} type="monotone" dataKey="avgWealth" name={t('stats.seriesWealth')} stroke="#2f6f55" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="chart-summary">{summaries.avgWealth}</p>
        </div>

        <div className="card">
          <h3 className="panel-title" style={{ fontSize: '1rem' }}>{t('stats.chartHappinessHealth')}</h3>
          <div className="chart-box" role="img" aria-label={t('stats.chartAria', { summary: summaries.happinessHealth })}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4dccf" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line isAnimationActive={false} type="monotone" dataKey="avgHappiness" name={t('stats.seriesHappiness')} stroke="#c78b1e" strokeWidth={2} dot={false} />
                <Line isAnimationActive={false} type="monotone" dataKey="avgHealth" name={t('stats.seriesHealth')} stroke="#1f5c99" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="chart-summary">{summaries.happinessHealth}</p>
        </div>

        <div className="card">
          <h3 className="panel-title" style={{ fontSize: '1rem' }}>{t('stats.chartCirculation')}</h3>
          <div className="chart-box" role="img" aria-label={t('stats.chartAria', { summary: summaries.circulation })}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4dccf" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area isAnimationActive={false} type="monotone" dataKey="totalCashCirculation" name={t('stats.seriesCirculation')} stroke="#b8542f" fill="#f9ebe5" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="chart-summary">{summaries.circulation}</p>
        </div>
      </div>
    </div>
  )
}
