// Compact: the office as a pixel list. One row per project, its name on a plaque, then the agents
// at work side by side at their desks, wrapping onto more lines when the panel is narrow. Whoever
// is on a break in the other layouts (done, idle, watching background tasks) is out the door at
// the row's right end, which shows how many are out. No commons, no walking, no dog.
//
// The panel keeps the mechanics (who is at work, clicks, bubbles); this file owns where things
// are and how they look, with the same sprites as Brick.

import { C, SEAT_H, SEAT_W, desk, glyph, painter, person, specialist, stool, workstation } from './sprites.js'

const M = 3 // floor around and between the rows
const PAD = 3 // inside a row, between its rug and what stands on it
const HEAD_H = 10 // the name plaque across the top of a row
const DESK_W = SEAT_W + 4 // one agent's desk, as in Brick
const STOOL_W = 9 // one specialist's stool beside it
const MAX_STOOLS = 3 // beyond this a + says there are more
const PLUS_W = 4 // room for that +
const GAP = 2 // between two agents on a line
export const DOOR_W = 14
const DOOR_H = 24
const DOOR_COL = DOOR_W + 4 // the door and the floor beside it, on a row's first line
const LABEL_PX = 10 // the nameplate's font, in CSS pixels
const CHAR_PX = 6.1 // one character of it: the font is monospace
const LABEL_CHARS = 12 // longer nameplates are cut short
/** The pixel scale: a list stays small, so it does not grow with the panel. */
export const COMPACT_SCALE = 2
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
 * Packs items of `widths` into lines: the first line `firstW` wide, the others `restW`, `gap`
 * between neighbours. An item wider than its line gets a line of its own. Returns item indices.
 */
export function packLines(widths, firstW, restW, gap) {
  const lines = []
  let line = []
  let used = 0
  widths.forEach((w, i) => {
    const room = lines.length === 0 ? firstW : restW
    if (line.length && used + gap + w > room) {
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

/** An agent's place on a line: its desk and stools, or its nameplate when that is wider. */
export function seatWidth(stools, overflow, label, scale) {
  const deskW = DESK_W + stools * STOOL_W + (overflow ? PLUS_W : 0)
  const text = Math.ceil((Math.min(label.length, LABEL_CHARS) * CHAR_PX + 4) / scale)
  return Math.max(deskW, text)
}

/**
 * The list at `scale` for a panel `cssW` wide. `helpers`: families, familySeats, activeSpecialists,
 * inRow(seat) and label(seat), the nameplate. `bots`: the bots on the floor (rooms mode only).
 * Every row is a room with its door; every agent a seat, the ones out the door at the door.
 */
export function layoutCompact(snapshot, cssW, scale, helpers, bots = []) {
  const artW = Math.max(DESK_W + DOOR_COL + (M + PAD) * 2 + 8, Math.floor(cssW / scale))
  const roomW = artW - M * 2
  const innerW = roomW - PAD * 2
  const lineH = SEAT_H + labelH(scale)
  const rooms = []
  const seats = []
  let y = M
  for (const group of compactGroups(snapshot, bots, helpers)) {
    const head = group.bot ? DESK_W + GAP : 0
    const placed = group.seats.map((s) => {
      const specs = helpers.activeSpecialists(s.staff)
      const stools = Math.min(MAX_STOOLS, specs.length)
      const overflow = Math.max(0, specs.length - MAX_STOOLS)
      return { ...s, stools, overflow, w: seatWidth(stools, overflow, helpers.label(s), scale) }
    })
    const lines = packLines(
      placed.map((s) => s.w),
      innerW - DOOR_COL - head,
      innerW,
      GAP
    )
    const h = HEAD_H + Math.max(1, lines.length) * lineH + 1
    const room = { id: group.id, x: M, y, w: roomW, h, name: group.name, bot: group.bot }
    const doorX = room.x + roomW - PAD - DOOR_W
    room.door = { x: doorX, y: y + HEAD_H + SEAT_H - DOOR_H, w: DOOR_W, h: DOOR_H, away: group.away }
    if (group.bot) room.head = { bot: group.bot, x: room.x + PAD + 2, y: y + HEAD_H }
    lines.forEach((line, li) => {
      let tx = room.x + PAD + (li === 0 ? head : 0)
      const ty = y + HEAD_H + li * lineH
      for (const i of line) {
        const s = placed[i]
        const deskW = DESK_W + s.stools * STOOL_W + (s.overflow ? PLUS_W : 0)
        const sx = tx + Math.floor((s.w - deskW) / 2) + 2
        const stoolAt = Array.from({ length: s.stools }, (_, k) => ({ x: sx - 2 + DESK_W + 1 + k * STOOL_W, y: ty + 15 }))
        seats.push({ key: s.key, desk: s.desk, staff: s.staff, room, x: sx, y: ty, slot: { x: tx, w: s.w }, stools: stoolAt, overflow: s.overflow, inRow: true })
        tx += s.w + GAP
      }
    })
    // out the door: placed at the door, so a bubble or a frame for one of them points there
    for (const s of group.away) {
      seats.push({ key: s.key, desk: s.desk, staff: s.staff, room, x: doorX + DOOR_W / 2 - SEAT_W / 2, y: room.door.y, slot: null, stools: [], overflow: 0, inRow: false })
    }
    rooms.push(room)
    y += h + M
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
    common: null,
    coordinator: null,
    teamCount: rooms.filter((r) => !r.bot).length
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

/** What is under an art point: `{ seat }`, `{ bot }` or `{ door: room }`, or null. */
export function compactAt(layout, ax, ay) {
  const inBox = ([x, y, w, h]) => ax >= x && ax < x + w && ay >= y && ay < y + h
  for (const room of layout.rooms) {
    if (!inBox([room.x, room.y, room.w, room.h])) continue
    if (room.head && inBox(compactBotBox(layout, room.head.bot.id))) return { bot: room.head.bot }
    const d = room.door
    if (inBox([d.x - 1, d.y - 1, d.w + 2, d.h + 2])) return { door: room }
    const seat = layout.seats.find((s) => s.inRow && s.room === room && inBox(compactSeatBox(layout, s)))
    return seat ? { seat } : null
  }
  return null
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
    door(p, room.door, room.door.away.length > 0)
    if (room.head) world.station(room.head)
  }
  const shown = layout.seats.filter((seat) => seat.inRow)
  // people first, then the desk over their laps, then monitors and hands, as in Brick
  for (const seat of shown) person(painter(ctx, seat.x, seat.y), seat.staff, t, false, world.awake(seat))
  for (const seat of shown) desk(painter(ctx, seat.x - 2, seat.y), DESK_W)
  for (const seat of shown) {
    workstation(painter(ctx, seat.x, seat.y), seat.staff, t, false, Boolean(seat.desk.environment), world.awake(seat))
    const specs = world.specialists(seat.staff)
    seat.stools.forEach((at, i) => {
      stool(painter(ctx, at.x, at.y))
      if (specs[i]) specialist(painter(ctx, at.x, seat.y + 4), specs[i], t)
    })
    if (seat.overflow) {
      const last = seat.stools[seat.stools.length - 1]
      glyph(p, '+', last.x + 7, seat.y + 6, C.white)
    }
  }
  for (const room of layout.rooms) {
    const plaqueW = room.w - PAD * 2 - DOOR_COL
    const textW = Math.min(plaqueW, Math.ceil((room.name.length * 7 + 8) / s))
    p(room.x + PAD, room.y + 2, textW, 7, PLAQUE)
    world.drawText(room.name, (room.x + PAD + 2) * s, (room.y + 5.5) * s, (plaqueW - 4) * s, C.white, { weight: 700, size: 11 })
    const out = room.door.away.length
    if (out) world.drawText(String(out), (room.door.x + room.door.w / 2 + 2) * s, (room.door.y + 6) * s, room.door.w * s, C.white, { align: 'center', size: 11, weight: 700, chip: PLAQUE })
  }
  const lh = layout.lineH
  for (const seat of shown) {
    const color = seat.key === world.selected ? '#2a1f6b' : PLAQUE
    world.drawText(world.nameplate(seat), (seat.slot.x + seat.slot.w / 2) * s, (seat.y + SEAT_H + (lh - SEAT_H) / 2) * s, seat.slot.w * s, color, { align: 'center', size: LABEL_PX })
  }
}
