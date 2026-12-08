/**
 * Snake in 3D: a blocky snake that glides between squares, its head turning (and tilting into turns)
 * to face where it is going, a spinning, bobbing apple, a bulge that travels down the body after each
 * meal, and a crash that throws the segments across the board. Drawn over the real board by the shared
 * overlay; positions are board squares as [column, row] on screen.
 */
import type * as THREE from "three"
import { NEON, disposeTree, easeOutBack, type SceneFactory } from "#lib/three/overlay.ts"

export type Square = readonly [col: number, row: number]
export type SnakeData = Readonly<{ body: ReadonlyArray<Square>; apple: Square | null; crashed: boolean; size: number; tickMs: number }>

type Shard = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: THREE.Vector3; rot: THREE.Euler }

const MAX = 400

export const createSnakeScene: SceneFactory<SnakeData> = (o) => {
	const { T, scene } = o
	const cube = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const bodyMaterial = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, flatShading: true })
	const body = new T.InstancedMesh(cube, bodyMaterial, MAX)
	body.castShadow = true
	// Instances move all over the board, so skip culling by the (stale) bounds.
	body.frustumCulled = false
	// Colours must exist before the first draw, or the shader is built without them.
	for (let i = 0; i < MAX; i++) body.setColorAt(i, new T.Color(NEON.lime))
	body.count = 0
	scene.add(body)

	const headMaterial = new T.MeshStandardMaterial({ color: 0xd6ffbf, emissive: 0x2a5a10, roughness: 0.4, flatShading: true })
	const eyeMaterial = new T.MeshStandardMaterial({ color: NEON.ink, roughness: 0.3 })
	const head = new T.Group()
	const skull = new T.Mesh(cube, headMaterial)
	skull.castShadow = true
	head.add(skull)
	const eyes = [-1, 1].map((side) => {
		const eye = new T.Mesh(cube, eyeMaterial)
		eye.userData.side = side
		head.add(eye)
		return eye
	})
	scene.add(head)

	const appleMaterial = new T.MeshStandardMaterial({ color: NEON.red, emissive: 0x5a0a14, roughness: 0.35, flatShading: true })
	const leafMaterial = new T.MeshStandardMaterial({ color: NEON.lime, roughness: 0.5, flatShading: true })
	const apple = new T.Group()
	const fruit = new T.Mesh(new T.IcosahedronGeometry(1, 1), appleMaterial)
	const leaf = new T.Mesh(new T.ConeGeometry(0.35, 0.8, 4).rotateZ(-0.6).translate(0.25, 1.15, 0), leafMaterial)
	fruit.castShadow = leaf.castShadow = true
	apple.add(fruit, leaf)
	scene.add(apple)

	let size = 20
	let tick = 0.15
	let current: Square[] = []
	let previous: Square[] = []
	let movedAt = 0
	let appleAt: Square | null = null
	let appleBorn = 0
	let heading = 0
	let lean = 0
	let leanAt = -10
	let bulges: number[] = []
	let crashed = false
	let shards: Shard[] = []

	let x0 = 0
	let z0 = 0
	let pitch = 20

	const measure = () => {
		const first = o.anchor?.querySelector('[data-sq="0-0"]')
		const last = o.anchor?.querySelector(`[data-sq="${size - 1}-${size - 1}"]`)
		if (!first || !last) return
		const a = o.rectOf(first)
		const b = o.rectOf(last)
		x0 = a.cx
		z0 = a.cz
		pitch = size > 1 ? (b.cx - a.cx) / (size - 1) : a.w
	}

	/** A square's centre on the floor, gliding from where it was last tick (no glide across the wrap). */
	const glide = (i: number, k: number): [number, number] => {
		const to = current[i]!
		const from = previous[i] ?? to
		const near = Math.abs(to[0] - from[0]) <= 1 && Math.abs(to[1] - from[1]) <= 1
		const e = near ? k : 1
		return [x0 + (from[0] + (to[0] - from[0]) * e) * pitch, z0 + (from[1] + (to[1] - from[1]) * e) * pitch]
	}

	const m = new T.Matrix4()
	const q = new T.Quaternion()
	const pos = new T.Vector3()
	const scale = new T.Vector3()
	const colour = new T.Color()
	const bright = new T.Color(NEON.lime)
	const dark = new T.Color(0x2f7a1e)

	return {
		update: (data) => {
			const t = o.now()
			if (data.size !== size) {
				size = data.size
				measure()
			}
			tick = data.tickMs / 1000
			const next = data.body.map(([c, r]) => [c, r] as const)
			const moved = next.length !== current.length || next.some((p, i) => p[0] !== current[i]?.[0] || p[1] !== current[i]?.[1])
			if (moved) {
				// A new run: drop the wreck and start clean.
				if (crashed && !data.crashed) {
					shards = []
					previous = next
				} else previous = current.length ? current : next
				// Growing by one means a meal: send a bulge down the body.
				if (current.length && next.length === current.length + 1 && !o.still) bulges.push(t)
				if (next.length < current.length) bulges = []
				const [hx, hz] = next[0] ?? [0, 0]
				const [px, pz] = current[0] ?? [hx, hz]
				let dx = hx - px
				let dz = hz - pz
				if (Math.abs(dx) > 1) dx = -Math.sign(dx)
				if (Math.abs(dz) > 1) dz = -Math.sign(dz)
				if (dx || dz) {
					const facing = Math.atan2(-dz, dx)
					let turn = facing - heading
					turn = Math.atan2(Math.sin(turn), Math.cos(turn))
					if (Math.abs(turn) > 0.1) {
						lean = Math.sign(turn)
						leanAt = t
					}
					heading = facing
				}
				current = next
				movedAt = t
			}
			if (data.crashed && !crashed) {
				// Throw every segment (and the head) outward from the crash, spinning.
				const k = 1
				const [hx, hz] = glide(0, k)
				shards = current.map((_, i) => {
					const [x, z] = glide(i, k)
					const angle = Math.atan2(z - hz, x - hx) + (Math.random() - 0.5) * 1.2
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
			const a = data.apple
			if (a?.[0] !== appleAt?.[0] || a?.[1] !== appleAt?.[1]) {
				appleAt = a ? [a[0], a[1]] : null
				appleBorn = t
			}
		},

		relayout: measure,

		frame: (time, dt) => {
			// The glide takes under half a tick, so the board on screen keeps up with the game (and the keys).
			const k = o.still ? 1 : Math.min(1, (time - movedAt) / (tick * 0.45))
			const n = Math.min(current.length, MAX)
			const segment = pitch * 0.84
			const tall = pitch * 0.62
			bulges = bulges.filter((born) => (time - born) / tick < n + 1)

			if (crashed && shards.length) {
				for (const s of shards) {
					s.vy -= pitch * 40 * dt
					s.x += s.vx * dt
					s.y += s.vy * dt
					s.z += s.vz * dt
					if (s.y < 0) {
						// Land and skid to a stop.
						s.y = 0
						s.vy = Math.abs(s.vy) > pitch * 4 ? -s.vy * 0.35 : 0
						s.vx *= 0.6
						s.vz *= 0.6
						s.spin.multiplyScalar(0.5)
					}
					s.rot.x += s.spin.x * dt
					s.rot.y += s.spin.y * dt
					s.rot.z += s.spin.z * dt
				}
			}

			for (let i = 1; i < n; i++) {
				const shard = crashed ? shards[i] : undefined
				const [x, z] = shard ? [shard.x, shard.z] : glide(i, k)
				// Bulges sit at the segment that has moved past them since the meal.
				const swell = bulges.reduce((sum, born) => sum + Math.max(0, 1 - Math.abs((time - born) / tick - i)) * 0.45, 0)
				const s = segment * (1 + swell) * (1 - (i / Math.max(n, 8)) * 0.18)
				m.compose(
					pos.set(x, shard ? shard.y : 0, z),
					shard ? q.setFromEuler(shard.rot) : q.identity(),
					scale.set(s, tall * (1 + swell * 0.6), s)
				)
				body.setMatrixAt(i - 1, m)
				body.setColorAt(i - 1, colour.copy(bright).lerp(dark, Math.min(1, i / 14)))
			}
			body.count = Math.max(0, n - 1)
			body.instanceMatrix.needsUpdate = true
			if (body.instanceColor) body.instanceColor.needsUpdate = true

			head.visible = n > 0
			if (n > 0) {
				const shard = crashed ? shards[0] : undefined
				const [x, z] = shard ? [shard.x, shard.z] : glide(0, k)
				head.position.set(x, shard ? shard.y : 0, z)
				// Tilts into each turn, then levels out.
				const tilt = o.still ? 0 : lean * Math.max(0, 1 - (time - leanAt) / 0.3) * 0.35
				head.rotation.set(shard ? shard.rot.x : tilt, heading, shard ? shard.rot.z : 0, "YXZ")
				skull.scale.set(pitch * 0.94, pitch * 0.72, pitch * 0.94)
				for (const eye of eyes) {
					eye.scale.set(pitch * 0.18, pitch * 0.14, pitch * 0.18)
					eye.position.set(pitch * 0.2, pitch * 0.7, eye.userData.side * pitch * 0.22)
				}
			}

			apple.visible = Boolean(appleAt) && !crashed
			if (appleAt) {
				const pop = o.still ? 1 : easeOutBack((time - appleBorn) / 0.35)
				const r = pitch * 0.36 * Math.max(0.001, pop)
				apple.position.set(
					x0 + appleAt[0] * pitch,
					r + (o.still ? 0 : (Math.sin(time * 3.2) * 0.5 + 0.5) * pitch * 0.35),
					z0 + appleAt[1] * pitch
				)
				apple.rotation.y = o.still ? 0.6 : time * 1.6
				apple.scale.setScalar(r)
			}
			return !o.still && (k < 1 || Boolean(bulges.length) || crashed || Boolean(appleAt))
		},

		dispose: () => {
			body.dispose()
			disposeTree(scene)
			cube.dispose()
		}
	}
}
