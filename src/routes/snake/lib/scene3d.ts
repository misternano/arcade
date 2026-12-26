/**
 * Snake in 3D, seen square-on from the front of the board: a blocky snake that flows along its path without
 * stopping, bending round the corners behind a head that leans into each turn, a spinning, bobbing apple, a
 * bulge that travels down the body after each meal, and a crash that throws the segments across the board.
 * Drawn in the board's place by the shared overlay, through a camera of its own.
 */
import type * as THREE from "three"
import { NEON, disposeTree, easeOutBack, type SceneFactory } from "#lib/three/overlay.ts"

/** A square as it lies on screen: columns run right, rows run towards the player. */
export type Square = readonly [col: number, row: number]
/** How far the snake has got, kept by the game's own loop so the two can never drift apart. */
export type Motion = {
	/** Steps taken so far. */
	steps: number
	/** The way from the last square to this one, 0 to 1. */
	progress: number
}
export type SnakeData = Readonly<{
	/** Head first. */
	body: ReadonlyArray<Square>
	apple: Square | null
	crashed: boolean
	size: number
	motion: Readonly<Motion>
}>

/** A point on the board and the way something there is facing, as a turn about the vertical. */
type Spot = { x: number; z: number; turn: number }
type Shard = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: THREE.Vector3; rot: THREE.Euler }

/** How far the camera leans back from straight above, and how far away it stands (in board widths). */
const TILT = (32 * Math.PI) / 180
const AWAY = 3
/** In squares: the board's thickness, then a segment's height, width and length. A slimmer joint fills the gap. */
const SLAB = 0.7
const TALL = 0.62
const WIDE = 0.84
const LONG = 0.84
const MOST_SEGMENTS = 400
/** A segment and a joint each, and a few more for what is crossing an edge. */
const MOST_PIECES = MOST_SEGMENTS * 2 + 16
/** Cross-sections along each piece: enough for it to bend smoothly. */
const CUTS = 7

export const createSnakeScene: SceneFactory<SnakeData> = (o) => {
	const { T, scene } = o

	// ---------- the board ----------
	const tiles = (() => {
		const c = document.createElement("canvas")
		c.width = c.height = 2
		const ctx = c.getContext("2d")
		if (ctx) {
			ctx.fillStyle = "#130f2a"
			ctx.fillRect(0, 0, 2, 2)
			ctx.fillStyle = "#1f1943"
			ctx.fillRect(0, 0, 1, 1)
			ctx.fillRect(1, 1, 1, 1)
		}
		const texture = new T.CanvasTexture(c)
		texture.colorSpace = T.SRGBColorSpace
		texture.magFilter = T.NearestFilter
		texture.wrapS = texture.wrapT = T.RepeatWrapping
		return texture
	})()
	const floor = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ map: tiles }))
	floor.receiveShadow = true
	const slab = new T.Mesh(new T.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), new T.MeshLambertMaterial({ color: NEON.line }))
	const edgeMaterial = new T.MeshLambertMaterial({ color: NEON.lime, emissive: NEON.lime, emissiveIntensity: 0.25 })
	const edgeGeometry = new T.BoxGeometry(1, 1, 1)
	const edges = [0, 1, 2, 3].map(() => new T.Mesh(edgeGeometry, edgeMaterial))
	scene.add(floor, slab, ...edges)

	// ---------- the snake ----------
	// Whatever slides over an edge is cut off there, and comes in at the opposite one.
	const inside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => new T.Plane(new T.Vector3(x, 0, z)))
	const cut = { clippingPlanes: inside, clipShadows: true, side: T.DoubleSide, flatShading: true }

	// The body is one shape, laid out afresh for every frame: each piece a run of cross-sections, four corners each.
	const corners = new T.BufferAttribute(new Float32Array(MOST_PIECES * CUTS * 4 * 3), 3).setUsage(T.DynamicDrawUsage)
	const colours = new T.BufferAttribute(new Float32Array(MOST_PIECES * CUTS * 4 * 3), 3).setUsage(T.DynamicDrawUsage)
	const faces: number[] = []
	const quad = (a: number, b: number, c: number, d: number) => faces.push(a, b, c, a, c, d)
	for (let piece = 0; piece < MOST_PIECES; piece++) {
		const first = piece * CUTS * 4
		const last = first + (CUTS - 1) * 4
		quad(first, first + 1, first + 2, first + 3)
		quad(last + 3, last + 2, last + 1, last)
		for (let at = first; at < last; at += 4) for (let side = 0; side < 4; side++) quad(at + side, at + 4 + side, at + 4 + ((side + 1) % 4), at + ((side + 1) % 4))
	}
	const FACES_EACH = faces.length / MOST_PIECES
	const bodyGeometry = new T.BufferGeometry()
	bodyGeometry.setAttribute("position", corners)
	bodyGeometry.setAttribute("color", colours)
	bodyGeometry.setIndex(faces)
	const body = new T.Mesh(bodyGeometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, ...cut }))
	body.castShadow = true
	// It is laid out all over the board, so skip culling by its (stale) bounds.
	body.frustumCulled = false
	scene.add(body)

	const cube = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const headMaterial = new T.MeshStandardMaterial({ color: 0xd6ffbf, emissive: 0x2a5a10, roughness: 0.4, ...cut })
	const eyeMaterial = new T.MeshStandardMaterial({ color: NEON.ink, roughness: 0.3, ...cut })
	/** Two of them: while the snake crosses an edge its head is at both. */
	const heads = [0, 1].map(() => {
		const head = new T.Group()
		const skull = new T.Mesh(cube, headMaterial)
		skull.castShadow = true
		skull.scale.set(0.94, 0.72, 0.94)
		head.add(skull)
		for (const side of [-1, 1]) {
			const eye = new T.Mesh(cube, eyeMaterial)
			eye.scale.set(0.2, 0.14, 0.2)
			eye.position.set(0.2, 0.7, side * 0.23)
			head.add(eye)
		}
		scene.add(head)
		return head
	})

	// ---------- the apple ----------
	const apple = new T.Group()
	const fruit = new T.Mesh(new T.IcosahedronGeometry(1, 1), new T.MeshStandardMaterial({ color: NEON.red, emissive: 0x5a0a14, roughness: 0.35, flatShading: true }))
	const leaf = new T.Mesh(new T.ConeGeometry(0.35, 0.8, 4).rotateZ(-0.6).translate(0.25, 1.15, 0), new T.MeshStandardMaterial({ color: NEON.lime, roughness: 0.5, flatShading: true }))
	fruit.castShadow = leaf.castShadow = true
	apple.add(fruit, leaf)
	scene.add(apple)

	let size = 20
	let motion: Readonly<Motion> = { steps: 0, progress: 1 }
	/** The squares the head has been on, newest first: the snake lies along it, and a little is kept past the tail. */
	let path: Square[] = []
	let length = 0
	/** When (in steps) each meal went down. */
	let bulges: number[] = []
	/** The step at which it last grew: its new tail end waits there for the rest to move on. */
	let grewAt = -1
	/** The way the head is going, and the way it has turned to face so far. */
	let going = 0
	let facing = 0
	let appleAt: Square | null = null
	let appleBorn = 0
	/** The next apple, until the head has reached the one it is about to eat. */
	let nextApple: Square | null = null
	let crashed = false
	let shards: Shard[] = []

	// ---------- the view ----------
	const camera = new T.PerspectiveCamera(50, 1, 1, 10)
	/** One square's side, the middle of the first square, and where the board ends (for the clipping planes). */
	let pitch = 20
	let x0 = 0
	let z0 = 0
	let limits = [0, 0, 0, 0]

	const measure = () => {
		if (!o.anchor) return
		const { x: left, z: top, w: side, d: deep, cx, cz: middle } = o.rectOf(o.anchor)
		const cz = top + side / 2
		pitch = side / size
		x0 = left + pitch / 2
		z0 = top + pitch / 2
		limits = [-left, left + side, -top, top + side]

		tiles.repeat.set(size / 2, size / 2)
		floor.position.set(cx, 0, cz)
		floor.scale.set(side, 1, side)
		const rim = pitch * 0.2
		slab.position.set(cx, -0.5, cz)
		slab.scale.set(side + rim * 2, pitch * SLAB, side + rim * 2)
		edges.forEach((edge, i) => {
			const across = i < 2
			const out = ((i % 2 ? 1 : -1) * (side + rim)) / 2
			edge.scale.set(across ? side + rim * 2 : rim, rim, across ? rim : side)
			edge.position.set(cx + (across ? 0 : out), 0, cz + (across ? out : 0))
		})

		// Stand in front of the board, looking down at its middle...
		camera.position.set(cx, Math.cos(TILT) * AWAY * side, cz + Math.sin(TILT) * AWAY * side)
		camera.lookAt(cx, 0, cz)
		camera.aspect = o.width / o.height
		camera.near = side
		camera.far = side * (AWAY + 3)
		camera.updateProjectionMatrix()
		camera.updateMatrixWorld()
		// ...then shift and zoom the picture so the board exactly fills its place on the page.
		const half = side / 2 + rim
		const seen = new T.Box2()
		const point = new T.Vector3()
		for (const x of [-half, half]) {
			for (const [y, z] of [[-pitch * SLAB, half], [rim, half], [pitch * TALL, -half]] as const) {
				point.set(cx + x, y, cz + z).project(camera)
				seen.expandByPoint(new T.Vector2((point.x * o.width) / 2, (-point.y * o.height) / 2))
			}
		}
		const pad = Math.max(4, side * 0.015) * 2
		const zoom = Math.min((side - pad) / (seen.max.x - seen.min.x), (deep - pad) / (seen.max.y - seen.min.y))
		const shiftX = cx - o.width / 2 - ((seen.min.x + seen.max.x) / 2) * zoom
		const shiftY = middle - o.height / 2 - ((seen.min.y + seen.max.y) / 2) * zoom
		const lens = new T.Matrix4().makeScale(zoom, zoom, 1).setPosition((shiftX * 2) / o.width, (-shiftY * 2) / o.height, 0)
		camera.projectionMatrix.premultiply(lens)
		camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
	}

	// ---------- along the path ----------
	/** One step from `a` to its neighbour `b`, which may be over the edge of the board (then the other way). */
	const step = (a: number, b: number) => (Math.abs(b - a) === size - 1 ? Math.sign(a - b) : b - a)

	/** The spot `s` squares back along the path, its corners rounded off. */
	const along = (s: number): Spot => {
		const i = Math.min(path.length - 1, Math.max(0, Math.round(s)))
		const [col, row] = path[i]!
		const older = path[i + 1]
		const newer = path[i - 1]
		if (!older && !newer) return { x: x0 + col * pitch, z: z0 + row * pitch, turn: going }
		// Across this square, from the side it came in by (u = 0) to the one it leaves by (u = 1).
		const u = i + 0.5 - s
		const outX = newer ? step(col, newer[0]) : 0
		const outZ = newer ? step(row, newer[1]) : 0
		const inX = older ? step(older[0], col) : outX
		const inZ = older ? step(older[1], row) : outZ
		const [toX, toZ] = newer ? [outX, outZ] : [inX, inZ]
		const from = (1 - u) ** 2 / 2
		const to = u ** 2 / 2
		return {
			x: x0 + (col - inX * from + toX * to) * pitch,
			z: z0 + (row - inZ * from + toZ * to) * pitch,
			turn: Math.atan2(-(inZ * (1 - u) + toZ * u), inX * (1 - u) + toX * u)
		}
	}

	/** The head goes straight from square to square: its next turn is not known until it gets there. */
	const headSpot = (k: number): Spot => {
		const [col, row] = path[0]!
		const from = path[1]
		const dx = from ? step(from[0], col) : 0
		const dz = from ? step(from[1], row) : 0
		return { x: x0 + (col - dx * (1 - k)) * pitch, z: z0 + (row - dz * (1 - k)) * pitch, turn: facing }
	}

	/** How far to move a spot over the edge for its other half, coming in at the opposite one. Zeros elsewhere. */
	const wrap = ({ x, z }: Spot): [dx: number, dz: number] => {
		const side = pitch * size
		const over = (v: number, first: number) => (v < first - pitch * 0.01 ? side : v > first + side - pitch * 0.99 ? -side : 0)
		return [over(x, x0), over(z, z0)]
	}

	// ---------- laying out the body ----------
	const colour = new T.Color()
	const bright = new T.Color(NEON.lime)
	const dark = new T.Color(0x2f7a1e)
	const point = new T.Vector3()
	let pieces = 0
	type Cut = Spot & { half: number; tall: number }
	const cuts: Cut[] = Array.from({ length: CUTS }, () => ({ x: 0, z: 0, turn: 0, half: 0, tall: 0 }))

	/** Adds the piece laid out in `cuts`, moved by `dx`, `dz` or put wherever `matrix` says. */
	const addPiece = (shade: number, dx = 0, dz = 0, matrix?: THREE.Matrix4) => {
		if (pieces === MOST_PIECES) return
		let v = pieces++ * CUTS * 4
		colour.copy(bright).lerp(dark, Math.min(1, shade))
		for (const c of cuts) {
			const sideX = Math.sin(c.turn) * c.half
			const sideZ = Math.cos(c.turn) * c.half
			for (const [way, y] of [[-1, 0], [-1, c.tall], [1, c.tall], [1, 0]] as const) {
				point.set(c.x + sideX * way + dx, y, c.z + sideZ * way + dz)
				if (matrix) point.applyMatrix4(matrix)
				corners.setXYZ(v, point.x, point.y, point.z)
				colours.setXYZ(v++, colour.r, colour.g, colour.b)
			}
		}
	}

	/** Lays a piece along the path from `front` to `back` (squares back from the newest); `shape` gives its girth. */
	const layPiece = (front: number, back: number, shade: number, shape: (t: number) => readonly [half: number, tall: number]) => {
		cuts.forEach((c, j) => {
			const t = j / (CUTS - 1)
			const [half, tall] = shape(t)
			Object.assign(c, along(front + (back - front) * t), { half: half * pitch, tall: tall * pitch })
		})
		// The rounding measures each cut from the nearest square, which may be on the far side of an edge.
		const side = pitch * size
		const near = (v: number, to: number) => (v - to > side / 2 ? v - side : to - v > side / 2 ? v + side : v)
		const middle = cuts[(CUTS - 1) / 2]!
		for (const c of cuts) {
			c.x = near(c.x, middle.x)
			c.z = near(c.z, middle.z)
		}
		addPiece(shade)
		const [dx, dz] = wrap(cuts[0]!)
		const [bx, bz] = wrap(cuts[CUTS - 1]!)
		if (dx || dz || bx || bz) addPiece(shade, dx || bx, dz || bz)
	}

	const layBody = (k: number) => {
		const travelled = motion.steps + k
		/** How far back along the path the middle of each segment is. */
		const back = (i: number) => (i === length - 1 && grewAt === motion.steps ? i : i + 1 - k)
		const girth = (i: number) => {
			// Bulges sit at the part of it that has moved past them since the meal.
			const swell = bulges.reduce((sum, born) => sum + Math.max(0, 1 - Math.abs(travelled - born - i)) * 0.45, 0)
			// Slimmer towards the tail, which comes almost to a point.
			const tip = Math.min(1, 0.5 + (length - 0.5 - i) * 0.32)
			return { swell, slim: (1 - (i / Math.max(length, 8)) * 0.18) * tip }
		}
		for (let i = 1; i < Math.min(length, MOST_SEGMENTS); i++) {
			const at = back(i)
			layPiece(at - LONG / 2, at + LONG / 2, i / 14, (t) => {
				const { swell, slim } = girth(i + (t - 0.5) * LONG)
				return [(WIDE / 2) * slim * (1 + swell), TALL * (0.4 + slim * 0.6) * (1 + swell * 0.6)]
			})
			// What joins it to the one in front.
			const gap = back(i - 1) + LONG / 2
			const { slim } = girth(i - 0.5)
			if (at - LONG / 2 > gap) layPiece(gap, at - LONG / 2, i / 14 + 0.4, () => [(WIDE / 2) * 0.72 * slim, TALL * 0.75 * (0.4 + slim * 0.6)])
		}
	}

	const spun = new T.Quaternion()
	const wreckAt = new T.Matrix4()
	const one = new T.Vector3(1, 1, 1)
	const layWreck = (dt: number) => {
		for (const [i, s] of shards.entries()) {
			s.vy -= pitch * 40 * dt
			s.x += s.vx * dt
			s.y += s.vy * dt
			s.z += s.vz * dt
			const overBoard = s.x > -limits[0]! && s.x < limits[1]! && s.z > -limits[2]! && s.z < limits[3]!
			if (s.y < 0 && overBoard) {
				// Land and skid to a stop. Whatever went over the edge just falls.
				s.y = 0
				s.vy = Math.abs(s.vy) > pitch * 4 ? -s.vy * 0.35 : 0
				s.vx *= 0.6
				s.vz *= 0.6
				s.spin.multiplyScalar(0.5)
			}
			s.rot.x += s.spin.x * dt
			s.rot.y += s.spin.y * dt
			s.rot.z += s.spin.z * dt
			// The first is the head, which is a thing of its own.
			if (!i) continue
			cuts.forEach((c, j) => Object.assign(c, { x: (0.5 - j / (CUTS - 1)) * LONG * pitch, z: 0, turn: 0, half: (WIDE / 2) * pitch, tall: TALL * pitch }))
			addPiece(i / 14, 0, 0, wreckAt.compose(point.set(s.x, s.y, s.z).clone(), spun.setFromEuler(s.rot), one))
		}
	}

	return {
		camera,

		update: (data) => {
			motion = data.motion
			if (data.size !== size) {
				size = data.size
				measure()
			}
			const [head] = data.body
			const was = path[0]
			if (head && (!was || head[0] !== was[0] || head[1] !== was[1])) {
				const dx = was ? step(was[0], head[0]) : 0
				const dz = was ? step(was[1], head[1]) : 0
				if (Math.abs(dx) + Math.abs(dz) === 1) {
					path = [head, ...path].slice(0, data.body.length + 2)
					going = Math.atan2(-dz, dx)
				} else {
					// A new snake, somewhere else.
					path = data.body.map(([c, r]) => [c, r] as const)
					going = facing = 0
				}
				// One longer means a meal: send a bulge down the body.
				if (data.body.length === length + 1 && length) {
					grewAt = motion.steps
					if (!o.still) bulges.push(motion.steps + 0.5)
				}
				if (data.body.length < length) bulges = []
				length = data.body.length
			}
			if (crashed && !data.crashed) shards = []
			if (data.crashed && !crashed) {
				// Throw every segment (and the head) outward from the crash, spinning.
				const hit = headSpot(1)
				shards = Array.from({ length }, (_, i) => {
					const { x, z } = i ? along(i) : hit
					const angle = Math.atan2(z - hit.z, x - hit.x) + (Math.random() - 0.5) * 1.2
					const speed = pitch * (3 + Math.random() * 5)
					return {
						x,
						y: 0,
						z,
						vx: Math.cos(angle) * speed,
						vy: pitch * (6 + Math.random() * 6),
						vz: Math.sin(angle) * speed,
						spin: new T.Vector3(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4),
						rot: new T.Euler()
					}
				})
				if (o.still) for (const s of shards) Object.assign(s, { vx: 0, vy: 0, vz: 0 })
			}
			crashed = data.crashed

			const [col, row] = nextApple ?? appleAt ?? []
			if (data.apple?.[0] !== col || data.apple?.[1] !== row) {
				// Eaten as this step begins, but the head has yet to get there.
				if (data.apple && grewAt === motion.steps) nextApple = data.apple
				else {
					appleAt = data.apple
					nextApple = null
					appleBorn = o.now()
				}
			}
		},

		relayout: measure,

		frame: (time, dt) => {
			const k = o.still ? 1 : motion.progress
			// The wreckage may fly off the board; the snake may not.
			inside.forEach((plane, i) => (plane.constant = crashed ? 1e6 : limits[i]!))

			bulges = bulges.filter((born) => motion.steps + k - born < length + 1)
			pieces = 0
			if (crashed) layWreck(dt)
			else layBody(k)
			bodyGeometry.setDrawRange(0, pieces * FACES_EACH)
			corners.needsUpdate = colours.needsUpdate = true

			// The head swings round to face its new way, leaning into the turn.
			let turn = going - facing
			turn = Math.atan2(Math.sin(turn), Math.cos(turn))
			facing += o.still ? turn : turn * (1 - Math.exp(-dt * 22))
			const wreck = crashed ? shards[0] : undefined
			const at = length ? (wreck ? { x: wreck.x, z: wreck.z, turn: facing } : headSpot(k)) : null
			const [dx, dz] = at && !wreck ? wrap(at) : [0, 0]
			heads.forEach((head, i) => {
				head.visible = Boolean(at && (!i || dx || dz))
				if (!at) return
				head.scale.setScalar(pitch)
				head.position.set(at.x + (i ? dx : 0), wreck ? wreck.y : 0, at.z + (i ? dz : 0))
				head.rotation.set(wreck ? wreck.rot.x : o.still ? 0 : turn * 0.22, at.turn, wreck ? wreck.rot.z : 0, "YXZ")
			})

			if (nextApple && k > 0.55) {
				appleAt = nextApple
				nextApple = null
				appleBorn = time
			}
			apple.visible = Boolean(appleAt) && !crashed
			if (appleAt) {
				const pop = o.still ? 1 : nextApple ? 1 - k : easeOutBack((time - appleBorn) / 0.35)
				const r = pitch * 0.4 * Math.max(0.001, pop)
				const bob = o.still ? 0 : (Math.sin(time * 3.2) * 0.5 + 0.5) * pitch * 0.2
				apple.position.set(x0 + appleAt[0] * pitch, r + bob, z0 + appleAt[1] * pitch)
				apple.rotation.y = o.still ? 0.6 : time * 1.6
				apple.scale.setScalar(r)
			}
			return !o.still && length > 0
		},

		dispose: () => {
			tiles.dispose()
			disposeTree(scene)
		}
	}
}
