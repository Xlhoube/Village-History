import {describe,it,expect} from 'vitest'
import {createInitialWorld,stepTicks} from '../engine/simulation'
describe('C mural',()=>{it('habitantes publicam ao longo de dias',()=>{const w=createInitialWorld({},11,new Date('2026-12-22T08:00:00'));stepTicks(w,24*14);expect((w.wallPosts??[]).length).toBeGreaterThan(0);expect(w.wallPosts![0].residentName.length).toBeGreaterThan(0)})})
