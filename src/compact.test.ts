// Compact's rows: who is at work in the row and who is out the door, how a row wraps, and that
// nothing on a row overlaps.
import { assert, test } from 'orca/testing'
import { compactAt, compactGroups, compactSeatBox, layoutCompact, packLines, seatWidth } from './compact.js'

type Staff = { id: string; state: string; label?: string; specialists: unknown[] }
type Desk = { id: string; name: string; label: string; parentId: string | null; staff: Staff[] }

const AT_WORK = new Set(['working', 'waiting', 'blocked'])
const helpers = {
  families: (desks: Desk[]) => desks.map((d) => [d]),
  familySeats: (family: Desk[]) => family.flatMap((desk) => desk.staff.map((staff) => ({ desk, staff }))),
  activeSpecialists: (staff: Staff) => staff.specialists,
  inRow: (seat: { staff: Staff }) => AT_WORK.has(seat.staff.state),
  label: (seat: { desk: Desk }) => seat.desk.label
}

const desk = (repo: string, n: number, state = 'working', specialists = 0): Desk => ({
  id: `${repo}-${n}`,
  name: `${repo}-${n}`,
  label: `${repo}-${n}`,
  parentId: null,
  staff: state === 'asleep' ? [] : [{ id: `${repo}-agent-${n}`, state, specialists: Array.from({ length: specialists }, (_, i) => ({ id: `sp${i}` })) }]
})
const office = (floors: Record<string, Desk[]>, ownRoom: string | null = null) => ({
  at: 0,
  error: null,
  floors: Object.entries(floors).map(([repo, desks]) => (repo === ownRoom ? { repo, desks, ownRoom: true } : { repo, desks }))
})

test('waiting and blocked agents stay in the row; done, idle and watching ones are out the door', () => {
  const states = ['working', 'waiting', 'blocked', 'done', 'idle', 'monitoring']
  const [group] = compactGroups(office({ app: states.map((s, i) => desk('app', i, s)) }), [], {
    ...helpers,
    inRow: (seat: { staff: Staff }) => !['done', 'idle', 'monitoring'].includes(seat.staff.state)
  })
  assert.deepEqual(
    group.seats.map((s: any) => s.staff.state),
    ['working', 'waiting', 'blocked']
  )
  assert.equal(group.away.length, 3)
})

test('a sleeping desk is neither in the row nor out the door, and a team of sleeping desks has no row', () => {
  const groups = compactGroups(office({ app: [desk('app', 1), desk('app', 2, 'asleep')], quiet: [desk('quiet', 1, 'asleep')] }), [], helpers)
  assert.deepEqual(
    groups.map((g: any) => [g.name, g.seats.length, g.away.length]),
    [['app', 1, 0]]
  )
})

test('rows: bots first, then a room of its own, then projects by name', () => {
  const bot = { id: 'b1', name: 'Triage', desks: [desk('site', 9)] }
  const groups = compactGroups(office({ zeta: [desk('zeta', 1)], alpha: [desk('alpha', 1)], '[Bots]': [desk('bots', 1)] }, '[Bots]'), [bot], helpers)
  assert.deepEqual(
    groups.map((g: any) => g.name),
    ['Triage', '[Bots]', 'alpha', 'zeta']
  )
  // a bot with no desk awake still has its row, for itself
  const lone = compactGroups(office({}), [{ id: 'b2', name: 'Lone', desks: [] }], helpers)
  assert.equal(lone.length, 1)
})

test('lines wrap when the next one would not fit, and the first line is shorter for the door', () => {
  assert.deepEqual(packLines([10, 10, 10, 10], 25, 40, 2), [[0, 1], [2, 3]])
  assert.deepEqual(packLines([10, 10, 10, 10, 10], 21, 40, 2), [[0], [1, 2, 3], [4]])
  // an agent wider than the line still gets one, alone
  assert.deepEqual(packLines([50, 10], 30, 30, 2), [[0], [1]])
  assert.deepEqual(packLines([], 30, 30, 2), [])
})

test('an agent takes its desk and stools, or its nameplate when that is wider', () => {
  assert.equal(seatWidth(0, 0, 'ab', 2), 24)
  assert.equal(seatWidth(2, 0, 'ab', 2), 24 + 18)
  assert.ok(seatWidth(0, 0, 'TYC-10658', 2) > 24)
  // a nameplate is cut short, so a long one does not widen the seat without end
  assert.equal(seatWidth(0, 0, 'x'.repeat(40), 2), seatWidth(0, 0, 'x'.repeat(12), 2))
})

const overlap = ([ax, ay, aw, ah]: number[], [bx, by, bw, bh]: number[]) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah

for (const width of [360, 900]) {
  test(`at ${width}px nothing on a row overlaps, and everything stays inside its row`, () => {
    const floors = {
      app: [1, 2, 3, 4, 5, 6, 7].map((n) => desk('app', n, n === 3 ? 'waiting' : 'working', n === 2 ? 4 : 0)),
      site: [desk('site', 1), desk('site', 2, 'done')],
      idle: [desk('idle', 1, 'done')]
    }
    const layout = layoutCompact(office(floors), width, 2, helpers, [{ id: 'b', name: 'Bot', desks: [desk('x', 1)] }])
    assert.equal(layout.rooms.length, 4)
    for (let i = 1; i < layout.rooms.length; i++) {
      const [a, b] = [layout.rooms[i - 1], layout.rooms[i]]
      assert.ok(a.y + a.h <= b.y, `${a.name} runs into ${b.name}`)
    }
    for (const room of layout.rooms) {
      const inside = (box: number[]) => box[0] >= room.x && box[0] + box[2] <= room.x + room.w && box[1] >= room.y && box[1] + box[3] <= room.y + room.h
      const d = room.door
      assert.ok(inside([d.x, d.y, d.w, d.h]), `${room.name}'s door sticks out`)
      const boxes = layout.seats.filter((s: any) => s.room === room && s.inRow).map((s: any) => compactSeatBox(layout, s))
      for (const box of boxes) {
        assert.ok(inside(box), `a seat sticks out of ${room.name}`)
        assert.ok(!overlap(box, [d.x, d.y, d.w, d.h]), `a seat covers ${room.name}'s door`)
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `two seats overlap in ${room.name}`)
      if (room.head) for (const box of boxes) assert.ok(!overlap(box, [room.head.x - 2, room.head.y, 24, 22]), 'a seat covers the bot')
    }
    // the narrow panel wraps the big team onto more lines than the wide one
    const app = layout.rooms.find((r: any) => r.name === 'app')
    if (width === 360) assert.ok(app.h > layout.lineH * 2)
    else assert.ok(app.h < layout.lineH * 2)
  })
}

test('door counts, and a click finds the door, a seat or the bot', () => {
  const layout = layoutCompact(office({ app: [desk('app', 1), desk('app', 2, 'done'), desk('app', 3, 'idle')] }), 600, 2, helpers, [
    { id: 'b', name: 'Bot', desks: [] }
  ])
  const app = layout.rooms.find((r: any) => r.name === 'app')
  assert.equal(app.door.away.length, 2)
  assert.equal(layout.rooms.find((r: any) => r.name === 'Bot').door.away.length, 0)
  const d = app.door
  assert.equal(compactAt(layout, d.x + 2, d.y + 2).door, app)
  const seat = layout.seats.find((s: any) => s.inRow && s.room === app)
  assert.equal(compactAt(layout, seat.x + 4, seat.y + 8).seat.key, seat.key)
  const bot = layout.rooms.find((r: any) => r.head).head
  assert.equal(compactAt(layout, bot.x + 4, bot.y + 8).bot.id, 'b')
  // the staff count keeps everyone, at work or out the door
  assert.equal(layout.seats.length, 3)
})
