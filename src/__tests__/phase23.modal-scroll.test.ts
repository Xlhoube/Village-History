import { describe, expect, it } from 'vitest'
import modal from '../components/Modal.tsx?raw'

describe('Modal: scroll não salta para cima nos re-renders do pai', () => {
  it('efeito de montagem corre uma vez, onClose via ref', () => {
    // onClose inline muda a cada render (relógio); depender dele repetia
    // o foco inicial e puxava o scroll das Definições para o topo.
    expect(modal).toContain('const onCloseRef = useRef(onClose)')
    expect(modal).toContain('onCloseRef.current()')
    expect(modal).toContain('}, [])')
    expect(modal).not.toContain('}, [onClose])')
  })

  it('foco inicial/contido/devolvido sem forçar scroll', () => {
    expect(modal).toContain('focus({ preventScroll: true })')
    expect(modal).not.toMatch(/\.focus\(\)/)
  })
})
