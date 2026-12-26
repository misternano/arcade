/**
 * A racehorse and its jockey, modelled from tapered low-poly tubes. The gallop is worked out from the
 * hooves up: each one is planted while the horse passes over it, then swings through to the next stride,
 * and the joints bend to reach it. So hooves never skate, at any speed.
 *
 * Measured in track units (about a metre): x forward, y up, z across the track, standing on y = 0.
 */
import type * as THREE from "three"
import type { Horse } from "./race"

type Three = typeof THREE

export type Runner = {
	group: THREE.Group
	/** Where the tip of the nose is down the track: exact, so the finish looks the way it was timed. */
	x: number
	/** Units per second, smoothed. */
	speed: number
	/** Moves the nose to `x`, `dt` seconds of racing after the last call; `time` drives the idle fidgets. */
	run: (x: number, dt: number, time: number) => void
	dispose: () => void
}

type Coat = { body: number; hair: number; legs: number }
const COATS: ReadonlyArray<Coat> = [
	{ body: 0x9c5228, hair: 0x1a110d, legs: 0x20150f }, // bay
	{ body: 0xd0ccda, hair: 0x868298, legs: 0x8b879e }, // grey
	{ body: 0xc4602c, hair: 0xe39a56, legs: 0xb4562a }, // chestnut
	{ body: 0x37303a, hair: 0x141015, legs: 0x201b22 }, // black
	{ body: 0xe2b066, hair: 0xf8efda, legs: 0xd6a256 }, // palomino
	{ body: 0x68402c, hair: 0x140d0a, legs: 0x1a110d } // dark bay
]
export const COAT_COUNT = COATS.length
const WHITE = 0xf4efe1
const LEATHER = 0x231826
const MUZZLE = 0x2a1d1c
const HOOF = 0x2b2230
const SKIN = 0xd9a07a

/** A tube's cross-section: its centre, half-depth (in the plane of the horse), half-width, and colour. */
type Ring = readonly [x: number, y: number, deep: number, wide: number, color: number]
type Point = readonly [x: number, y: number, z: number]
type Flat = readonly [x: number, y: number]

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)

/** `p`, turned by `a` and carried to `to`: a point on one joint, seen from the next one in. */
const carry = (p: Flat, a: number, to: Flat = [0, 0]): Flat => [
	to[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a),
	to[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a)
]

/** A smooth curve through evenly spaced `keys`, `t` from 0 to 1. */
const curve = (keys: ReadonlyArray<number>, t: number) => {
	const at = clamp(t, 0, 1) * (keys.length - 1)
	const i = Math.min(keys.length - 2, Math.floor(at))
	const f = at - i
	const b = keys[i]!
	const c = keys[i + 1]!
	const a = keys[i - 1] ?? b
	const d = keys[i + 2] ?? c
	return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

// ---------- the frame ----------

/** The middle of the barrel, which everything pitches about. */
const MIDDLE: Flat = [0, 1.15]
const NECK: Flat = [0.5, 1.36]
/** The poll, from the neck's joint; then the bit and the nose, from the poll. */
const POLL: Flat = [0.6, 0.54]
const HEAD_SIZE = 1.12
const BIT: Flat = [0.41 * HEAD_SIZE, -0.33 * HEAD_SIZE]
const NOSE: Flat = [0.53 * HEAD_SIZE, -0.37 * HEAD_SIZE]
const SEAT: Flat = [0.15, 1.6]
const HANDS: Flat = [0.36, -0.22]

/** Bone lengths, joint to joint. The last is the pastern and hoof. */
const FORE = { upper: 0.51, lower: 0.35, foot: 0.17 }
const HIND = { thigh: 0.36, upper: 0.41, lower: 0.385, foot: 0.17 }
const SHOULDER: Flat = [0.5, 1.0]
const HIP: Flat = [-0.56, 1.19]

// ---------- the gait ----------

/** A hoof's path through the air, from lifting off behind to landing ahead (x from its joint, y up). */
const SWING = {
	fore: { x: [-0.55, -0.6, -0.16, 0.42, 0.74, 0.5], y: [0, 0.34, 0.56, 0.5, 0.24, 0] },
	hind: { x: [-0.6, -0.72, -0.26, 0.34, 0.72, 0.5], y: [0, 0.28, 0.42, 0.34, 0.14, 0] }
}
/** The foot's angle: flat and forward when it lands, tipping onto the toe to push off, folded in the air. */
const FOOT = { plant: [0.5, 0.62, 0.35, -0.35], swing: [-0.35, -1.35, -1.6, -1.05, 0.1, 0.5] }

/** When in the stride each leg lands: hind, hind, fore, fore, then all four are off the ground. */
const BEATS = [
	{ fore: false, z: 0.15, at: 0 },
	{ fore: false, z: -0.15, at: 0.11 },
	{ fore: true, z: 0.13, at: 0.37 },
	{ fore: true, z: -0.13, at: 0.52 }
]

/** Where the nose is ahead of the middle, for the angles of the neck, the head and the whole body. */
const noseAhead = (neck: number, head: number, pitch: number) => {
	const [x, y] = carry(carry(NOSE, head, POLL), neck, NECK)
	return carry([x, y - MIDDLE[1]], pitch)[0]
}

/** The first bone's angle (0 straight down, + forward) for two bones to reach `dx, dy`, bending to `side`. */
const bend = (dx: number, dy: number, l1: number, l2: number, side: number) => {
	const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999)
	return Math.atan2(dx, -dy) + side * Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
}

// ---------- modelling ----------

/** Collects tubes, bars and locks of hair into one mesh. */
class Sculpt {
	private at: number[] = []
	private tint: number[] = []
	private faces: number[] = []
	private c: THREE.Color

	constructor(private T: Three) {
		this.c = new T.Color()
	}

	private point(x: number, y: number, z: number, color: number) {
		this.at.push(x, y, z)
		this.c.setHex(color)
		this.tint.push(this.c.r, this.c.g, this.c.b)
		return this.at.length / 3 - 1
	}

	/** Joins rows of points into a closed skin. */
	private skin(rows: number[][]) {
		const n = rows[0]!.length
		for (let i = 0; i < rows.length - 1; i++)
			for (let k = 0; k < n; k++) {
				const k2 = (k + 1) % n
				const [a, b, c, d] = [rows[i]![k]!, rows[i]![k2]!, rows[i + 1]![k]!, rows[i + 1]![k2]!]
				this.faces.push(a, b, c, b, d, c)
			}
		const first = rows[0]!
		const last = rows[rows.length - 1]!
		for (let k = 1; k < n - 1; k++) this.faces.push(first[0]!, first[k + 1]!, first[k]!, last[0]!, last[k]!, last[k + 1]!)
	}

	/** A tube in the plane of the horse, each ring square to its path; `lean` narrows its upper side. */
	tube(rings: ReadonlyArray<Ring>, { sides = 10, lean = 0, stripe }: { sides?: number; lean?: number; stripe?: number } = {}) {
		this.skin(
			rings.map(([x, y, deep, wide, color], i) => {
				const a = rings[Math.max(0, i - 1)]!
				const b = rings[Math.min(rings.length - 1, i + 1)]!
				const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
				const ux = -(b[1] - a[1]) / len
				const uy = (b[0] - a[0]) / len
				return Array.from({ length: sides }, (_, k) => {
					const t = (k / sides) * Math.PI * 2
					const up = Math.cos(t)
					const ink = stripe !== undefined && k === 0 ? stripe : color
					return this.point(x + ux * up * deep, y + uy * up * deep, Math.sin(t) * wide * (1 - lean * up), ink)
				})
			})
		)
		return this
	}

	/** A round bar between two points anywhere, tapering from `ra` to `rb`. */
	bar(a: Point, b: Point, ra: number, rb: number, color: number, sides = 7) {
		const { Vector3 } = this.T
		const dir = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
		const u = new Vector3(0, 0, 1).cross(dir)
		if (u.lengthSq() < 1e-4) u.set(0, 1, 0)
		u.normalize()
		const v = new Vector3().crossVectors(dir, u)
		this.skin(
			([[a, ra * 0.55, -0.45], [a, ra, 0], [b, rb, 0], [b, rb * 0.55, 0.45]] as const).map(([p, r, out]) =>
				Array.from({ length: sides }, (_, k) => {
					const c = Math.cos((k / sides) * Math.PI * 2) * r
					const s = Math.sin((k / sides) * Math.PI * 2) * r
					const e = out * r
					return this.point(p[0] + u.x * c + v.x * s + dir.x * e, p[1] + u.y * c + v.y * s + dir.y * e, p[2] + u.z * c + v.z * s + dir.z * e, color)
				})
			)
		)
		return this
	}

	/** Locks of hair rooted along `line`, each swept to `tip` and overlapping the next. */
	locks(line: ReadonlyArray<Flat>, tip: Point, thick: number, color: number, z = 0) {
		for (let i = 0; i < line.length - 1; i++) {
			const [ax, ay] = line[Math.max(0, i - 1)]!
			const [bx, by] = line[i + 1]!
			const a = this.point(ax, ay, z, color)
			const b = this.point(bx, by, z, color)
			const [mx, my] = [(ax + bx) / 2, (ay + by) / 2]
			const l = this.point(mx, my, z + thick, color)
			const r = this.point(mx, my, z - thick, color)
			const grow = [1, 0.72, 0.9][i % 3]!
			const end = this.point(mx + tip[0] * grow, my + tip[1] * grow, z + tip[2] * grow, color)
			this.faces.push(a, end, l, l, end, b, b, end, r, r, end, a)
		}
		return this
	}

	mesh(material: THREE.Material, owned: { dispose: () => void }[]) {
		const g = new this.T.BufferGeometry()
		owned.push(g)
		g.setAttribute("position", new this.T.Float32BufferAttribute(this.at, 3))
		g.setAttribute("color", new this.T.Float32BufferAttribute(this.tint, 3))
		g.setIndex(this.faces)
		g.computeVertexNormals()
		const m = new this.T.Mesh(g, material)
		m.castShadow = true
		return m
	}
}

/** Three wide, five high. */
const DIGITS = ["010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111"]

/**
 * Builds a horse standing in the lane at `z`. `coat` picks its colour; `kick` hears about each hoof
 * pushing off.
 */
export function buildHorse(T: Three, horse: Horse, z: number, coat: number, kick?: (x: number, z: number) => void): Runner {
	const owned: { dispose: () => void }[] = []
	const own = <X extends { dispose: () => void }>(x: X) => {
		owned.push(x)
		return x
	}
	const { silk, cap } = horse
	const { body, hair, legs } = COATS[coat % COATS.length]!
	/** Decides the white markings. */
	const mark = (horse.name.length * 5 + horse.id * 3) % 8

	const hide = own(new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62 }))
	const dyed = (color: number) =>
		own(new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, emissive: color, emissiveIntensity: 0.2 }))
	const inSilk = dyed(silk)
	const inCap = dyed(cap)
	const sculpt = () => new Sculpt(T)
	const joint = (parent: THREE.Object3D, x: number, y: number, ...parts: THREE.Object3D[]) => {
		const g = new T.Group()
		g.position.set(x, y, 0)
		if (parts.length) g.add(...parts)
		parent.add(g)
		return g
	}

	const group = new T.Group()
	group.position.z = z
	const trunk = joint(group, ...MIDDLE)
	/** Inside the trunk, with heights measured from the ground again. */
	const torso = joint(trunk, 0, -MIDDLE[1])

	// ---------- the body ----------
	torso.add(
		sculpt()
			.tube(
				[
					[-0.93, 1.3, 0.05, 0.04, body],
					[-0.87, 1.27, 0.17, 0.12, body],
					[-0.73, 1.24, 0.268, 0.2, body],
					[-0.5, 1.235, 0.315, 0.245, body],
					[-0.25, 1.225, 0.3, 0.225, body],
					[-0.02, 1.185, 0.33, 0.245, body],
					[0.2, 1.18, 0.35, 0.255, body],
					[0.42, 1.19, 0.36, 0.245, body],
					[0.6, 1.175, 0.33, 0.23, body],
					[0.75, 1.145, 0.265, 0.2, body],
					[0.86, 1.115, 0.18, 0.145, body],
					[0.925, 1.095, 0.07, 0.06, body]
				],
				{ sides: 12, lean: 0.2 }
			)
			// The saddle and its girth.
			.tube([[0.0, 1.53, 0.025, 0.1, LEATHER], [0.05, 1.525, 0.05, 0.16, LEATHER], [0.2, 1.53, 0.05, 0.16, LEATHER], [0.27, 1.55, 0.03, 0.1, LEATHER]], { sides: 8 })
			.tube([[0.13, 1.18, 0.352, 0.26, LEATHER], [0.19, 1.18, 0.358, 0.263, LEATHER]], { sides: 12, lean: 0.2 })
			.mesh(hide, owned)
	)

	const neck = joint(torso, ...NECK)
	const crest: Flat[] = [
		[0.36, 1.565],
		[0.47, 1.62],
		[0.58, 1.68],
		[0.68, 1.74],
		[0.77, 1.8],
		[0.86, 1.86],
		[0.95, 1.925],
		[1.04, 1.975],
		[1.12, 1.995]
	]
	const neckMesh = sculpt()
		.tube(
			[
				[0.42, 1.24, 0.35, 0.185, body],
				[0.64, 1.41, 0.275, 0.145, body],
				[0.83, 1.58, 0.205, 0.112, body],
				[0.98, 1.73, 0.16, 0.092, body],
				[1.09, 1.85, 0.13, 0.082, body],
				[1.15, 1.92, 0.07, 0.055, body]
			],
			{ lean: 0.3 }
		)
		.tube(crest.map(([x, y], i) => [x, y, i ? 0.045 : 0.02, 0.034, hair] as const), { sides: 6 })
		.locks(crest, [-0.26, -0.03, 0], 0.03, hair)
		.locks(crest, [-0.2, -0.15, 0.05], 0.03, hair, 0.035)
		.locks(crest, [-0.2, -0.15, -0.05], 0.03, hair, -0.035)
		.mesh(hide, owned)
	neckMesh.position.set(-NECK[0], -NECK[1], 0)
	neck.add(neckMesh)

	const muzzle = coat % COATS.length === 1 ? 0x5d596e : mark % 3 ? MUZZLE : body
	const face = sculpt()
		.tube(
			[
				[-0.04, 0.035, 0.08, 0.065, body],
				[0.035, -0.01, 0.135, 0.092, body],
				[0.14, -0.09, 0.138, 0.094, body],
				[0.26, -0.185, 0.102, 0.074, body],
				[0.38, -0.28, 0.08, 0.06, muzzle],
				[0.46, -0.345, 0.08, 0.064, MUZZLE],
				[0.505, -0.38, 0.05, 0.045, MUZZLE]
			],
			{ lean: 0.12, stripe: mark % 2 ? WHITE : undefined }
		)
		// The bridle: noseband, then browband.
		.tube([[0.285, -0.205, 0.106, 0.08, LEATHER], [0.325, -0.237, 0.1, 0.077, LEATHER]], { lean: 0.12 })
		.bar([0.12, 0.0, 0.1], [0.12, 0.0, -0.1], 0.014, 0.014, LEATHER, 5)
		.locks([[-0.02, 0.1], [0.05, 0.115], [0.1, 0.1]], [0.12, -0.05, 0], 0.03, hair)
	for (const side of [1, -1])
		face.bar([0.14, -0.035, side * 0.074], [0.165, -0.05, side * 0.104], 0.032, 0.026, 0x0b0916, 6).bar([0.15, -0.028, side * 0.1], [0.155, -0.03, side * 0.112], 0.008, 0.008, WHITE, 4)
	const head = joint(neck, ...POLL, face.mesh(hide, owned))
	head.scale.setScalar(HEAD_SIZE)
	const ears = sculpt()
	for (const side of [1, -1]) ears.bar([0, 0, side * 0.045], [0, 0.14, side * 0.06], 0.036, 0.006, body, 5)
	const ear = joint(head, 0.02, 0.09, ears.mesh(hide, owned))

	// The tail is a chain, so it can stream and swish.
	const tail: THREE.Group[] = []
	const wisp = (a: Point, b: Point, ra: number, rb: number) => sculpt().bar(a, b, ra, rb, hair, 5)
	for (const [x, y, strands] of [
		[-0.88, 1.42, wisp([0.02, 0, 0], [-0.2, 0, 0], 0.045, 0.062)],
		[-0.18, 0, wisp([0.02, 0, 0], [-0.24, 0.01, 0.01], 0.06, 0.07).bar([0, -0.02, 0], [-0.36, -0.09, 0.02], 0.045, 0.004, hair, 5)],
		[-0.22, 0, wisp([0.02, 0, 0], [-0.24, 0, 0], 0.07, 0.045).bar([0, 0.02, 0.01], [-0.4, 0.07, 0.03], 0.04, 0.004, hair, 5)],
		[-0.22, 0, wisp([0.02, 0, 0], [-0.32, 0.01, 0], 0.045, 0.004).bar([0.05, -0.01, 0], [-0.22, -0.07, -0.03], 0.04, 0.004, hair, 5)]
	] as const)
		tail.push(joint(tail[tail.length - 1] ?? torso, x, y, strands.mesh(hide, owned)))

	// ---------- the legs ----------
	const part = (rings: ReadonlyArray<Ring>, sides = 8) => {
		const m = sculpt().tube(rings, { sides }).mesh(hide, owned)
		group.add(m)
		return m
	}
	const limbs = BEATS.map((beat, i) => {
		const low = (mark + i * 3) % 4 === 0 ? WHITE : legs
		const foot = part(
			[
				[0, 0.02, 0.042, 0.037, low],
				[0, -0.07, 0.038, 0.034, low],
				[0, -0.09, 0.054, 0.047, HOOF],
				[0, -0.17, 0.072, 0.06, HOOF]
			],
			7
		)
		if (beat.fore)
			return {
				...beat,
				up: true,
				foot,
				thigh: null,
				upper: part([
					[-0.03, 0.2, 0.12, 0.07, body],
					[0, 0.04, 0.165, 0.1, body],
					[0, -0.14, 0.12, 0.08, body],
					[0, -0.31, 0.072, 0.054, body],
					[0, -0.45, 0.056, 0.048, legs],
					[0, -0.52, 0.056, 0.048, legs]
				]),
				lower: part([
					[0, 0.03, 0.054, 0.047, legs],
					[-0.004, -0.06, 0.046, 0.038, legs],
					[-0.004, -0.18, 0.038, 0.032, low],
					[-0.004, -0.29, 0.042, 0.036, low],
					[-0.006, -0.355, 0.05, 0.042, low]
				])
			}
		return {
			...beat,
			up: true,
			foot,
			thigh: part(
				[
					[-0.04, 0.2, 0.14, 0.07, body],
					[-0.05, 0.06, 0.25, 0.12, body],
					[-0.02, -0.1, 0.235, 0.125, body],
					[0, -0.25, 0.17, 0.1, body],
					[0, -0.37, 0.105, 0.072, body]
				],
				9
			),
			upper: part([
				[0, 0.06, 0.1, 0.07, body],
				[-0.005, -0.05, 0.12, 0.078, body],
				[-0.005, -0.2, 0.09, 0.058, body],
				[-0.005, -0.33, 0.06, 0.042, legs],
				[-0.016, -0.41, 0.062, 0.044, legs]
			]),
			lower: part([
				[-0.012, 0.035, 0.06, 0.044, legs],
				[0, -0.06, 0.05, 0.039, legs],
				[0, -0.2, 0.04, 0.033, low],
				[0, -0.33, 0.043, 0.036, low],
				[0, -0.39, 0.05, 0.042, low]
			])
		}
	})

	// ---------- the jockey, up out of the saddle ----------
	const breeches = sculpt().tube(
		[
			[-0.21, 0.165, 0.08, 0.09, WHITE],
			[-0.13, 0.195, 0.135, 0.14, WHITE],
			[-0.03, 0.245, 0.13, 0.135, WHITE]
		],
		{ sides: 9 }
	)
	for (const side of [1, -1])
		breeches
			.bar([-0.1, 0.17, side * 0.08], [0.2, -0.08, side * 0.235], 0.095, 0.07, WHITE)
			.bar([0.2, -0.09, side * 0.24], [0.0, -0.36, side * 0.275], 0.062, 0.044, LEATHER)
			.bar([-0.03, -0.375, side * 0.275], [0.1, -0.385, side * 0.275], 0.038, 0.03, LEATHER, 6)
	const jacket = sculpt().tube(
		[
			[-0.07, 0.222, 0.138, 0.142, silk],
			[0.08, 0.32, 0.135, 0.152, silk],
			[0.24, 0.405, 0.128, 0.168, silk],
			[0.32, 0.45, 0.075, 0.1, silk]
		],
		{ sides: 9 }
	)
	const rider = joint(torso, ...SEAT, breeches.mesh(hide, owned), jacket.mesh(inSilk, owned))
	const sleeves = sculpt()
	for (const side of [1, -1])
		sleeves
			.bar([0, 0, side * 0.15], [0.06, -0.24, side * 0.19], 0.064, 0.052, cap)
			.bar([0.06, -0.25, side * 0.19], [0.32, -0.22, side * 0.07], 0.052, 0.036, cap)
			.bar([0.32, -0.22, side * 0.07], [0.37, -0.22, side * 0.06], 0.036, 0.032, SKIN, 6)
	const arms = joint(rider, 0.25, 0.4, sleeves.mesh(inCap, owned))
	const crown = joint(
		rider,
		0.38,
		0.52,
		sculpt()
			.bar([-0.05, -0.08, 0], [0.01, 0.0, 0], 0.05, 0.055, SKIN)
			.tube([[0.055, -0.075, 0.035, 0.045, SKIN], [0.05, 0.03, 0.075, 0.078, SKIN]], { sides: 8 })
			.tube(
				[
					[-0.13, 0.045, 0.045, 0.05, cap],
					[-0.1, 0.055, 0.095, 0.095, cap],
					[-0.01, 0.075, 0.118, 0.112, cap],
					[0.07, 0.075, 0.09, 0.094, cap],
					[0.1, 0.07, 0.04, 0.055, cap]
				],
				{ sides: 9 }
			)
			.bar([0.08, 0.03, 0], [0.17, 0.02, 0], 0.048, 0.032, cap, 6)
			.mesh(inCap, owned)
	)
	/** One unit long, stretched between the hands and the bit. */
	const reins = sculpt().bar([0, 0, 0.06], [1, 0, 0.075], 0.011, 0.011, LEATHER, 4).bar([0, 0, -0.06], [1, 0, -0.075], 0.011, 0.011, LEATHER, 4).mesh(hide, owned)
	torso.add(reins)

	// The number cloth: the horse's number on its own silks, over both flanks.
	const art = document.createElement("canvas")
	art.width = art.height = 7
	const ink = art.getContext("2d")!
	ink.fillStyle = `#${silk.toString(16).padStart(6, "0")}`
	ink.fillRect(0, 0, 7, 7)
	ink.fillStyle = "#0b0916"
	;[...DIGITS[horse.id % DIGITS.length]!].forEach((on, i) => on === "1" && ink.fillRect(2 + (i % 3), 1 + Math.floor(i / 3), 1, 1))
	const number = own(new T.CanvasTexture(art))
	number.magFilter = T.NearestFilter
	number.colorSpace = T.SRGBColorSpace
	const cloth = own(new T.BufferGeometry())
	{
		// Down each flank from the spine: height, distance out, and how far down the picture.
		const drape = [[1.56, 0, 1], [1.525, 0.12, 0.95], [1.42, 0.215, 0.74], [1.28, 0.275, 0.38], [1.13, 0.3, 0]] as const
		const at: number[] = []
		const uv: number[] = []
		const faces: number[] = []
		for (const side of [1, -1])
			for (const [i, [y, out, v]] of drape.entries()) {
				const row = at.length / 3
				at.push(-0.4, y, out * side, 0.05, y - 0.01, out * side)
				uv.push(side > 0 ? 0 : 1, v, side > 0 ? 1 : 0, v)
				if (i) faces.push(row - 2, row, row + 1, row - 2, row + 1, row - 1)
			}
		cloth.setAttribute("position", new T.Float32BufferAttribute(at, 3))
		cloth.setAttribute("uv", new T.Float32BufferAttribute(uv, 2))
		cloth.setIndex(faces)
		cloth.computeVertexNormals()
	}
	torso.add(
		new T.Mesh(
			cloth,
			own(new T.MeshStandardMaterial({ map: number, side: T.DoubleSide, roughness: 0.9, emissive: 0xffffff, emissiveMap: number, emissiveIntensity: 0.25 }))
		)
	)

	// ---------- movement ----------
	let stride = (z * 0.37) % 1
	const place = (m: THREE.Mesh, x: number, y: number, side: number, angle: number) => {
		m.position.set(x, y, side)
		m.rotation.z = angle
	}

	const runner: Runner = {
		group,
		x: 0,
		speed: 0,
		run(x, dt, time) {
			const moved = Math.max(0, x - runner.x)
			runner.x = x
			if (dt > 0) runner.speed += (Math.min(20, moved / dt) - runner.speed) * Math.min(1, dt * 7)
			const pace = clamp(runner.speed / 15, 0, 1)
			/** 0 standing, 1 galloping. */
			const going = smooth(clamp(runner.speed / 4, 0, 1))
			// Longer strides, and less of each spent on the ground, the faster it goes.
			const length = mix(2.4, 5, pace)
			const scope = mix(0.6, 1, pace)
			const planted = clamp((1.07 * scope) / length, 0.2, 0.6)
			stride = (stride + moved / length) % 1

			const wave = (at: number) => Math.cos((stride - at) * Math.PI * 2)
			const breath = Math.sin(time * 1.9 + z)
			const lift = wave(0.86) * 0.045 * going + breath * 0.004
			const pitch = wave(0.05) * 0.06 * going * scope
			trunk.position.y = MIDDLE[1] + lift - 0.015 * going
			trunk.rotation.z = pitch

			// Racing, the neck stretches out low; in the gate it is held up, and tosses now and then.
			const toss = Math.max(0, Math.sin(time * 0.7 + z * 2.3) - 0.86) * 2.2 * (1 - going)
			const carried = { neck: mix(0.3, -0.1, going), head: mix(-0.42, 0.2, going) }
			neck.rotation.z = carried.neck + toss * Math.sin(time * 9) * 0.25 + breath * 0.012 * (1 - going) + wave(0.1) * 0.1 * going
			head.rotation.z = carried.head - toss * 0.3 - wave(0.16) * 0.08 * going
			ear.rotation.z = mix(-0.15 + Math.max(0, Math.sin(time * 1.3 + z * 5) - 0.9) * 4, 1.0, going)
			// Tail streaming behind at speed, hanging and swishing at rest.
			tail.forEach((link, i) => {
				const swish = Math.sin(time * 1.6 + z - i * 0.5) * 0.06
				const stream = Math.sin(stride * Math.PI * 2 - i * 0.9) * 0.15
				link.rotation.z = mix(i ? 0.12 : 1.2, i ? -0.04 + stream : 0.2 + stream * 0.6, going)
				link.rotation.y = swish * mix(1.6, 0.5, going)
			})

			// The jockey soaks up the bounce, and rows with the horse's neck.
			rider.position.y = SEAT[1] - lift * 0.55
			rider.rotation.z = -pitch * 0.8 + mix(0.16, 0, going)
			arms.rotation.z = wave(0.1) * 0.12 * going
			crown.rotation.z = -rider.rotation.z * 0.5
			const hand = carry(carry(HANDS, arms.rotation.z, [0.25, 0.4]), rider.rotation.z, [SEAT[0], rider.position.y])
			const bit = carry(carry(BIT, head.rotation.z, POLL), neck.rotation.z, NECK)
			reins.position.set(hand[0], hand[1], 0)
			reins.rotation.z = Math.atan2(bit[1] - hand[1], bit[0] - hand[0])
			reins.scale.x = Math.hypot(bit[1] - hand[1], bit[0] - hand[0])

			// Hang the horse from its nose. The nod would drag planted hooves along, so they allow for it.
			const usual = noseAhead(carried.neck, carried.head, 0)
			const nod = (noseAhead(neck.rotation.z, head.rotation.z, pitch) - usual) * going
			group.position.x = x - usual - nod

			for (const leg of limbs) {
				const path = leg.fore ? SWING.fore : SWING.hind
				const bones = leg.fore ? FORE : HIND
				const socket = leg.fore ? SHOULDER : HIP
				const p = (stride - leg.at + 1) % 1
				const down = p < planted
				const t = down ? p / planted : (p - planted) / (1 - planted)
				const hx = mix(leg.fore ? 0.02 : -0.12, (down ? mix(path.x[path.x.length - 1]!, path.x[0]!, t) : curve(path.x, t)) * scope, going) + nod
				const hy = (down ? 0 : curve(path.y, t)) * mix(0.45, 1, pace) * going
				const tip = mix(0.42, curve(down ? FOOT.plant : FOOT.swing, t), going)
				if (!down && !leg.up && going > 0.5) kick?.(group.position.x + socket[0] + hx, z + leg.z)
				leg.up = !down

				// Where the fetlock has to be, then the joints above it to get it there.
				const fx = socket[0] + hx - Math.sin(tip) * bones.foot
				const fy = hy + Math.cos(tip) * bones.foot
				let [x0, y0] = carry([socket[0], socket[1] - MIDDLE[1]], pitch, [0, trunk.position.y])
				if (leg.thigh) {
					const a = 0.4 + Math.atan2(fx - x0, y0 - fy) * 0.85 + hy * 0.75
					place(leg.thigh, x0, y0, leg.z, a)
					x0 += Math.sin(a) * HIND.thigh
					y0 -= Math.cos(a) * HIND.thigh
				} else {
					// The shoulder blade slides: along with the hoof, and up to let a leg bearing weight lock straight.
					x0 += hx * 0.22
					const weight = down ? 1 : mix(1, Math.max(0, 1 - Math.min(t, 1 - t) * 8), going)
					const tall = fy + Math.sqrt(Math.max(0, ((FORE.upper + FORE.lower) * 0.996) ** 2 - (fx - x0) ** 2))
					y0 += clamp(tall - y0, -0.1, 0.12) * weight
				}
				const a1 = bend(fx - x0, fy - y0, bones.upper, bones.lower, leg.fore ? 1 : -1)
				const x1 = x0 + Math.sin(a1) * bones.upper
				const y1 = y0 - Math.cos(a1) * bones.upper
				const a2 = Math.atan2(fx - x1, y1 - fy)
				place(leg.upper, x0, y0, leg.z, a1)
				place(leg.lower, x1, y1, leg.z, a2)
				place(leg.foot, x1 + Math.sin(a2) * bones.lower, y1 - Math.cos(a2) * bones.lower, leg.z, tip)
			}
		},
		dispose: () => {
			for (const o of owned) o.dispose()
		}
	}
	runner.run(0, 0, 0)
	return runner
}
