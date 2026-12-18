// Compact: the office as a pixel list. One row per project, its name on a plaque, then the agents
// at work side by side at their desks, wrapping onto more lines when the panel is narrow. Whoever
// is done or idle (on a break in the other layouts) is out the door at
// the row's right end, which shows how many are out. Subagents stand on a line of their own under
// their agent's desk, joined to it by a bracket in the agent's shirt colour. A row is never more
// than those two lines: when a team does not fit across, the rest of it goes into another row
// under it, with the team's name and a number. No commons, no walking, no dog.
//
// The panel keeps the mechanics (who is at work, clicks, bubbles); this file owns where things
// are and how they look, with the same sprites as Brick.

import { C, SEAT_H, SEAT_W, desk, glyph, look, painter, person, roleColor, walker, workstation } from './sprites.js'

const M = 3 // floor around and between the rows
const PAD = 3 // inside a row, between its rug and what stands on it
const HEAD_H = 10 // the name plaque across the top of a row
const DESK_W = SEAT_W + 4 // one agent's desk, as in Brick
const SUB_W = 8 // one subagent on the line under its agent
const SUB_GAP = 4 // between two of them: half a subagent
export const SUB_PITCH = SUB_W + SUB_GAP
const MAX_SUBS = 4 // beyond this a +N says how many more
const PLUS_W = 10 // room for that +N
const SUB_H = 24 // the subagents' line: the bracket, room for a ? or !, then the subagents standing
const GAP = 2 // between two agents on a line
export const DOOR_W = 14
const DOOR_H = 24
const DOOR_COL = DOOR_W + 4 // the door and the floor beside it, on a row's first line
const LABEL_PX = 10 // the nameplate's font, in CSS pixels
const CHAR_PX = 6.1 // one character of it: the font is monospace
const LABEL_CHARS = 12 // longer nameplates are cut short
/** The pixel scale: a list stays small, so it does not grow with the panel. */
export const COMPACT_SCALE = 2
// for a family whose agent wears the same shirt as its neighbour's: bracket colours that tell them apart
const FAMILY_COLORS = ['#5b8cff', '#ff7a6b', '#47c98f', '#f2b134', '#a66bff', '#2cc4d4', '#ef6aa8']
const PLANK = '#d9c8a4'
const SEAM = '#c9b78f'
const PLAQUE = '#2a2633'

/** How tall a nameplate is under a desk, in art pixels at `scale`. */
const labelH = (scale) => Math.ceil((LABEL_PX + 4) / scale)

/**
 * The rows of the list: one per bot (rooms mode: the bot at its head, its desks after it), then one
 * per project, a team with a room of its own (the [Bots] office) first, then by name, so rows stay
 * put while agents come and go. Every agent is in `seats`; `inRow(seat)` says whether it is at work,
 * else it is out the door. A project with no agent at all is left out, as in Brick.
 */
export function compactGroups(snapshot, bots, { families, familySeats, inRow }) {
  const groupOf = (id, name, desks, bot = null) => {
    const seats = families(desks.filter((d) => d.staff.length > 0))
      .flatMap(familySeats)
      .map((s) => ({ ...s, key: `${s.desk.id}|${s.staff.id}` }))
    return { id, name, bot, seats: seats.filter((s) => inRow(s)), away: seats.filter((s) => !inRow(s)) }
  }
  const botRows = (bots ?? []).map((bot) => groupOf(`bot:${bot.id}`, bot.name, bot.desks, bot))
  const teams = [...(snapshot?.floors ?? [])]
    .sort((a, b) => Number(b.ownRoom === true) - Number(a.ownRoom === true) || a.repo.localeCompare(b.repo))
    .map((floor) => groupOf(`team:${floor.repo}`, floor.repo, floor.desks))
    .filter((g) => g.seats.length + g.away.length > 0)
  return [...botRows, ...teams]
}

/**
 * Whether an agent is at work in the row, by its state: everyone but the done and idle, who are
 * out the door once `stillAtDesk` (the Stay at desk when done delay) is over. One waiting on
 * background tasks stays at its desk here, though it takes a break in Brick and the Loft.
 */
export function atWork(state, stillAtDesk = false) {
  return !(state === 'done' || state === 'idle') || stillAtDesk
}

/**
 * Packs items of `widths` into lines: the first line `firstW` wide, the others `restW`, `gap`
 * between neighbours. An item wider than its line gets a line of its own; one too wide for the
 * first line that would fit a later one leaves the first line empty. Returns item indices.
 */
export function packLines(widths, firstW, restW, gap) {
  const lines = []
  let line = []
  let used = 0
  widths.forEach((w, i) => {
    const room = lines.length === 0 ? firstW : restW
    if (!line.length && lines.length === 0 && w > firstW && w <= restW) lines.push([])
    else if (line.length && used + gap + w > room) {
      lines.push(line)
      line = []
      used = 0
    }
    used += (line.length ? gap : 0) + w
    line.push(i)
  })
  if (line.length) lines.push(line)
  return lines
}

/** How wide an agent's subagents stand on the line under it: the first MAX_SUBS, then +N. */
export function familyWidth(subs) {
  if (subs === 0) return 0
  return Math.min(subs, MAX_SUBS) * SUB_PITCH - SUB_GAP + (subs > MAX_SUBS ? PLUS_W : 0)
}

/** An agent's place on a line: its desk, its nameplate or its subagents, whichever is widest. */
export function seatWidth(subs, label, scale) {
  const text = Math.ceil((Math.min(label.length, LABEL_CHARS) * CHAR_PX + 4) / scale)
  return Math.max(DESK_W, text, familyWidth(subs))
}

/**
 * The list at `scale` for a panel `cssW` wide. `helpers`: families, familySeats, activeSpecialists,
 * inRow(seat) and label(seat), the nameplate. `bots`: the bots on the floor (rooms mode only).
 * Every row is a room: one line of agents, and a line under it for their subagents when any has
 * one, each family centred under its agent. A team too wide for one row goes on in more rows
 * (`part` 2, 3...) under the first, which alone has the door and, for a bot, the bot at its head.
 * Every agent is a seat, the ones out the door at the door.
 */
export function layoutCompact(snapshot, cssW, scale, helpers, bots = []) {
  const artW = Math.max(DESK_W + DOOR_COL + (M + PAD) * 2 + 8, Math.floor(cssW / scale))
  const roomW = artW - M * 2
  const innerW = roomW - PAD * 2
  const lineH = SEAT_H + labelH(scale)
  const rooms = []
  const seats = []
  const specs = []
  let y = M
  for (const group of compactGroups(snapshot, bots, helpers)) {
    const head = group.bot ? DESK_W + GAP : 0
    const placed = group.seats.map((s) => {
      const subs = helpers.activeSpecialists(s.staff)
      return { ...s, subs, w: seatWidth(subs.length, helpers.label(s), scale) }
    })
    const lines = packLines(
      placed.map((s) => s.w),
      innerW - DOOR_COL - head,
      innerW,
      GAP
    )
    // a line of agents is followed by a line for their subagents, when any of them has one
    const subLine = (line) => line.some((i) => placed[i].subs.length > 0)
    let first = null
    for (const [li, line] of (lines.length ? lines : [[]]).entries()) {
      const h = HEAD_H + lineH + (subLine(line) ? SUB_H : 0) + 1
      const part = li + 1
      const room = { id: part === 1 ? group.id : `${group.id}#${part}`, x: M, y, w: roomW, h, name: part === 1 ? group.name : `${group.name} ·${part}`, team: group.name, part, bot: group.bot, door: null }
      if (part === 1) {
        first = room
        room.door = { x: room.x + roomW - PAD - DOOR_W, y: y + HEAD_H + SEAT_H - DOOR_H, w: DOOR_W, h: DOOR_H, away: group.away }
        if (group.bot) room.head = { bot: group.bot, x: room.x + PAD + 2, y: y + HEAD_H }
      }
      const ty = y + HEAD_H
      let tx = room.x + PAD + (part === 1 ? head : 0)
      let before = null // the colour of the family to the left on this line
      for (const i of line) {
        const s = placed[i]
        const sx = tx + Math.floor((s.w - DESK_W) / 2) + 2
        const seat = { key: s.key, desk: s.desk, staff: s.staff, room, x: sx, y: ty, slot: { x: tx, w: s.w }, family: null, inRow: true }
        if (s.subs.length) {
          // centred under the desk; the desk is centred in the slot, so under the slot's middle
          const fw = familyWidth(s.subs.length)
          const fx = tx + Math.floor((s.w - fw) / 2)
          const fy = ty + lineH
          const shown = s.subs.slice(0, MAX_SUBS)
          // the agent's shirt, unless the family beside it has that colour already
          const shirt = look(s.staff.id || 'x').shirt
          const color = shirt !== before ? shirt : FAMILY_COLORS.find((c) => c !== before)
          before = color
          seat.family = { x: fx, y: fy, w: fw, more: s.subs.length - shown.length, color }
          shown.forEach((spec, k) => specs.push({ key: `${s.key}|${spec.id}`, seat, spec, x: fx + k * SUB_PITCH, y: fy + 8 }))
        }
        seats.push(seat)
        tx += s.w + GAP
      }
      rooms.push(room)
      y += h + M
    }
    const door = first.door
    // out the door: placed at the door, so a bubble or a frame for one of them points there
    for (const s of group.away) {
      seats.push({ key: s.key, desk: s.desk, staff: s.staff, room: first, x: door.x + DOOR_W / 2 - SEAT_W / 2, y: door.y, slot: null, family: null, inRow: false })
    }
  }
  const artH = y
  return {
    compact: true,
    artW,
    artH,
    scale,
    lineH,
    building: { w: artW, h: artH },
    rooms,
    seats,
    specs,
    common: null,
    coordinator: null,
    teamCount: rooms.filter((r) => !r.bot && r.part === 1).length
  }
}

/** A seat's box on screen, for clicks and the selection frame: its place on the line, or the door. */
export function compactSeatBox(layout, seat) {
  if (!seat.inRow) {
    const d = seat.room.door
    return [d.x, d.y, d.w, d.h]
  }
  return [seat.slot.x, seat.y, seat.slot.w, layout.lineH]
}

/** A bot's box at the head of its row, or null. */
export function compactBotBox(layout, botId) {
  const head = layout.rooms.find((r) => r.head?.bot.id === botId)?.head
  return head ? [head.x - 2, head.y, DESK_W, SEAT_H] : null
}

/** A subagent's box on its line, for clicks, its bubble and the selection frame. */
export const compactSpecBox = (sp) => [sp.x, sp.y - 3, SUB_W, 18]

/** What is under an art point: `{ seat }`, `{ spec }`, `{ bot }` or `{ door: room }`, or null. */
export function compactAt(layout, ax, ay) {
  const inBox = ([x, y, w, h]) => ax >= x && ax < x + w && ay >= y && ay < y + h
  for (const room of layout.rooms) {
    if (!inBox([room.x, room.y, room.w, room.h])) continue
    if (room.head && inBox(compactBotBox(layout, room.head.bot.id))) return { bot: room.head.bot }
    const d = room.door
    if (d && inBox([d.x - 1, d.y - 1, d.w + 2, d.h + 2])) return { door: room }
    const spec = layout.specs.find((sp) => sp.seat.room === room && inBox(compactSpecBox(sp)))
    if (spec) return { spec }
    const seat = layout.seats.find((s) => s.inRow && s.room === room && inBox(compactSeatBox(layout, s)))
    return seat ? { seat } : null
  }
  return null
}

/**
 * How a subagent stands, by its state: 'busy' working at a laptop held in front of it (working, or
 * watching background tasks), 'waiting' or 'blocked' still with its ? or ! over its head, 'resting'
 * with the laptop shut under its arm (done or idle).
 */
export function subagentPose(state) {
  if (state === 'working' || state === 'monitoring') return 'busy'
  if (state === 'waiting' || state === 'blocked') return state
  return 'resting'
}

/**
 * A subagent on its line, 8 x 15 from its top left: Brick's standing figure facing you with the
 * role colour on its shirt, never swaying. Busy, it types on a laptop whose screen works like the
 * agents' monitors; the only motion is the screen and its hands.
 */
function subagent(p, spec, t) {
  walker(p, spec, t, false, false, roleColor(spec.role))
  const pose = subagentPose(spec.state)
  if (pose === 'busy') {
    const { skin } = look(spec.id || 'specialist')
    p(1, 9, 6, 4, C.frame) // the lid, its screen toward you as on the desks
    p(2, 10, 4, 2, C.screen)
    if (spec.state === 'working') {
      const colors = [C.green, C.blue, C.amber]
      for (let line = 0; line < 2; line++) p(2, 10 + line, 1 + ((t + line * 3) % 4), 1, colors[(line + (t >> 2)) % 3])
    } else {
      p(2, 11, 1 + (t % 4), 1, C.green)
    }
    p(0, 13, 8, 1, '#c8c6d4') // the keys
    if (spec.state === 'working') {
      p(t % 2, 12, 2, 1, skin)
      p(6 - (t % 2), 12, 2, 1, skin)
    }
  } else if (pose === 'resting') {
    p(7, 7, 1, 5, '#8e92a6') // the laptop, shut, under its arm
  } else {
    glyph(p, pose === 'waiting' ? '?' : '!', 2, -5, pose === 'waiting' ? C.amber : C.red)
  }
}

/** A row's rug: the area rug of Brick's rooms, rounded corners and a darker rim. */
function rug(p, { x, y, w, h }, carpet) {
  p(x + 2, y, w - 4, h, carpet)
  p(x, y + 2, w, h - 4, carpet)
  p(x + 1, y + 1, w - 2, h - 2, carpet)
  p(x + 3, y + 2, w - 6, 1, 'rgba(255,255,255,0.10)')
  p(x + 2, y + h - 1, w - 4, 1, 'rgba(0,0,0,0.18)')
  p(x + w - 1, y + 2, 1, h - 4, 'rgba(0,0,0,0.12)')
}

/** The door at a row's right end: closed when nobody is out, ajar with light behind it when some are. */
function door(p, d, open) {
  const { x, y, w, h } = d
  p(x - 1, y - 1, w + 2, h + 1, '#6b4226') // frame
  p(x, y, w, h, open ? '#2b2230' : '#9c6534')
  if (open) {
    // the door swung in, a strip of it at the hinge, and daylight on the floor
    p(x, y, 4, h, '#b77a45')
    p(x + 1, y + 1, 2, h - 2, '#9c6534')
    p(x + 4, y + h - 3, w - 4, 3, '#f2d98c')
    p(x + 6, y + h - 5, w - 7, 2, 'rgba(242,217,140,0.45)')
  } else {
    p(x + 2, y + 2, w - 4, 8, '#b77a45')
    p(x + 2, y + 12, w - 4, h - 14, '#b77a45')
    p(x + w - 4, y + 12, 2, 2, '#f2b134') // knob
  }
  p(x - 2, y + h, w + 4, 1, '#6b4226') // sill
}

/**
 * Draws the list. `world`: tick, awake(seat) for one that just finished and sits up, carpet(room),
 * station(head) to draw a bot at its desk, nameplate(seat), drawText as in the panel, selected.
 */
export function drawCompact(ctx, layout, world) {
  const p = painter(ctx)
  const t = world.tick
  const { w, h } = layout.building
  const s = layout.scale
  p(0, 0, w, h, PLANK)
  for (let ly = 3; ly < h; ly += 4) p(0, ly, w, 1, SEAM)
  for (const room of layout.rooms) {
    rug(p, room, world.carpet(room))
    if (room.door) door(p, room.door, room.door.away.length > 0)
    if (room.head) world.station(room.head)
  }
  const shown = layout.seats.filter((seat) => seat.inRow)
  // people first, then the desk over their laps, then monitors and hands, as in Brick
  for (const seat of shown) person(painter(ctx, seat.x, seat.y), seat.staff, t, false, world.awake(seat))
  for (const seat of shown) desk(painter(ctx, seat.x - 2, seat.y), DESK_W)
  for (const seat of shown) workstation(painter(ctx, seat.x, seat.y), seat.staff, t, false, Boolean(seat.desk.environment), world.awake(seat))
  // each family: a stem down from under the nameplate, a bar across, a tick down to each subagent
  for (const seat of shown) {
    const f = seat.family
    if (!f) continue
    const mid = seat.x + SEAT_W / 2 - 1
    const kids = layout.specs.filter((sp) => sp.seat === seat)
    // never narrower than the desk's middle third, so one subagent's link reads as a bracket, not a !
    const left = Math.min(mid - 3, kids[0].x + 1)
    const right = Math.max(mid + 5, kids[kids.length - 1].x + 7)
    p(mid, f.y, 2, 2, f.color)
    p(left, f.y + 2, right - left, 1, f.color)
    // no tick over one with a ? or ! there: the mark hangs from the bar instead
    for (const sp of kids) if (subagentPose(sp.spec.state) !== 'waiting' && subagentPose(sp.spec.state) !== 'blocked') p(sp.x + 3, f.y + 3, 2, 2, f.color)
  }
  for (const sp of layout.specs) subagent(painter(ctx, sp.x, sp.y), sp.spec, t)
  for (const room of layout.rooms) {
    const plaqueW = room.w - PAD * 2 - (room.door ? DOOR_COL : 0)
    const textW = Math.min(plaqueW, Math.ceil((room.name.length * 7 + 8) / s))
    p(room.x + PAD, room.y + 2, textW, 7, PLAQUE)
    world.drawText(room.name, (room.x + PAD + 2) * s, (room.y + 5.5) * s, (plaqueW - 4) * s, C.white, { weight: 700, size: 11 })
    const out = room.door?.away.length
    if (out) world.drawText(String(out), (room.door.x + room.door.w / 2 + 2) * s, (room.door.y + 6) * s, room.door.w * s, C.white, { align: 'center', size: 11, weight: 700, chip: PLAQUE })
  }
  for (const seat of shown) {
    const f = seat.family
    if (f?.more) world.drawText(`+${f.more}`, (f.x + f.w - PLUS_W + 1) * s, (f.y + 15) * s, PLUS_W * s, PLAQUE, { size: 9, weight: 700 })
  }
  const lh = layout.lineH
  for (const seat of shown) {
    const color = seat.key === world.selected ? '#2a1f6b' : PLAQUE
    world.drawText(world.nameplate(seat), (seat.slot.x + seat.slot.w / 2) * s, (seat.y + SEAT_H + (lh - SEAT_H) / 2) * s, seat.slot.w * s, color, { align: 'center', size: LABEL_PX })
  }
}
