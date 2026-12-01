import type { Group, Match, PairingMode, Team } from '../types.ts'
import { MAX_PLAYERS, championPlan } from './draw.ts'

export const pairingChoices: { id: PairingMode; label: string; detail: string }[] = [
  {
    id: 'fixed',
    label: 'Cặp cố định',
    detail: 'Bạn chọn sẵn hai người thành một đôi. Đôi này giữ nguyên suốt giải.',
  },
  {
    id: 'random-match',
    label: 'Cặp random từng trận',
    detail: 'Mỗi trận ghép lại hai người mới. Điểm tính cho từng người.',
  },
  {
    id: 'random-fixed',
    label: 'Cặp random cố định',
    detail: 'Máy ghép ngẫu nhiên một lần. Đôi đó giữ nguyên suốt giải.',
  },
  {
    id: 'split-random',
    label: 'Random từ 2 đội',
    detail: 'Chia sẵn Đội 1 và Đội 2. Mỗi đôi trên sân gồm một người Đội 1 và một người Đội 2.',
  },
  {
    id: 'split-all',
    label: 'Đủ cặp với đội kia',
    detail: 'Chia sẵn Đội 1 và Đội 2. Mỗi trận ghép ngẫu nhiên một người mỗi đội. Mỗi người được ghép ít nhất một lần với từng người ở đội còn lại.',
  },
]

export function pairingLabel(mode: PairingMode) {
  return pairingChoices.find((item) => item.id === mode)?.label ?? 'Cặp random cố định'
}

export function rosterBlockReason(playerCount: number) {
  if (playerCount < 4) return 'Cần ít nhất 4 người để tạo lịch.'
  if (playerCount % 2 === 1) return `Đang có ${playerCount} người. Cần số người chẵn.`
  if (playerCount > MAX_PLAYERS) return `Nhiều nhất ${MAX_PLAYERS} người cho một giải.`
  return null
}

type Draw = { teams: Team[]; groups: Group[]; matches: Match[]; summary: string }

function shuffle<T>(items: T[], random: () => number) {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    const current = copy[index]
    copy[index] = copy[swap]
    copy[swap] = current
  }
  return copy
}

function slotTime(date: string, slotIndex: number) {
  const [year, month, day] = date.split('-').map(Number)
  const totalMinutes = 8 * 60 + slotIndex * 45
  const extraDays = Math.floor(totalMinutes / (24 * 60))
  const minuteOfDay = totalMinutes % (24 * 60)
  const stamp = new Date(Date.UTC(year, month - 1, day + extraDays))
  const yyyy = stamp.getUTCFullYear()
  const mm = String(stamp.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(stamp.getUTCDate()).padStart(2, '0')
  const hour = String(Math.floor(minuteOfDay / 60)).padStart(2, '0')
  const minute = String(minuteOfDay % 60).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}T${hour}:${minute}:00+07:00`
}

function meetings(ids: string[]): [string, string][] {
  const pairs: [string, string][] = []
  for (let left = 0; left < ids.length; left += 1) {
    for (let right = left + 1; right < ids.length; right += 1) pairs.push([ids[left], ids[right]])
  }
  return pairs
}

function fairSlots(fixtures: [string, string][], ids: string[], courts: number) {
  const remaining = fixtures.map((pair) => [...pair] as [string, string])
  const last = new Map(ids.map((id) => [id, -99]))
  const streak = new Map(ids.map((id) => [id, 0]))
  const played = new Map(ids.map((id) => [id, 0]))
  const placed: { pair: [string, string]; slot: number; court: number }[] = []
  let slot = 0
  while (remaining.length > 0) {
    let chosen: [string, string][] = [remaining[0]]
    let bestScore = Number.NEGATIVE_INFINITY
    const scoreSet = (set: [string, string][]) => {
      const used = set.flat()
      if (new Set(used).size !== used.length) return Number.NEGATIVE_INFINITY
      let score = set.length * 30
      for (const id of used) {
        const rest = slot - (last.get(id) ?? -99)
        const run = streak.get(id) ?? 0
        score += Math.min(rest, 6) * 20
        score -= (played.get(id) ?? 0) * 3
        if (rest === 1) score -= 80 + run * 120
      }
      return score
    }
    for (let left = 0; left < remaining.length; left += 1) {
      const one = scoreSet([remaining[left]])
      if (one > bestScore) {
        bestScore = one
        chosen = [remaining[left]]
      }
      if (courts < 2) continue
      for (let right = left + 1; right < remaining.length; right += 1) {
        const two = scoreSet([remaining[left], remaining[right]])
        if (two > bestScore) {
          bestScore = two
          chosen = [remaining[left], remaining[right]]
        }
      }
    }
    const used = new Set(chosen.flat())
    for (const pair of chosen) {
      const index = remaining.findIndex((item) => item[0] === pair[0] && item[1] === pair[1])
      if (index >= 0) remaining.splice(index, 1)
    }
    chosen.forEach((pair, court) => {
      for (const id of pair) {
        const gap = slot - (last.get(id) ?? -99)
        streak.set(id, gap > 1 ? 1 : (streak.get(id) ?? 0) + 1)
        last.set(id, slot)
        played.set(id, (played.get(id) ?? 0) + 1)
      }
      placed.push({ pair, slot, court })
    })
    for (const id of ids) if (!used.has(id)) streak.set(id, 0)
    slot += 1
  }
  return placed
}

function partnerKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function rotatingFixtures(ids: string[], random: () => number) {
  const target = ids.length === 4 ? 3 : ids.length / 2 - 1
  const order = new Map(shuffle(ids, random).map((id, index) => [id, index]))
  const played = new Map(ids.map((id) => [id, 0]))
  const last = new Map(ids.map((id) => [id, -99]))
  const streak = new Map(ids.map((id) => [id, 0]))
  const partners = new Map<string, number>()
  const placed: { pair: [string, string]; slot: number; court: number }[] = []
  let slot = 0
  let guard = 0
  while ([...played.values()].some((count) => count < target) && guard < ids.length * target) {
    guard += 1
    const waiting = ids.filter((id) => (played.get(id) ?? 0) < target)
    const fresh = waiting.filter((id) => slot - (last.get(id) ?? -99) > 1)
    const source = fresh.length >= 4 ? fresh : waiting
    const ranked = [...source].sort((a, b) => {
      const load = (played.get(a) ?? 0) - (played.get(b) ?? 0)
      if (load !== 0) return load
      const rest = (last.get(a) ?? -99) - (last.get(b) ?? -99)
      if (rest !== 0) return rest
      const run = (streak.get(a) ?? 0) - (streak.get(b) ?? 0)
      if (run !== 0) return run
      return (order.get(a) ?? 0) - (order.get(b) ?? 0)
    })
    const capacity = fresh.length >= 12 ? 8 : 4
    const take = Math.min(capacity, ranked.length - (ranked.length % 4))
    if (take < 4) break
    const selected = ranked.slice(0, take)
    const used = new Set(selected)
    for (let index = 0; index < selected.length; index += 4) {
      const group = selected.slice(index, index + 4)
      const [sideA, sideB] = splitGroup(group, partners)
      const court = index / 4
      placed.push({ pair: [sideA.join('|'), sideB.join('|')], slot, court })
      for (const id of group) {
        const gap = slot - (last.get(id) ?? -99)
        streak.set(id, gap > 1 ? 1 : (streak.get(id) ?? 0) + 1)
        last.set(id, slot)
        played.set(id, (played.get(id) ?? 0) + 1)
      }
      partners.set(partnerKey(sideA[0], sideA[1]), (partners.get(partnerKey(sideA[0], sideA[1])) ?? 0) + 1)
      partners.set(partnerKey(sideB[0], sideB[1]), (partners.get(partnerKey(sideB[0], sideB[1])) ?? 0) + 1)
    }
    for (const id of ids) if (!used.has(id)) streak.set(id, 0)
    slot += 1
  }
  return placed.map((item) => ({
    a: item.pair[0].split('|'),
    b: item.pair[1].split('|'),
    slot: item.slot,
    court: item.court,
  }))
}

function splitGroup(group: string[], partners: Map<string, number>): [[string, string], [string, string]] {
  const [w, x, y, z] = group
  const options: [[string, string], [string, string]][] = [
    [[w, x], [y, z]],
    [[w, y], [x, z]],
    [[w, z], [x, y]],
  ]
  options.sort((left, right) => splitCost(left, partners) - splitCost(right, partners))
  return options[0]
}

function splitCost(option: [[string, string], [string, string]], partners: Map<string, number>) {
  return (
    (partners.get(partnerKey(option[0][0], option[0][1])) ?? 0) +
    (partners.get(partnerKey(option[1][0], option[1][1])) ?? 0)
  )
}

function teamOf(tournamentId: string, playerIds: string[], names: Map<string, string>, newId: () => string): Team {
  return {
    id: newId(),
    tournamentId,
    name: playerIds.map((id) => names.get(id) ?? '').filter(Boolean).join(' / '),
    playerIds,
  }
}

function pack(
  tournamentId: string,
  startDate: string,
  teams: Team[],
  fixtures: { a: string; b: string; slot: number; court: number }[],
  summary: string,
  newId: () => string,
): Draw {
  const groupId = newId()
  const groups: Group[] = [{ id: groupId, tournamentId, name: 'Bảng A', teamIds: teams.map((team) => team.id) }]
  const matches: Match[] = fixtures.map((fixture) => ({
    id: newId(),
    tournamentId,
    stage: 'group',
    roundLabel: 'Vòng bảng',
    groupId,
    court: fixture.court === 0 ? 'Sân 1' : 'Sân 2',
    scheduledAt: slotTime(startDate, fixture.slot),
    slotA: { kind: 'team', teamId: fixture.a },
    slotB: { kind: 'team', teamId: fixture.b },
    sets: [],
    status: 'scheduled',
  }))
  return { teams, groups, matches, summary }
}

export function buildPairSchedule(options: {
  tournamentId: string
  teams: Team[]
  startDate: string
  newId?: () => string
}): Draw {
  const newId = options.newId ?? (() => crypto.randomUUID())
  const ids = options.teams.map((team) => team.id)
  const placed = fairSlots(meetings(ids), ids, 2)
  return pack(
    options.tournamentId,
    options.startDate,
    options.teams,
    placed.map((item) => ({ a: item.pair[0], b: item.pair[1], slot: item.slot, court: item.court })),
    `${championPlan(options.teams.length)} Đôi vừa đánh được xếp nghỉ trước khi đánh tiếp.`,
    newId,
  )
}

export function buildRandomFixedSchedule(options: {
  tournamentId: string
  players: { id: string; name: string }[]
  startDate: string
  newId?: () => string
  random?: () => number
}): Draw {
  const newId = options.newId ?? (() => crypto.randomUUID())
  const random = options.random ?? Math.random
  const ordered = shuffle(options.players, random)
  const teams: Team[] = []
  for (let index = 0; index < ordered.length; index += 2) {
    teams.push(
      teamOf(
        options.tournamentId,
        [ordered[index].id, ordered[index + 1].id],
        new Map(options.players.map((player) => [player.id, player.name])),
        newId,
      ),
    )
  }
  return buildPairSchedule({ tournamentId: options.tournamentId, teams, startDate: options.startDate, newId })
}

export function buildRotatingSchedule(options: {
  tournamentId: string
  players: { id: string; name: string }[]
  startDate: string
  newId?: () => string
  random?: () => number
}): Draw {
  const newId = options.newId ?? (() => crypto.randomUUID())
  const names = new Map(options.players.map((player) => [player.id, player.name]))
  const rounds = rotatingFixtures(
    options.players.map((player) => player.id),
    options.random ?? Math.random,
  )
  const teams: Team[] = []
  const fixtures: { a: string; b: string; slot: number; court: number }[] = []
  for (const round of rounds) {
    const sideA = teamOf(options.tournamentId, round.a, names, newId)
    const sideB = teamOf(options.tournamentId, round.b, names, newId)
    teams.push(sideA, sideB)
    fixtures.push({ a: sideA.id, b: sideB.id, slot: round.slot, court: round.court })
  }
  const each = options.players.length === 4 ? 3 : options.players.length / 2 - 1
  return pack(
    options.tournamentId,
    options.startDate,
    teams,
    fixtures,
    `Mỗi trận ghép cặp mới. Mỗi người đánh ${each} trận. Người vừa đánh được nghỉ khi còn người khác.`,
    newId,
  )
}

function pairsOf(ids: string[]) {
  const pairs: [string, string][] = []
  for (let left = 0; left < ids.length; left += 1) {
    for (let right = left + 1; right < ids.length; right += 1) pairs.push([ids[left], ids[right]])
  }
  return pairs
}

function remainingUnder(pool: string[], duo: [string, string], played: Map<string, number>, target: number) {
  return pool.filter((id) => {
    const next = (played.get(id) ?? 0) + (id === duo[0] || id === duo[1] ? 1 : 0)
    return next < target
  }).length
}

function mixedPlayerScore(
  id: string,
  slot: number,
  played: Map<string, number>,
  last: Map<string, number>,
  streak: Map<string, number>,
  order: Map<string, number>,
) {
  const rest = slot - (last.get(id) ?? -99)
  const run = streak.get(id) ?? 0
  let score = Math.min(rest, 6) * 20 - (played.get(id) ?? 0) * 5 - (order.get(id) ?? 0) * 0.01
  if (rest === 1) score -= 80 + run * 120
  return score
}

function bestMixedMatch(
  squadA: string[],
  squadB: string[],
  target: number,
  slot: number,
  played: Map<string, number>,
  last: Map<string, number>,
  streak: Map<string, number>,
  partners: Map<string, number>,
  opponents: Map<string, number>,
  order: Map<string, number>,
  blocked: Set<string>,
  requireRest: boolean,
) {
  const eligible = (pool: string[]) =>
    pool.filter((id) => {
      if (blocked.has(id) || (played.get(id) ?? 0) >= target) return false
      return !requireRest || slot - (last.get(id) ?? -99) !== 1
    })
  let best: { a: [string, string]; b: [string, string] } | null = null
  let bestScore = Number.NEGATIVE_INFINITY
  for (const duoA of pairsOf(eligible(squadA))) {
    if (remainingUnder(squadA, duoA, played, target) === 1) continue
    for (const duoB of pairsOf(eligible(squadB))) {
      if (remainingUnder(squadB, duoB, played, target) === 1) continue
      const options: [[string, string], [string, string]][] = [
        [[duoA[0], duoB[0]], [duoA[1], duoB[1]]],
        [[duoA[0], duoB[1]], [duoA[1], duoB[0]]],
      ]
      for (const [sideA, sideB] of options) {
        let score = 0
        for (const id of [...sideA, ...sideB]) score += mixedPlayerScore(id, slot, played, last, streak, order)
        score -= (partners.get(partnerKey(sideA[0], sideA[1])) ?? 0) * 30
        score -= (partners.get(partnerKey(sideB[0], sideB[1])) ?? 0) * 30
        score -= (opponents.get(partnerKey(sideA[0], sideB[0])) ?? 0) * 20
        score -= (opponents.get(partnerKey(sideA[1], sideB[1])) ?? 0) * 20
        if (score > bestScore) {
          bestScore = score
          best = { a: sideA, b: sideB }
        }
      }
    }
  }
  return best
}

function splitFixtures(sideA: string[], sideB: string[], random: () => number) {
  const target = sideA.length === 2 ? 1 : sideA.length - 1
  const ids = [...sideA, ...sideB]
  const order = new Map(shuffle(ids, random).map((id, index) => [id, index]))
  const played = new Map(ids.map((id) => [id, 0]))
  const last = new Map(ids.map((id) => [id, -99]))
  const streak = new Map(ids.map((id) => [id, 0]))
  const partners = new Map<string, number>()
  const opponents = new Map<string, number>()
  const placed: { a: [string, string]; b: [string, string]; slot: number; court: number }[] = []
  let slot = 0
  let guard = 0
  while ([...played.values()].some((count) => count < target) && guard < sideA.length * target * 4) {
    guard += 1
    const first = bestMixedMatch(sideA, sideB, target, slot, played, last, streak, partners, opponents, order, new Set(), false)
    if (!first) break
    const chosen = [{ ...first, court: 0 }]
    const blocked = new Set<string>([...first.a, ...first.b])
    const pending = new Map(played)
    for (const id of blocked) pending.set(id, (pending.get(id) ?? 0) + 1)
    const second = bestMixedMatch(sideA, sideB, target, slot, pending, last, streak, partners, opponents, order, blocked, true)
    if (second) chosen.push({ ...second, court: 1 })
    const used = new Set(chosen.flatMap((item) => [...item.a, ...item.b]))
    for (const item of chosen) {
      placed.push({ a: item.a, b: item.b, slot, court: item.court })
      for (const pair of [item.a, item.b]) partners.set(partnerKey(pair[0], pair[1]), (partners.get(partnerKey(pair[0], pair[1])) ?? 0) + 1)
      opponents.set(partnerKey(item.a[0], item.b[0]), (opponents.get(partnerKey(item.a[0], item.b[0])) ?? 0) + 1)
      opponents.set(partnerKey(item.a[1], item.b[1]), (opponents.get(partnerKey(item.a[1], item.b[1])) ?? 0) + 1)
    }
    for (const id of used) {
      const gap = slot - (last.get(id) ?? -99)
      streak.set(id, gap > 1 ? 1 : (streak.get(id) ?? 0) + 1)
      last.set(id, slot)
      played.set(id, (played.get(id) ?? 0) + 1)
    }
    for (const id of ids) if (!used.has(id)) streak.set(id, 0)
    slot += 1
  }
  return placed
}

export function buildSplitTeamSchedule(options: {
  tournamentId: string
  players: { id: string; name: string; squad: 1 | 2 }[]
  startDate: string
  newId?: () => string
  random?: () => number
}): Draw {
  const newId = options.newId ?? (() => crypto.randomUUID())
  const random = options.random ?? Math.random
  const names = new Map(options.players.map((player) => [player.id, player.name]))
  const sideA = shuffle(
    options.players.filter((player) => player.squad === 1).map((player) => player.id),
    random,
  )
  const sideB = shuffle(
    options.players.filter((player) => player.squad === 2).map((player) => player.id),
    random,
  )
  const rounds = splitFixtures(sideA, sideB, random)
  const teams: Team[] = []
  const fixtures: { a: string; b: string; slot: number; court: number }[] = []
  for (const round of rounds) {
    const home = teamOf(options.tournamentId, round.a, names, newId)
    const away = teamOf(options.tournamentId, round.b, names, newId)
    teams.push(home, away)
    fixtures.push({ a: home.id, b: away.id, slot: round.slot, court: round.court })
  }
  const each = sideA.length === 2 ? 1 : sideA.length - 1
  return pack(
    options.tournamentId,
    options.startDate,
    teams,
    fixtures,
    `Mỗi đôi trên sân gồm một người mỗi đội. Mỗi người đánh ${each} trận. Người vừa đánh được nghỉ khi còn người khác.`,
    newId,
  )
}

function factorPairs(size: number, random: () => number) {
  const rounds = shuffle(
    Array.from({ length: size }, (_, index) => index),
    random,
  )
  if (size % 2 === 1) rounds.push(rounds[0])
  const pairs: [number, number][] = []
  for (let index = 0; index < rounds.length; index += 2) pairs.push([rounds[index], rounds[index + 1]])
  const duplicate = pairs.findIndex(([left, right]) => left === right)
  if (duplicate >= 0) {
    const other = (duplicate + 1) % pairs.length
    const displaced = pairs[duplicate][1]
    pairs[duplicate][1] = pairs[other][0]
    pairs[other][0] = displaced
  }
  return pairs
}

function unionCycles(round: number, other: number, size: number) {
  const seen = new Array<boolean>(size).fill(false)
  const cycles: [number, number][][] = []
  for (let start = 0; start < size; start += 1) {
    if (seen[start]) continue
    const edges: [number, number][] = []
    let index = start
    let guard = 0
    do {
      seen[index] = true
      const partner = (index + round) % size
      edges.push([index, partner])
      const back = (partner - other + size) % size
      edges.push([back, partner])
      index = back
      guard += 1
    } while (index !== start && guard <= size)
    cycles.push(edges)
  }
  return cycles
}

function threePersonMatches(sideA: string[], sideB: string[]) {
  const template: [[number, number], [number, number]][] = [
    [[1, 1], [2, 2]],
    [[0, 0], [2, 2]],
    [[0, 0], [1, 1]],
    [[1, 2], [2, 1]],
    [[0, 2], [2, 0]],
    [[0, 1], [1, 0]],
  ]
  return template.map(([left, right]) => ({
    a: [sideA[left[0]], sideB[left[1]]] as [string, string],
    b: [sideA[right[0]], sideB[right[1]]] as [string, string],
  }))
}

function crossMatches(sideA: string[], sideB: string[], random: () => number) {
  const matches: { a: [string, string]; b: [string, string] }[] = []
  for (const [round, other] of factorPairs(sideA.length, random)) {
    for (const cycle of unionCycles(round, other, sideA.length)) {
      const half = cycle.length / 2
      for (let index = 0; index < half; index += 1) {
        const left = cycle[index]
        const right = cycle[index + half]
        matches.push({
          a: [sideA[left[0]], sideB[left[1]]],
          b: [sideA[right[0]], sideB[right[1]]],
        })
      }
    }
  }
  return matches
}

function scheduleCrossMatches(matches: { a: [string, string]; b: [string, string] }[]) {
  const remaining = matches.map((match) => ({ ...match, players: [...match.a, ...match.b] }))
  const ids = [...new Set(remaining.flatMap((match) => match.players))]
  const last = new Map(ids.map((id) => [id, -99]))
  const streak = new Map(ids.map((id) => [id, 0]))
  const played = new Map(ids.map((id) => [id, 0]))
  const placed: { a: [string, string]; b: [string, string]; slot: number; court: number }[] = []
  let slot = 0
  while (remaining.length > 0) {
    const still = new Set(remaining.flatMap((match) => match.players))
    let chosen = [remaining[0]]
    let bestScore = Number.NEGATIVE_INFINITY
    const scoreSet = (set: typeof remaining) => {
      const used = set.flatMap((match) => match.players)
      if (new Set(used).size !== used.length) return Number.NEGATIVE_INFINITY
      if (set.length > 1 && used.length === still.size) return Number.NEGATIVE_INFINITY
      let score = set.length * 30
      for (const id of used) {
        const rest = slot - (last.get(id) ?? -99)
        const run = streak.get(id) ?? 0
        score += Math.min(rest, 6) * 20
        score -= (played.get(id) ?? 0) * 3
        if (rest === 1) score -= 80 + run * 120
      }
      return score
    }
    for (let left = 0; left < remaining.length; left += 1) {
      const one = scoreSet([remaining[left]])
      if (one > bestScore) {
        bestScore = one
        chosen = [remaining[left]]
      }
      for (let right = left + 1; right < remaining.length; right += 1) {
        const two = scoreSet([remaining[left], remaining[right]])
        if (two > bestScore) {
          bestScore = two
          chosen = [remaining[left], remaining[right]]
        }
      }
    }
    const used = new Set(chosen.flatMap((match) => match.players))
    for (const match of chosen) {
      const index = remaining.indexOf(match)
      if (index >= 0) remaining.splice(index, 1)
    }
    chosen.forEach((match, court) => {
      placed.push({ a: match.a, b: match.b, slot, court })
      for (const id of match.players) {
        const gap = slot - (last.get(id) ?? -99)
        streak.set(id, gap > 1 ? 1 : (streak.get(id) ?? 0) + 1)
        last.set(id, slot)
        played.set(id, (played.get(id) ?? 0) + 1)
      }
    })
    for (const id of ids) if (!used.has(id)) streak.set(id, 0)
    slot += 1
  }
  return placed
}

export function buildCrossSquadSchedule(options: {
  tournamentId: string
  players: { id: string; name: string; squad: 1 | 2 }[]
  startDate: string
  newId?: () => string
  random?: () => number
}): Draw {
  const newId = options.newId ?? (() => crypto.randomUUID())
  const random = options.random ?? Math.random
  const names = new Map(options.players.map((player) => [player.id, player.name]))
  const sideA = shuffle(
    options.players.filter((player) => player.squad === 1).map((player) => player.id),
    random,
  )
  const sideB = shuffle(
    options.players.filter((player) => player.squad === 2).map((player) => player.id),
    random,
  )
  const rounds =
    sideA.length === 3
      ? threePersonMatches(sideA, sideB).map((match, slot) => ({ ...match, slot, court: 0 }))
      : scheduleCrossMatches(crossMatches(sideA, sideB, random))
  const teams: Team[] = []
  const fixtures: { a: string; b: string; slot: number; court: number }[] = []
  for (const round of rounds) {
    const home = teamOf(options.tournamentId, round.a, names, newId)
    const away = teamOf(options.tournamentId, round.b, names, newId)
    teams.push(home, away)
    fixtures.push({ a: home.id, b: away.id, slot: round.slot, court: round.court })
  }
  const each = sideA.length % 2 === 0 ? sideA.length : sideA.length + 1
  return pack(
    options.tournamentId,
    options.startDate,
    teams,
    fixtures,
    `Mỗi người được ghép với từng người ở đội kia và đánh ${each} trận. Người vừa đánh được nghỉ khi còn người khác.`,
    newId,
  )
}
