/**
 * Horse racing: a field of six with hidden form, a seeded race model, odds worked out by running the
 * same card many times, and bet settlement. A race is decided the moment its card is drawn (the seed is
 * fixed), and the 3D view only replays the trace.
 */

export const FIELD = 6
/** Track length in world units (a horse is about two long). */
export const DISTANCE = 300
/** Trace samples per second. */
export const RATE = 20
/** The house keeps this share of every pound of fair odds. */
const EDGE = 0.12
/** Spread of a horse's form on the day, as a share of its speed. */
const DAY_FORM = 0.022
const STUMBLE_CHANCE = 0.12
const SIMS = 1200

export type Horse = Readonly<{
	id: number
	name: string
	/** Jockey silks, a neon colour. */
	silk: number
	cap: number
	/** Cruising speed, world units per second. */
	speed: number
	/** How far into the race (0..1) the horse starts to tire. */
	stamina: number
	/** How fast it slows once tired. */
	fade: number
	/** Extra speed in the final stretch. */
	kick: number
	/** 0..1: how steadily it runs (less noise). */
	grit: number
}>

export type Odds = Readonly<{ win: number; place: number; pWin: number; pPlace: number }>

export type Card = Readonly<{ seed: number; horses: ReadonlyArray<Horse>; odds: ReadonlyArray<Odds> }>

export type Trace = Readonly<{
	/** positions[h][i]: horse h's distance at sample i. */
	positions: ReadonlyArray<Float32Array>
	/** Finishing order, first to last, by horse id. */
	order: ReadonlyArray<number>
	/** Each horse's time over the line, seconds. */
	times: ReadonlyArray<number>
	/** Seconds the whole trace runs (the field crosses, then pulls up). */
	duration: number
}>

export type BetKind = "win" | "place"
export type Bet = Readonly<{ id: number; horse: number; kind: BetKind; amount: number; odds: number }>

const NAMES = [
	"Neon Thunder",
	"Pixel Pete",
	"Glitch Gallop",
	"Turbo Hay",
	"Insert Coin",
	"Lag Spike",
	"Joystick Jill",
	"Combo Breaker",
	"High Score",
	"Coin Op",
	"Cheat Code",
	"Boss Rush",
	"Extra Life",
	"Player Two",
	"Continue",
	"Speedrun",
	"Respawn",
	"Hitbox",
	"Frame Skip",
	"Overclock",
	"Pixel Dust",
	"Bonus Round",
	"Power Up",
	"Last Life",
	"Sprite Lite",
	"Big Byte",
	"Warp Zone",
	"Mega Mane"
]

const SPEED_LO = 16.4
const SPEED_HI = 17.2

const SILKS = [0xff4fa8, 0x3ee8ff, 0xffd43b, 0x8cff5a, 0xff8a3d, 0xa98bff, 0xff4d5e, 0x4f8dff, 0xf4efe1]

/** A small seeded random generator (mulberry32). */
export const rng = (seed: number) => {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = a
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

const pick = <T>(list: ReadonlyArray<T>, n: number, rand: () => number): T[] => {
	const pool = [...list]
	const out: T[] = []
	while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!)
	return out
}

/** Draws a fresh field. */
export const drawField = (seed: number): Horse[] => {
	const rand = rng(seed ^ 0x9e3779b9)
	const names = pick(NAMES, FIELD, rand)
	const silks = pick(SILKS, FIELD, rand)
	return names.map((name, id) => ({
		id,
		name,
		silk: silks[id]!,
		cap: SILKS[Math.floor(rand() * SILKS.length)]!,
		speed: SPEED_LO + rand() * (SPEED_HI - SPEED_LO),
		stamina: 0.5 + rand() * 0.45,
		fade: 1 + rand() * 2.5,
		kick: rand() * 1.2,
		grit: 0.2 + rand() * 0.7
	}))
}

/**
 * Runs one race. With `trace` it records every horse's position (and lets the field pull up past the
 * line); without, it only returns the finishing order, for the odds.
 */
export function run(horses: ReadonlyArray<Horse>, seed: number, trace: true): Trace
export function run(horses: ReadonlyArray<Horse>, seed: number, trace?: false): number[]
export function run(horses: ReadonlyArray<Horse>, seed: number, trace = false): Trace | number[] {
	const rand = rng(seed)
	const dt = 1 / RATE
	const n = horses.length
	const pos = new Float64Array(n)
	const vel = new Float64Array(n)
	const noise = new Float64Array(n)
	const times: number[] = Array(n).fill(0)
	const finished: number[] = []
	// Each horse breaks from the gate a touch differently, runs to its form on the day (a few percent
	// either side), and now and then takes a stumble somewhere down the track.
	const reaction = horses.map(() => rand() * 0.35)
	const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
	const day = horses.map(() => 1 + gauss() * DAY_FORM)
	const stumble = horses.map(() => (rand() < STUMBLE_CHANCE ? 0.15 + rand() * 0.7 : 2))
	const stumbled = horses.map(() => false)
	const samples: number[][] = horses.map(() => [])
	let t = 0
	let after = 0
	while (true) {
		for (let h = 0; h < n; h++) {
			const horse = horses[h]!
			if (t < reaction[h]!) continue
			const x = pos[h]! / DISTANCE
			let target = horse.speed * day[h]!
			if (x > horse.stamina) target -= (x - horse.stamina) * horse.fade
			if (x > 0.72) target += horse.kick * Math.max(0, 1 - Math.max(0, x - horse.stamina) * 1.5)
			// A wandering pace: steady horses wander less.
			const sigma = 0.5 + (1 - horse.grit) * 1.6
			noise[h] = noise[h]! * 0.96 + (rand() - 0.5) * sigma * 0.7
			target += noise[h]!
			// Past the line they ease down to a canter.
			if (times[h]) target = Math.max(5, horse.speed * 0.45)
			vel[h] = vel[h]! + (target - vel[h]!) * Math.min(1, dt * (pos[h]! < 20 ? 1.6 : 2.2))
			if (!stumbled[h] && x > stumble[h]!) {
				stumbled[h] = true
				vel[h] = vel[h]! * 0.55
			}
			const before = pos[h]!
			pos[h] = before + vel[h]! * dt
			if (!times[h] && pos[h]! >= DISTANCE) {
				// Exact crossing time, between this sample and the last.
				times[h] = t + (dt * (DISTANCE - before)) / Math.max(1e-6, pos[h]! - before)
				finished.push(h)
			}
		}
		if (trace) for (let h = 0; h < n; h++) samples[h]!.push(pos[h]!)
		t += dt
		if (finished.length === n) {
			if (!trace) break
			after += dt
			if (after > 3) break
		}
		if (t > 120) break
	}
	// Ties on the line go to the earlier exact time.
	const order = [...finished].sort((a, b) => times[a]! - times[b]!).map((h) => horses[h]!.id)
	if (!trace) return order
	return { positions: samples.map((s) => Float32Array.from(s)), order, times, duration: t }
}

/** Where horse `h` is at race time `t`, between samples too. Sample i is where it stood at the end of step i. */
export const positionAt = (trace: Trace, h: number, t: number) => {
	const s = trace.positions[h]!
	const f = Math.max(0, Math.min(s.length - 1, t * RATE - 1))
	const i = Math.floor(f)
	const a = s[i]!
	return a + (s[Math.min(s.length - 1, i + 1)]! - a) * (f - i)
}

/** Rounds a payout multiplier to the steps a bookie would post. */
const tidy = (x: number) => {
	if (x < 2) return Math.max(1.1, Math.round(x * 20) / 20)
	if (x < 5) return Math.round(x * 10) / 10
	if (x < 20) return Math.round(x * 2) / 2
	return Math.min(80, Math.round(x))
}

/** Prices a field by running its race many times: fair odds, less the house's cut. */
export const price = (horses: ReadonlyArray<Horse>, seed: number): Odds[] => {
	const wins = Array(horses.length).fill(0)
	const places = Array(horses.length).fill(0)
	for (let i = 0; i < SIMS; i++) {
		const order = run(horses, (seed * 7919 + i * 104729) >>> 0)
		wins[order[0]!]++
		for (const id of order.slice(0, 3)) places[id]++
	}
	return horses.map((_, h) => {
		const pWin = (wins[h] + 0.5) / (SIMS + 1)
		const pPlace = (places[h] + 0.5) / (SIMS + 1)
		return { pWin, pPlace, win: tidy((1 / pWin) * (1 - EDGE)), place: tidy((1 / pPlace) * (1 - EDGE)) }
	})
}

/** A new race card: field, odds, and the seed that will decide it. */
export const newCard = (seed = Math.floor(Math.random() * 2 ** 31)): Card => {
	const horses = drawField(seed)
	return { seed, horses, odds: price(horses, seed) }
}

/** What a bet returns (stake included), given the finishing order. */
export const betReturn = (bet: Bet, order: ReadonlyArray<number>): number => {
	const at = order.indexOf(bet.horse)
	const pays = bet.kind === "win" ? at === 0 : at >= 0 && at < 3
	return pays ? Math.floor(bet.amount * bet.odds) : 0
}

/** Formats a multiplier the way the board shows it, e.g. 3.5×. */
export const formatOdds = (x: number) => `${Number.isInteger(x) ? x : x.toFixed(x < 2 ? 2 : 1).replace(/0$/, "")}×`

/** A horse's form as 1-5 stars per trait, read off its hidden numbers. */
export const form = (h: Horse) => {
	const stars = (v: number, lo: number, hi: number) => Math.max(1, Math.min(5, Math.round(1 + ((v - lo) / (hi - lo)) * 4)))
	return { speed: stars(h.speed, SPEED_LO, SPEED_HI), stamina: stars(h.stamina, 0.5, 0.95), finish: stars(h.kick, 0, 1.2) }
}
