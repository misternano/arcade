/**
 * Brick Breaker: the rules and the physics, with no drawing. Everything is in a fixed logical field
 * (W × H units, y down); the page scales it to the screen. The engine is a plain mutable object that
 * the page steps every frame; things worth showing (a brick breaking, a ball lost) go on its event list,
 * each with a sequence number, so the page and the 3D scene can each read the ones they have not seen.
 */

export const W = 480
export const H = 640
export const COLS = 10
const BRICK_W = 42
const BRICK_H = 18
const GAP = 4
const SIDE = (W - (COLS * BRICK_W + (COLS - 1) * GAP)) / 2
const TOP = 70
export const PADDLE_Y = 592
export const PADDLE_H = 12
const PADDLE_W = 84
const WIDE_W = 132
export const BALL_R = 7
const PADDLE_SPEED = 620
const START_LIVES = 3
const MAX_LIVES = 5
const MAX_BALLS = 6
const POWER_CHANCE = 0.18
const POWER_W = 30
const POWER_H = 14
const POWER_FALL = 150
const WIDE_FOR = 15
const SLOW_FOR = 10
const LASER_FOR = 9
const CATCH_FOR = 18
const FIRE_FOR = 7
/** Seconds between laser volleys. */
const LASER_EVERY = 0.32
const BOLT_SPEED = 720
export const BOLT_H = 14
/** How long a caught ball waits on the paddle before it lets go by itself. */
const HOLD_FOR = 2.2
const CLEAR_PAUSE = 1.6

/** Row colours, top to bottom (indexes into the scene's palette). */
export const ROW_TONES = ["pink", "orange", "yellow", "lime", "cyan", "blue", "violet", "red"] as const
export type Tone = (typeof ROW_TONES)[number]

export type Brick = {
	id: number
	x: number
	y: number
	w: number
	h: number
	hits: number
	maxHits: number
	tone: Tone
	alive: boolean
	/** Engine time of the last hit, for a flash. */
	hitAt: number
}

export type Ball = {
	id: number
	x: number
	y: number
	vx: number
	vy: number
	stuck: boolean
	/** Where a caught ball sits along the paddle, from its centre; null for a serve. */
	held: number | null
	/** Engine time a caught ball was caught. */
	heldAt: number
}

/** A laser bolt fired up from the paddle. */
export type Bolt = { id: number; x: number; y: number }

export type PowerKind = "wide" | "multi" | "slow" | "life" | "laser" | "catch" | "fire" | "barrier"

/** What each power-up is called, and the letter on its capsule. */
export const POWERS: Record<PowerKind, { name: string; letter: string }> = {
	wide: { name: "Wide paddle", letter: "W" },
	multi: { name: "Multi-ball", letter: "M" },
	slow: { name: "Slow-mo", letter: "S" },
	life: { name: "Extra ball", letter: "+" },
	laser: { name: "Lasers", letter: "L" },
	catch: { name: "Catch", letter: "C" },
	fire: { name: "Fireball", letter: "F" },
	barrier: { name: "Barrier", letter: "B" }
}

/** How often each power-up drops, out of the total. */
const POWER_ODDS: ReadonlyArray<readonly [PowerKind, number]> = [
	["wide", 20],
	["multi", 18],
	["slow", 12],
	["laser", 15],
	["catch", 12],
	["fire", 10],
	["barrier", 9],
	["life", 4]
]
export type Power = { id: number; kind: PowerKind; x: number; y: number }

export type Status = "serve" | "play" | "clear" | "over"

export type EngineEvent = Readonly<
	{ seq: number } & (
		| { type: "break"; brick: Brick }
		| { type: "hit"; brick: Brick }
		| { type: "paddle" }
		| { type: "wall" }
		| { type: "power"; kind: PowerKind }
		| { type: "laser" }
		| { type: "barrier" }
		| { type: "life-lost" }
		| { type: "clear"; level: number; flawless: boolean }
		| { type: "over" }
		| { type: "level"; level: number }
	)
>

/** Spreads EngineEvent's union so `push` can take one member without its sequence number. */
type Distribute<T> = T extends unknown ? Omit<T, "seq"> : never
type NewEvent = Distribute<EngineEvent>

export type Input = {
	left: boolean
	right: boolean
	/** Where a finger or the mouse wants the paddle, if anywhere. */ target: number | null
}

export type Engine = {
	level: number
	lives: number
	score: number
	/** Bricks broken this game. */
	broken: number
	/** Levels cleared this game. */
	cleared: number
	status: Status
	paddle: { x: number; w: number }
	bricks: Brick[]
	balls: Ball[]
	powers: Power[]
	speed: number
	wideUntil: number
	slowUntil: number
	laserUntil: number
	catchUntil: number
	fireUntil: number
	/** A one-time floor under the paddle that bounces the next ball that would be lost. */
	barrier: boolean
	bolts: Bolt[]
	/** Engine time of the next laser volley. */
	nextVolley: number
	time: number
	clearTimer: number
	livesLostThisLevel: number
	/** The most balls in play at once this game. */
	mostBalls: number
	events: EngineEvent[]
	seq: number
	nextId: number
}

// Layouts, one string per row: a digit is a brick that takes that many hits, 0 is a gap.
const LAYOUTS: ReadonlyArray<ReadonlyArray<string>> = [
	["1111111111", "1111111111", "1111111111", "1111111111", "1111111111"],
	["2222222222", "1111111111", "1101111011", "1111111111", "2222222222", "1111111111"],
	["0000220000", "0002112000", "0021111200", "0211111120", "2111111112", "3333333333"],
	["0000330000", "0003223000", "0032112300", "0321001230", "0032112300", "0003223000", "0000330000"],
	["0010000100", "0001001000", "0033333300", "0331331330", "3333333333", "3033333303", "3030000303", "0002002000"]
]

export const LEVEL_COUNT = LAYOUTS.length

const baseSpeed = (level: number) => Math.min(520, 330 + (level - 1) * 22)

const push = (e: Engine, event: NewEvent) => {
	e.events.push({ ...event, seq: ++e.seq } as EngineEvent)
	if (e.events.length > 96) e.events.splice(0, e.events.length - 96)
}

const serveBall = (e: Engine): Ball => ({ id: e.nextId++, x: e.paddle.x, y: PADDLE_Y - BALL_R - 1, vx: 0, vy: 0, stuck: true, held: null, heldAt: 0 })

/** Ends every timed power-up and clears what they left on the field. */
const clearPowers = (e: Engine) => {
	e.wideUntil = 0
	e.slowUntil = 0
	e.laserUntil = 0
	e.catchUntil = 0
	e.fireUntil = 0
	e.bolts = []
	e.powers = []
}

const buildBricks = (e: Engine, level: number): Brick[] => {
	const layout = LAYOUTS[(level - 1) % LAYOUTS.length]!
	// Every lap through the layouts, bricks get tougher.
	const extra = Math.floor((level - 1) / LAYOUTS.length)
	const bricks: Brick[] = []
	layout.forEach((row, r) => {
		for (let c = 0; c < COLS; c++) {
			const n = Number(row[c])
			if (!n) continue
			const hits = Math.min(3, n + extra)
			bricks.push({
				id: e.nextId++,
				x: SIDE + c * (BRICK_W + GAP),
				y: TOP + r * (BRICK_H + GAP),
				w: BRICK_W,
				h: BRICK_H,
				hits,
				maxHits: hits,
				tone: ROW_TONES[r % ROW_TONES.length]!,
				alive: true,
				hitAt: -1
			})
		}
	})
	return bricks
}

const loadLevel = (e: Engine, level: number) => {
	e.level = level
	e.bricks = buildBricks(e, level)
	e.balls = [serveBall(e)]
	clearPowers(e)
	e.barrier = false
	e.speed = baseSpeed(level)
	e.livesLostThisLevel = 0
	e.status = "serve"
	push(e, { type: "level", level })
}

export const newEngine = (level = 1): Engine => {
	const e: Engine = {
		level,
		lives: START_LIVES,
		score: 0,
		broken: 0,
		cleared: 0,
		status: "serve",
		paddle: { x: W / 2, w: PADDLE_W },
		bricks: [],
		balls: [],
		powers: [],
		speed: baseSpeed(level),
		wideUntil: 0,
		slowUntil: 0,
		laserUntil: 0,
		catchUntil: 0,
		fireUntil: 0,
		barrier: false,
		bolts: [],
		nextVolley: 0,
		time: 0,
		clearTimer: 0,
		livesLostThisLevel: 0,
		mostBalls: 1,
		events: [],
		seq: 0,
		nextId: 1
	}
	loadLevel(e, level)
	return e
}

/** Sends a ball off the paddle: a serve at a small random angle, a caught ball the way the paddle would. */
const letGo = (e: Engine, b: Ball, s: number) => {
	const angle = b.held === null ? (Math.random() - 0.5) * 0.7 : Math.max(-1, Math.min(1, b.held / (e.paddle.w / 2))) * 1.05
	b.vx = Math.sin(angle) * s
	b.vy = -Math.cos(angle) * s
	b.stuck = false
	b.held = null
}

/** Releases the ball from the paddle: the serve, or any balls the Catch power-up is holding. */
export const launch = (e: Engine) => {
	if (e.status !== "serve" && e.status !== "play") return
	const s = currentSpeed(e)
	for (const b of e.balls) if (b.stuck) letGo(e, b, s)
	e.status = "play"
}

/** True while the Catch power-up holds a ball on the paddle. */
export const holding = (e: Engine) => e.status === "play" && e.balls.some((b) => b.stuck)

export const currentSpeed = (e: Engine) => e.speed * (e.time < e.slowUntil ? 0.68 : 1)

/** Keeps a ball at the given speed, and never so flat that it crawls side to side for ever. */
const normalise = (b: Ball, s: number) => {
	const len = Math.hypot(b.vx, b.vy) || 1
	b.vx = (b.vx / len) * s
	b.vy = (b.vy / len) * s
	const minVy = s * 0.28
	if (Math.abs(b.vy) < minVy) {
		b.vy = (b.vy < 0 ? -1 : 1) * minVy
		b.vx = Math.sign(b.vx || 1) * Math.sqrt(s * s - minVy * minVy)
	}
}

const damage = (e: Engine, brick: Brick) => {
	// A fireball breaks whatever it touches outright.
	brick.hits = e.time < e.fireUntil ? 0 : brick.hits - 1
	brick.hitAt = e.time
	if (brick.hits > 0) {
		e.score += 5
		push(e, { type: "hit", brick })
		return
	}
	brick.alive = false
	e.broken++
	e.score += 10 * brick.maxHits
	push(e, { type: "break", brick })
	if (Math.random() < POWER_CHANCE) {
		const odds = POWER_ODDS.filter(([kind]) => !(kind === "life" && e.lives >= MAX_LIVES) && !(kind === "barrier" && e.barrier))
		let roll = Math.random() * odds.reduce((sum, [, n]) => sum + n, 0)
		const kind = odds.find(([, n]) => (roll -= n) < 0)?.[0] ?? "wide"
		e.powers.push({ id: e.nextId++, kind, x: brick.x + brick.w / 2, y: brick.y + brick.h / 2 })
	}
}

/** Moves one ball a small step and bounces it off whatever it meets. Returns false once it is lost. */
const moveBall = (e: Engine, b: Ball, h: number, s: number): boolean => {
	b.x += b.vx * h
	b.y += b.vy * h

	if (b.x < BALL_R) {
		b.x = BALL_R
		b.vx = Math.abs(b.vx)
		push(e, { type: "wall" })
	} else if (b.x > W - BALL_R) {
		b.x = W - BALL_R
		b.vx = -Math.abs(b.vx)
		push(e, { type: "wall" })
	}
	if (b.y < BALL_R) {
		b.y = BALL_R
		b.vy = Math.abs(b.vy)
		push(e, { type: "wall" })
	}

	// The paddle sends the ball off at an angle set by where it lands: the middle straight up, the
	// ends out wide.
	const half = e.paddle.w / 2
	if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H && Math.abs(b.x - e.paddle.x) <= half + BALL_R) {
		const off = Math.max(-1, Math.min(1, (b.x - e.paddle.x) / half))
		const angle = off * 1.05
		b.vx = Math.sin(angle) * s
		b.vy = -Math.cos(angle) * s
		b.y = PADDLE_Y - BALL_R
		e.speed = Math.min(baseSpeed(e.level) + 110, e.speed + 2.5)
		push(e, { type: "paddle" })
		// Catch: the paddle holds the ball until it is launched (or lets go by itself).
		if (e.time < e.catchUntil) {
			b.stuck = true
			b.held = Math.max(-half, Math.min(half, b.x - e.paddle.x))
			b.heldAt = e.time
			b.vx = 0
			b.vy = 0
			return true
		}
	}

	// One brick per step at most, so a ball wedged between two does not flip twice and pass through.
	for (const brick of e.bricks) {
		if (!brick.alive) continue
		const cx = Math.max(brick.x, Math.min(b.x, brick.x + brick.w))
		const cy = Math.max(brick.y, Math.min(b.y, brick.y + brick.h))
		const dx = b.x - cx
		const dy = b.y - cy
		if (dx * dx + dy * dy >= BALL_R * BALL_R) continue
		if (e.time < e.fireUntil) {
			// A fireball ploughs straight through.
			damage(e, brick)
			continue
		}
		if (dx === 0 && dy === 0) {
			// Centre inside the brick (a very fast ball): back out the way it came.
			b.vy = -b.vy
			b.y += Math.sign(b.vy) * BALL_R
		} else if (Math.abs(dx) > Math.abs(dy)) {
			b.vx = Math.sign(dx) * Math.abs(b.vx)
			b.x = cx + Math.sign(dx) * BALL_R
		} else {
			b.vy = Math.sign(dy) * Math.abs(b.vy)
			b.y = cy + Math.sign(dy) * BALL_R
		}
		damage(e, brick)
		break
	}

	normalise(b, s)
	// The barrier saves one ball from the bottom edge, then it's spent.
	if (e.barrier && b.vy > 0 && b.y + BALL_R >= H - 4) {
		b.y = H - 4 - BALL_R
		b.vy = -Math.abs(b.vy)
		e.barrier = false
		push(e, { type: "barrier" })
	}
	return b.y - BALL_R < H
}

const catchPower = (e: Engine, kind: PowerKind) => {
	push(e, { type: "power", kind })
	if (kind === "wide") e.wideUntil = e.time + WIDE_FOR
	else if (kind === "slow") e.slowUntil = e.time + SLOW_FOR
	else if (kind === "life") e.lives = Math.min(MAX_LIVES, e.lives + 1)
	else if (kind === "laser") {
		e.laserUntil = e.time + LASER_FOR
		e.nextVolley = e.time
	} else if (kind === "catch") e.catchUntil = e.time + CATCH_FOR
	else if (kind === "fire") e.fireUntil = e.time + FIRE_FOR
	else if (kind === "barrier") e.barrier = true
	else {
		// Every ball in play splits in three.
		const s = currentSpeed(e)
		const born: Ball[] = []
		for (const b of e.balls) {
			// A serve stays put; a ball the paddle has caught splits off straight up.
			if (b.stuck && b.held === null) continue
			for (const turn of [-0.4, 0.4]) {
				if (e.balls.length + born.length >= MAX_BALLS) break
				const a = (b.stuck ? 0 : Math.atan2(b.vx, -b.vy)) + turn
				born.push({ id: e.nextId++, x: b.x, y: b.y, vx: Math.sin(a) * s, vy: -Math.cos(a) * s, stuck: false, held: null, heldAt: 0 })
			}
		}
		e.balls.push(...born)
		e.mostBalls = Math.max(e.mostBalls, e.balls.length)
	}
}

/** Advances the game by `dt` seconds. */
export const step = (e: Engine, dt: number, input: Input) => {
	e.time += dt
	if (e.status === "over") return

	// The paddle: a pointer drags it straight there (fast but not instant), keys slide it.
	const goal = e.time < e.wideUntil ? WIDE_W : PADDLE_W
	e.paddle.w += (goal - e.paddle.w) * Math.min(1, dt * 10)
	if (input.target != null) e.paddle.x += (input.target - e.paddle.x) * Math.min(1, dt * 22)
	if (input.left) e.paddle.x -= PADDLE_SPEED * dt
	if (input.right) e.paddle.x += PADDLE_SPEED * dt
	e.paddle.x = Math.max(e.paddle.w / 2, Math.min(W - e.paddle.w / 2, e.paddle.x))

	if (e.status === "clear") {
		e.clearTimer -= dt
		if (e.clearTimer <= 0) loadLevel(e, e.level + 1)
		return
	}

	for (const b of e.balls) {
		if (!b.stuck) continue
		b.x = e.paddle.x + (b.held ?? 0)
		b.y = PADDLE_Y - BALL_R - 1
	}

	if (e.status === "play") {
		const s = currentSpeed(e)
		// A caught ball lets go by itself after a moment, so a game can't stall.
		for (const b of e.balls) if (b.stuck && b.held !== null && e.time - b.heldAt > HOLD_FOR) letGo(e, b, s)
		// Small enough steps that a ball never skips through a brick or the paddle.
		const steps = Math.max(1, Math.ceil((s * dt) / (BALL_R * 0.7)))
		const h = dt / steps
		for (let i = 0; i < steps; i++) e.balls = e.balls.filter((b) => b.stuck || moveBall(e, b, h, s))

		if (!e.balls.length) {
			e.lives--
			e.livesLostThisLevel++
			clearPowers(e)
			push(e, { type: "life-lost" })
			if (e.lives <= 0) {
				e.status = "over"
				push(e, { type: "over" })
				return
			}
			e.balls = [serveBall(e)]
			e.status = "serve"
		}
	}

	// Lasers: a pair of bolts from the paddle's ends every so often, each breaking into the first brick it meets.
	if (e.status === "play" && e.time < e.laserUntil && e.time >= e.nextVolley) {
		e.nextVolley = e.time + LASER_EVERY
		const edge = e.paddle.w / 2 - 6
		e.bolts.push({ id: e.nextId++, x: e.paddle.x - edge, y: PADDLE_Y - 2 }, { id: e.nextId++, x: e.paddle.x + edge, y: PADDLE_Y - 2 })
		push(e, { type: "laser" })
	}
	e.bolts = e.bolts.filter((bolt) => {
		bolt.y -= BOLT_SPEED * dt
		const hit = e.bricks.find((b) => b.alive && bolt.x >= b.x && bolt.x <= b.x + b.w && bolt.y <= b.y + b.h && bolt.y + BOLT_H >= b.y)
		if (hit) damage(e, hit)
		return !hit && bolt.y + BOLT_H > 0
	})

	// Falling power-ups: caught by the paddle, or gone off the bottom.
	const half = e.paddle.w / 2
	e.powers = e.powers.filter((p) => {
		p.y += POWER_FALL * dt
		const caught =
			p.y + POWER_H / 2 >= PADDLE_Y && p.y - POWER_H / 2 <= PADDLE_Y + PADDLE_H && Math.abs(p.x - e.paddle.x) <= half + POWER_W / 2
		if (caught) catchPower(e, p.kind)
		return !caught && p.y < H + POWER_H
	})

	if (e.bricks.every((b) => !b.alive)) {
		e.cleared++
		e.score += 100 * e.level
		push(e, { type: "clear", level: e.level, flawless: e.livesLostThisLevel === 0 })
		e.status = "clear"
		e.clearTimer = CLEAR_PAUSE
		e.balls = []
		clearPowers(e)
	}
}

/** Events after `seq`, oldest first. */
export const eventsSince = (e: Engine, seq: number) => e.events.filter((ev) => ev.seq > seq)

export const POWER_SIZE = { w: POWER_W, h: POWER_H } as const
