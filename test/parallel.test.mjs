import test from 'node:test'
import assert from 'node:assert/strict'
import {markParallel} from '../dist/parallel.js'

test('markParallel matches brute-force unit occupancy', () => {
  let s = 0x9e3779b9
  const rnd = n => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) % n }
  for (let trial = 0; trial < 300; trial++) {
    const units = Array(30).fill(0)
    const events = Array.from({ length: rnd(14) }, (_, i) => {
      const started = rnd(20), at = started + rnd(10), pending = rnd(8) === 0
      if (!pending) for (let t = started; t < at; t++) units[t]++
      return { agent: 'a' + rnd(4), label: 'e' + i, started, at, pending }
    })
    markParallel(events)
    assert.ok(events.every(e => !e.pending || e.parallel === undefined))
    const groups = events.flatMap(e => (e.parallel ? [e.parallel] : [])).sort((a, b) => a.start - b.start)
    groups.forEach((g, i) => {
      assert.equal(Math.max(...g.spans.map(s=>s.track))+1, g.peak)
      const slice = units.slice(g.start, g.end)
      assert.ok(g.start >= (i ? groups[i - 1].end : 0) && g.peak > 1 && slice.length > 0 && slice.every(c => c > 0))
      assert.strictEqual(g.peak, Math.max(...slice))
      assert.strictEqual(g.overlap, slice.filter(c => c > 1).length)
    })
    const brutePeak = Math.max(0, ...units)
    assert.strictEqual(groups.reduce((a, g) => a + g.overlap, 0), units.filter(c => c > 1).length)
    assert.strictEqual(Math.max(0, ...groups.map(g => g.peak)), brutePeak > 1 ? brutePeak : 0)
  }
})
