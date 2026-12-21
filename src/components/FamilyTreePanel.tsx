import type { Resident, WorldState } from '../types/simulation'

interface FamilyTreePanelProps {
  world: WorldState
  onSelectResident: (id: string) => void
}

/** Calcula a geração de cada residente para posicionar em camadas horizontais */
function computeGenerations(residents: Resident[]): Map<string, number> {
  const byId = new Map(residents.map((r) => [r.id, r]))
  const memo = new Map<string, number>()

  const getGen = (id: string, stack = new Set<string>()): number => {
    if (memo.has(id)) return memo.get(id)!
    if (stack.has(id)) return 0
    stack.add(id)
    const r = byId.get(id)
    if (!r || r.parentIds.length === 0) {
      memo.set(id, 0)
      return 0
    }
    const maxParent = Math.max(...r.parentIds.map((pid) => getGen(pid, stack)))
    const gen = maxParent + 1
    memo.set(id, gen)
    return gen
  }

  for (const r of residents) {
    getGen(r.id)
  }
  return memo
}

/** Ordena geração 0 juntando casais e colocando primeiro quem tem filhos, e gerações seguintes abaixo dos pais */
export function FamilyTreePanel({ world, onSelectResident }: FamilyTreePanelProps) {
  const gens = computeGenerations(world.residents)
  const layers = new Map<number, Resident[]>()
  for (const r of world.residents) {
    const g = gens.get(r.id) ?? 0
    if (!layers.has(g)) layers.set(g, [])
    layers.get(g)!.push(r)
  }

  // Agrupar casais adjacentes na geração 0
  const rootLayer = layers.get(0) ?? []
  const orderedRoots: Resident[] = []
  const seen = new Set<string>()
  const withChildrenFirst = [...rootLayer].sort((a, b) => b.childIds.length - a.childIds.length)
  for (const r of withChildrenFirst) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    orderedRoots.push(r)
    if (r.partnerId && !seen.has(r.partnerId)) {
      const partner = rootLayer.find((p) => p.id === r.partnerId)
      if (partner) {
        seen.add(partner.id)
        orderedRoots.push(partner)
      }
    }
  }
  layers.set(0, orderedRoots)

  const maxGen = Math.max(0, ...Array.from(layers.keys()))
  const nodeW = 128
  const nodeH = 52
  const colGap = 12
  const rowGap = 68
  const padX = 20
  const padY = 20

  // Calcular layout compacto com quebra de linha automática para residentes sem filhos/pais
  const couplesAndFamilies = orderedRoots.filter((r) => r.partnerId || r.childIds.length > 0)
  const singles = orderedRoots.filter((r) => !r.partnerId && r.childIds.length === 0)

  const pos = new Map<string, { x: number; y: number }>()
  const topWidth = Math.max(760, couplesAndFamilies.length * (nodeW + colGap) + padX * 2)

  // Posicionar famílias principais centradas na primeira linha
  const famStartX = (topWidth - couplesAndFamilies.length * (nodeW + colGap) + colGap) / 2
  couplesAndFamilies.forEach((r, idx) => {
    pos.set(r.id, {
      x: famStartX + idx * (nodeW + colGap),
      y: padY,
    })
  })

  // Posicionar cada geração descendente centrada sob o ponto médio dos pais
  for (let g = 1; g <= maxGen; g++) {
    const list = layers.get(g) ?? []
    const desired = list.map((child) => {
      const parentXs = child.parentIds
        .map((pid) => pos.get(pid))
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .map((p) => p.x)
      const targetX = parentXs.length > 0 ? parentXs.reduce((a, b) => a + b, 0) / parentXs.length : padX
      return { child, targetX }
    })
    desired.sort((a, b) => a.targetX - b.targetX)
    let cursorX = padX
    for (const item of desired) {
      const x = Math.max(cursorX, Math.min(topWidth - padX - nodeW, item.targetX))
      pos.set(item.child.id, { x, y: padY + g * (nodeH + rowGap) })
      cursorX = x + nodeW + colGap
    }
  }

  // Residentes independentes (sem pais/filhos registados) em grelha limpa por baixo
  const singlesStartY = padY + (maxGen + 1) * (nodeH + rowGap) + 28
  const cols = Math.max(4, Math.floor((topWidth - padX * 2) / (nodeW + colGap)))
  const singleRows = Math.ceil(singles.length / cols)
  singles.forEach((r, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    pos.set(r.id, {
      x: padX + col * (nodeW + colGap),
      y: singlesStartY + row * (nodeH + 14),
    })
  })

  const svgH = singles.length > 0 ? singlesStartY + singleRows * (nodeH + 14) + padY : padY + (maxGen + 1) * (nodeH + rowGap) + padY

  return (
    <div>
      <div style={{ marginBottom: 10, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
        Linhas tracejadas indicam casais; linhas contínuas ligam pais e filhos. Clique em qualquer pessoa para abrir a ficha.
      </div>
      <div className="family-canvas">
        <svg viewBox={`0 0 ${topWidth} ${svgH}`} style={{ width: '100%', maxWidth: topWidth, height: 'auto', display: 'block', margin: '0 auto' }} role="img" aria-label="Árvore genealógica de Valadares">
          {/* Ligações de casamento */}
          {world.residents.map((r) => {
            if (!r.partnerId || r.id > r.partnerId) return null
            const pa = pos.get(r.id)
            const pb = pos.get(r.partnerId)
            if (!pa || !pb) return null
            return (
              <line
                key={`m_${r.id}_${r.partnerId}`}
                x1={pa.x + nodeW / 2}
                y1={pa.y + nodeH / 2}
                x2={pb.x + nodeW / 2}
                y2={pb.y + nodeH / 2}
                stroke="#b8542f"
                strokeWidth={2.2}
                strokeDasharray="5 4"
              />
            )
          })}

          {/* Ligações pais -> filhos */}
          {world.residents.map((child) => {
            const pc = pos.get(child.id)
            if (!pc) return null
            return child.parentIds.map((pid) => {
              const pp = pos.get(pid)
              if (!pp) return null
              const x1 = pp.x + nodeW / 2
              const y1 = pp.y + nodeH
              const x2 = pc.x + nodeW / 2
              const y2 = pc.y
              const midY = (y1 + y2) / 2
              return (
                <path
                  key={`p_${pid}_${child.id}`}
                  d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                  fill="none"
                  stroke="#7b8794"
                  strokeWidth={1.6}
                />
              )
            })
          })}

          {singles.length > 0 && (
            <text x={padX} y={singlesStartY - 12} fontSize={11} fontWeight={700} fill="#52606d">
              OUTROS MORADORES DE VALADARES
            </text>
          )}

          {/* Nós dos residentes */}
          {world.residents.map((r) => {
            const p = pos.get(r.id)
            if (!p) return null
            return (
              <g
                key={r.id}
                transform={`translate(${p.x}, ${p.y})`}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectResident(r.id)}
              >
                <rect
                  width={nodeW}
                  height={nodeH}
                  rx={8}
                  fill={r.alive ? '#ffffff' : '#edeae2'}
                  stroke={r.alive ? (r.gender === 'F' ? '#b8542f' : '#1f5c99') : '#9aa5b1'}
                  strokeWidth={1.6}
                />
                <text x={9} y={20} fontSize={11.5} fontWeight={700} fill="#1f2933">
                  {r.firstName} {!r.alive ? '†' : ''}
                </text>
                <text x={9} y={36} fontSize={10} fill="#52606d">
                  {r.lastName} · {r.alive ? `${r.age} anos` : `${r.birthYear}–${r.deathYear}`}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
