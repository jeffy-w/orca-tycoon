// Compact's rows: who is at work in the row and who is out the door, how a row wraps, and that
// nothing on a row overlaps.
import { assert, test } from 'orca/testing'
import { atWork, compactAt, compactGroups, compactSeatBox, compactSpecBox, familyWidth, layoutCompact, packLines, SUB_PITCH, seatWidth, subagentPose } from './compact.js'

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

test('waiting, blocked and watching agents stay in the row; done and idle ones are out the door', () => {
  const states = ['working', 'waiting', 'blocked', 'done', 'idle', 'monitoring']
  const [group] = compactGroups(office({ app: states.map((s, i) => desk('app', i, s)) }), [], {
    ...helpers,
    inRow: (seat: { staff: Staff }) => atWork(seat.staff.state)
  })
  assert.deepEqual(
    group.seats.map((s: any) => s.staff.state),
    ['working', 'waiting', 'blocked', 'monitoring']
  )
  assert.deepEqual(
    group.away.map((s: any) => s.staff.state),
    ['done', 'idle']
  )
  // one that just finished stays at its desk while Stay at desk when done lasts
  assert.equal(atWork('done', true), true)
  assert.equal(atWork('done', false), false)
  assert.equal(atWork('monitoring', false), true)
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
  // too wide for the first line (beside the door and a bot) but not for the next: the first stays empty
  assert.deepEqual(packLines([35, 3], 30, 40, 2), [[], [0, 1]])
})

test('an agent takes its desk, its nameplate or its subagents, whichever is widest', () => {
  assert.equal(seatWidth(0, 'ab', 2), 24)
  assert.equal(seatWidth(2, 'ab', 2), 24)
  assert.ok(seatWidth(0, 'TYC-10658', 2) > 24)
  // four subagents are wider than a desk: the slot widens for them
  assert.equal(seatWidth(4, 'ab', 2), familyWidth(4))
  assert.ok(familyWidth(4) > 24)
  // half a subagent (8 wide) between neighbours
  assert.equal(SUB_PITCH, 12)
  assert.equal(familyWidth(1), 8)
  assert.equal(familyWidth(2), 8 + 4 + 8)
  // the widest family, four and a +N, still fits the first row of the narrowest panel (180px at 2x)
  assert.ok(familyWidth(9) <= 90 - 6 - 6 - 18)
  // past four, a +N instead of more of them
  assert.ok(familyWidth(9) === familyWidth(5) && familyWidth(5) > familyWidth(4))
  // a nameplate is cut short, so a long one does not widen the seat without end
  assert.equal(seatWidth(0, 'x'.repeat(40), 2), seatWidth(0, 'x'.repeat(12), 2))
})

test('subagents stand on a line under their agent, centred under its desk, never under a neighbour', () => {
  const floors = { app: [desk('app', 1, 'working', 1), desk('app', 2), desk('app', 3, 'working', 2), desk('app', 4, 'working', 5)] }
  const layout = layoutCompact(office(floors), 900, 2, helpers)
  const [room] = layout.rooms
  // one line of agents and one of subagents under it
  assert.equal(room.h, 10 + layout.lineH + 24 + 1)
  assert.equal(layout.specs.length, 1 + 2 + 4)
  for (const seat of layout.seats) {
    const kids = layout.specs.filter((sp: any) => sp.seat === seat)
    if (!kids.length) {
      assert.equal(seat.family, null)
      continue
    }
    const deskMid = seat.x - 2 + 12
    const familyMid = seat.family.x + seat.family.w / 2
    assert.ok(Math.abs(deskMid - familyMid) <= 1.5, `${seat.key}'s subagents are off centre`)
    for (const sp of kids) {
      const [x, y, w] = compactSpecBox(sp)
      assert.ok(x >= seat.slot.x - 1 && x + w <= seat.slot.x + seat.slot.w + 1, `${sp.key} stands under a neighbour`)
      assert.ok(y >= seat.y + layout.lineH, `${sp.key} is not below the line of agents`)
    }
  }
  assert.equal(layout.seats.find((s: any) => s.key === 'app-4|app-agent-4').family.more, 1)
})

test('no line of subagents when nobody in the row has one', () => {
  const layout = layoutCompact(office({ app: [desk('app', 1), desk('app', 2)] }), 900, 2, helpers)
  assert.equal(layout.rooms[0].h, 10 + layout.lineH + 1)
  assert.equal(layout.specs.length, 0)
})

test('a team too wide for one row goes on in more rows, in order, each with its own subagents line', () => {
  const floors = { app: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => desk('app', n, n === 6 ? 'done' : 'working', n % 2)) }
  const layout = layoutCompact(office(floors), 360, 2, helpers)
  const rooms = layout.rooms.filter((r: any) => r.team === 'app')
  assert.ok(rooms.length >= 2)
  assert.deepEqual(
    rooms.map((r: any) => r.name),
    rooms.map((_: any, i: number) => (i === 0 ? 'app' : `app ·${i + 1}`))
  )
  // one line of agents per row, and in the order they came
  for (const room of rooms) assert.equal(new Set(layout.seats.filter((s: any) => s.room === room && s.inRow).map((s: any) => s.y)).size, 1)
  const order = layout.seats.filter((s: any) => s.inRow).map((s: any) => s.key)
  assert.deepEqual(order, [1, 2, 3, 4, 5, 7, 8].map((n) => `app-${n}|app-agent-${n}`))
  // each row: a subagents line only when one of its agents has subagents, under its own agents
  for (const room of rooms) {
    const kids = layout.specs.filter((sp: any) => sp.seat.room === room)
    assert.equal(room.h, 10 + layout.lineH + (kids.length ? 24 : 0) + 1)
    for (const sp of kids) assert.ok(sp.y > room.y + 10 + layout.lineH && sp.y < room.y + room.h)
  }
  // one door, on the first row, counting the whole team
  assert.equal(rooms[0].door.away.length, 1)
  for (const room of rooms.slice(1)) assert.equal(room.door, null)
  // still one team
  assert.equal(layout.teamCount, 1)
})

test('a row never holds more than one line of agents and one of subagents', () => {
  for (const width of [180, 360, 600, 900]) {
    const floors = { big: Array.from({ length: 20 }, (_, n) => desk('big', n, 'working', n % 6)) }
    const layout = layoutCompact(office(floors), width, 2, helpers, [{ id: 'b', name: 'Bot', desks: [desk('bd', 1, 'working', 5), desk('bd', 2)] }])
    for (const room of layout.rooms) {
      const ys = new Set(layout.seats.filter((s: any) => s.room === room && s.inRow).map((s: any) => s.y))
      assert.ok(ys.size <= 1, `${room.name} at ${width}px has ${ys.size} lines of agents`)
      assert.ok(room.h <= 10 + layout.lineH + 24 + 1)
    }
  }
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
    assert.equal(new Set(layout.rooms.map((r: any) => r.team)).size, 4)
    for (let i = 1; i < layout.rooms.length; i++) {
      const [a, b] = [layout.rooms[i - 1], layout.rooms[i]]
      assert.ok(a.y + a.h <= b.y, `${a.name} runs into ${b.name}`)
    }
    for (const room of layout.rooms) {
      const inside = (box: number[]) => box[0] >= room.x && box[0] + box[2] <= room.x + room.w && box[1] >= room.y && box[1] + box[3] <= room.y + room.h
      const d = room.door ?? { x: -99, y: -99, w: 0, h: 0 }
      if (room.door) assert.ok(inside([d.x, d.y, d.w, d.h]), `${room.name}'s door sticks out`)
      const boxes = layout.seats.filter((s: any) => s.room === room && s.inRow).map((s: any) => compactSeatBox(layout, s))
      for (const box of boxes) {
        assert.ok(inside(box), `a seat sticks out of ${room.name}`)
        assert.ok(!overlap(box, [d.x, d.y, d.w, d.h]), `a seat covers ${room.name}'s door`)
      }
      for (const sp of layout.specs.filter((sp: any) => sp.seat.room === room)) boxes.push(compactSpecBox(sp))
      for (const box of boxes) assert.ok(inside(box), `something sticks out of ${room.name}`)
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `two people overlap in ${room.name}`)
      if (room.head) for (const box of boxes) assert.ok(!overlap(box, [room.head.x - 2, room.head.y, 24, 22]), 'a seat covers the bot')
    }
    // the narrow panel splits the big team into more rows; the wide one keeps it in one
    const apps = layout.rooms.filter((r: any) => r.team === 'app').length
    if (width === 360) assert.ok(apps > 1)
    else assert.equal(apps, 1)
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

test('a subagent at work types at its laptop, one that needs you stands still with its mark, a finished one rests', () => {
  assert.equal(subagentPose('working'), 'busy')
  assert.equal(subagentPose('monitoring'), 'busy')
  assert.equal(subagentPose('waiting'), 'waiting')
  assert.equal(subagentPose('blocked'), 'blocked')
  assert.equal(subagentPose('done'), 'resting')
  assert.equal(subagentPose('idle'), 'resting')
})

test('neighbouring subagents stand half a subagent apart, inside their own slot', () => {
  const layout = layoutCompact(office({ app: [desk('app', 1, 'working', 3), desk('app', 2, 'working', 2)] }), 900, 2, helpers)
  for (const seat of layout.seats) {
    const xs = layout.specs.filter((sp: any) => sp.seat === seat).map((sp: any) => sp.x)
    for (let i = 1; i < xs.length; i++) assert.equal(xs[i] - xs[i - 1], 12)
    assert.ok(seat.slot.w >= seat.family.w)
  }
})
