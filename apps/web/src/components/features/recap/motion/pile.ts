import type { RecapReaction } from "../types"

/** A falling reaction: `kind` is its reaction's index, `angle` is in radians, `landed` once it has come down on the floor or the pile. */
export type Circle = { x: number; y: number; vx: number; vy: number; r: number; angle: number; kind: number; landed: boolean }
export type Box = { left: number; top: number; right: number; bottom: number }

/** `pile`: touching a circle that has landed. */
type Contact = { hit: boolean; wall: boolean; floor: boolean; pile: boolean }
type Motion = { x: number; y: number; vx: number; vy: number }
type Workspace = { before: Motion[]; contacts: Contact[]; order: number[]; reach: number }

export const MAX_CIRCLES = 90
/** A pile of this many circles or more is drawn at the base radius. */
const FULL_PILE = 45
/** The most a circle grows, for a pile of a few. */
const LARGEST_SCALE = 2.2
/** Short steps keep a resting pile from sinking into itself under gravity. */
const STEP_SECONDS = 1 / 360
const RELAXATION_PASSES = 4
/** Speeds in mean circle radii per second, gravity per second squared, so the pile behaves alike at every size. */
const GRAVITY = 175
const BOUNCE_SPEED = 21
const CALM_SPEED = 0.6
const PUSH_SPEED = 20
/** How a circle leaves its spout: straight down, with a little sideways spread, in radii per second. */
const LAUNCH_DOWN = 30
const LAUNCH_SIDE = 7
const LAUNCH_TILT = 0.6
/** Restitution: the share of speed kept when bouncing off the floor and the walls. */
const FLOOR_RESTITUTION = 0.28
const WALL_RESTITUTION = 0.3
/** Damping per 1/120 s: along the floor, and between circles in contact. */
const DAMPING_RATE = 120
const FLOOR_DAMPING = 0.97
const CONTACT_DAMPING = 0.985

/** Advances the pile in place: gravity, then circles pushed apart and out of the walls, floor and obstacles. */
export function stepPile(circles: Circle[], walls: Box, obstacles: Box[], seconds: number): void {
    const scale = circles.reduce((sum, circle) => sum + circle.r, 0) / circles.length
    const workspace: Workspace = {
        before: circles.map(({ x, y, vx, vy }) => ({ x, y, vx, vy })),
        contacts: circles.map(() => ({ hit: false, wall: false, floor: false, pile: false })),
        order: circles.map((_, index) => index),
        reach: 2 * Math.max(...circles.map((circle) => circle.r)),
    }
    const steps = Math.ceil(seconds / STEP_SECONDS - 1e-9)
    for (let step = 0; step < steps; step++) substep(circles, walls, obstacles, seconds / steps, scale, workspace)
}

/** True once the circles have all but stopped moving. */
export function isCalm(circles: Circle[]): boolean {
    const speed = circles.reduce((sum, circle) => sum + Math.abs(circle.vx) + Math.abs(circle.vy), 0) / circles.length
    const meanRadius = circles.reduce((sum, circle) => sum + circle.r, 0) / circles.length
    return speed < CALM_SPEED * meanRadius
}

/**
 * Circles for the reactions, at most MAX_CIRCLES and at least one each, in an order that mixes the kinds.
 * Smaller piles get larger circles. A run places each one at its badge as it releases it.
 */
export function spawnCircles(reactions: RecapReaction[], radius: number): Circle[] {
    const order = interleave(circleCounts(reactions.map((reaction) => reaction.count)))
    const pileRadius = radius * pileScale(order.length)
    return order.map((kind) => newCircle(kind, pileRadius))
}

/** Smaller piles get larger circles, so they cover about as much floor as a full pile. */
function pileScale(count: number): number {
    return Math.min(LARGEST_SCALE, Math.max(1, Math.sqrt(FULL_PILE / count)))
}

/** One circle per reaction while they fit; past the limit, one each plus a share of the rest by count. */
function circleCounts(counts: number[]): number[] {
    const total = counts.reduce((sum, count) => sum + count, 0)
    if (total <= MAX_CIRCLES) return counts
    const spare = MAX_CIRCLES - counts.length
    return counts.map((count) => 1 + Math.floor((count * spare) / total))
}

function interleave(counts: number[]): number[] {
    const left = [...counts]
    const order: number[] = []
    while (left.some((count) => count > 0)) {
        left.forEach((count, kind) => {
            if (count <= 0) return
            order.push(kind)
            left[kind] = count - 1
        })
    }
    return order
}

function newCircle(kind: number, radius: number): Circle {
    return {
        x: 0,
        y: 0,
        r: radius * (0.9 + Math.random() * 0.2),
        vx: (Math.random() - 0.5) * 2 * LAUNCH_SIDE * radius,
        vy: LAUNCH_DOWN * radius,
        angle: (Math.random() - 0.5) * LAUNCH_TILT,
        kind,
        landed: false,
    }
}

function substep(circles: Circle[], walls: Box, obstacles: Box[], seconds: number, scale: number, workspace: Workspace) {
    circles.forEach((circle, index) => {
        const before = workspace.before[index]
        before.x = circle.x
        before.y = circle.y
        before.vx = circle.vx
        before.vy = circle.vy
        const contact = workspace.contacts[index]
        contact.hit = contact.wall = contact.floor = contact.pile = false
        circle.vy += GRAVITY * scale * seconds
        circle.x += circle.vx * seconds
        circle.y += circle.vy * seconds
    })
    workspace.order.sort((a, b) => circles[a].x - circles[b].x)
    for (let pass = 0; pass < RELAXATION_PASSES; pass++) {
        separate(circles, workspace)
        circles.forEach((circle, index) => confine(circle, workspace.contacts[index], walls, obstacles))
    }
    circles.forEach((circle, index) => {
        const contact = workspace.contacts[index]
        circle.landed ||= contact.floor || contact.pile
        settleVelocity(circle, workspace.before[index], contact, seconds, scale)
    })
}

/** Pushes every overlapping pair apart, half each; in order of x, so each circle checks only its near neighbours. */
function separate(circles: Circle[], { order, contacts, reach }: Workspace) {
    for (let position = 0; position < order.length; position++) {
        const i = order[position]
        for (let next = position + 1; next < order.length; next++) {
            const j = order[next]
            if (circles[j].x - circles[i].x >= reach) break
            if (!pushApart(circles[i], circles[j])) continue
            contacts[i].hit = contacts[j].hit = true
            contacts[i].pile ||= circles[j].landed
            contacts[j].pile ||= circles[i].landed
        }
    }
}

function pushApart(a: Circle, b: Circle): boolean {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const reach = a.r + b.r
    const squared = dx * dx + dy * dy
    if (squared >= reach * reach) return false
    const distance = Math.sqrt(squared)
    // Circles on the same spot part sideways.
    const nx = distance ? dx / distance : 1
    const ny = distance ? dy / distance : 0
    const push = (reach - distance) / 2
    a.x -= nx * push
    a.y -= ny * push
    b.x += nx * push
    b.y += ny * push
    return true
}

function confine(circle: Circle, contact: Contact, walls: Box, obstacles: Box[]) {
    if (circle.x < walls.left + circle.r) { circle.x = walls.left + circle.r; contact.wall = true }
    else if (circle.x > walls.right - circle.r) { circle.x = walls.right - circle.r; contact.wall = true }
    if (circle.y > walls.bottom - circle.r) { circle.y = walls.bottom - circle.r; contact.floor = true }
    else if (circle.y < walls.top + circle.r) circle.y = walls.top + circle.r
    for (const box of obstacles) if (pushOut(circle, box)) contact.hit = true
}

/** Moves a circle out of a box along the line from the box's nearest point to its centre; a centre inside leaves by the top. */
function pushOut(circle: Circle, box: Box): boolean {
    const nearestX = Math.max(box.left, Math.min(box.right, circle.x))
    const nearestY = Math.max(box.top, Math.min(box.bottom, circle.y))
    const dx = circle.x - nearestX
    const dy = circle.y - nearestY
    const distance = Math.hypot(dx, dy)
    if (distance >= circle.r) return false
    if (distance === 0) circle.y = box.top - circle.r
    else { circle.x = nearestX + (dx / distance) * circle.r; circle.y = nearestY + (dy / distance) * circle.r }
    return true
}

/** Velocity from the distance travelled, with a damped bounce off the floor and walls and damping in contact; rolls with it. */
function settleVelocity(circle: Circle, before: Motion, contact: Contact, seconds: number, scale: number) {
    const falling = before.vy + GRAVITY * scale * seconds
    let [vx, vy] = limitPush(circle, before, falling, seconds, scale)
    if (contact.floor) {
        if (falling > BOUNCE_SPEED * scale) vy = -falling * FLOOR_RESTITUTION
        vx *= Math.pow(FLOOR_DAMPING, seconds * DAMPING_RATE)
    }
    if (contact.wall) vx = -before.vx * WALL_RESTITUTION
    if (contact.hit) {
        const damping = Math.pow(CONTACT_DAMPING, seconds * DAMPING_RATE)
        vx *= damping
        vy *= damping
    }
    circle.vx = vx
    circle.vy = vy
    circle.angle += (circle.x - before.x) / circle.r
}

/** The step's velocity, with the push from overlaps capped, so circles that meet spread rather than burst. */
function limitPush(circle: Circle, before: Motion, falling: number, seconds: number, scale: number): [number, number] {
    const pushX = (circle.x - before.x) / seconds - before.vx
    const pushY = (circle.y - before.y) / seconds - falling
    const push = Math.hypot(pushX, pushY)
    const limit = PUSH_SPEED * scale
    const keep = push > limit ? limit / push : 1
    return [before.vx + pushX * keep, falling + pushY * keep]
}
