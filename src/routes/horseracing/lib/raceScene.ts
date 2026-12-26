/**
 * The race in 3D: a floodlit night straight with neon rails, a starting gate, a finish line and packed
 * stands, and six racehorses (see horse.ts). It replays a precomputed trace (see race.ts). The camera
 * starts on the horses in the gate, rides level with the leader, and stops square to the line for the
 * finish, in slow motion if it is a photo. Then it goes to the winner.
 */
import type * as THREE from "three"
import { DISTANCE, RATE, type Horse, type Trace } from "./race"
import { COAT_COUNT, buildHorse, type Runner } from "./horse"

type Three = typeof THREE

export type RaceHooks = {
	/** About ten times a second while the race runs: race time and each horse's distance. */
	tick: (t: number, positions: number[]) => void
	/** Once, when the whole trace has played. */
	done: () => void
}

export type RaceView = {
	/** Lines a new field up in the gate. */
	setField: (horses: ReadonlyArray<Horse>) => void
	/** Plays a race; `photoAt` is the race time of a photo finish, for the slow-motion flash. */
	start: (trace: Trace, photoAt: number | null, hooks: RaceHooks) => void
	/** Jumps to the end of the race running now. */
	skip: () => void
	dispose: () => void
}

const LANE = 1.6
const laneZ = (i: number) => 0.8 + i * LANE
const TRACK_W = LANE * 6
const MID = TRACK_W / 2
const NEON = [0xff4fa8, 0x3ee8ff, 0xffd43b, 0x8cff5a, 0xa98bff]

type Point = readonly [x: number, y: number, z: number]
/** Where the camera stands, which way it faces, how wide it sees, and the middle of what it shows. */
type Shot = readonly [x: number, y: number, z: number, yaw: number, pitch: number, zoom: number, focus: number]
/** The most the camera takes in, side to side. A field more strung out than that loses its tail-enders for a while. */
const WIDEST = 0.95

/** `x`, easing to a stop at `cap` over the `k` either side of it. */
const brake = (x: number, cap: number, k: number) => (x <= cap - k ? x : x >= cap + k ? cap : cap - (cap + k - x) ** 2 / (4 * k))

export function createRaceView(T: Three, host: HTMLElement): RaceView {
	const { clamp, smoothstep } = T.MathUtils
	const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
	const renderer = new T.WebGLRenderer({ antialias: true, alpha: false })
	renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = T.PCFShadowMap
	renderer.outputColorSpace = T.SRGBColorSpace
	renderer.domElement.style.display = "block"
	renderer.domElement.style.width = "100%"
	renderer.domElement.style.height = "100%"
	host.appendChild(renderer.domElement)

	const scene = new T.Scene()
	scene.background = new T.Color(0x0b0a1a)
	scene.fog = new T.Fog(0x0b0a1a, 70, 170)

	const camera = new T.PerspectiveCamera(38, 16 / 9, 0.5, 400)

	// ---------- light ----------
	scene.add(new T.HemisphereLight(0x8c7cff, 0x2c1a30, 1))
	const flood = new T.DirectionalLight(0xfff2dd, 2.1)
	flood.castShadow = true
	flood.shadow.mapSize.set(2048, 1024)
	const sc = flood.shadow.camera
	sc.left = -20
	sc.right = 20
	sc.top = 14
	sc.bottom = -14
	sc.near = 1
	sc.far = 60
	// A pink glow from the far side picks the horses out against the night.
	const rim = new T.DirectionalLight(0xff7ac0, 1.1)
	scene.add(flood, flood.target, rim, rim.target)

	// ---------- shared bits ----------
	const box = new T.BoxGeometry(1, 1, 1)
	const owned: THREE.Material[] = []
	const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
		const m = new T.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...extra })
		owned.push(m)
		return m
	}
	const glow = (color: number) => mat(color, { emissive: color, emissiveIntensity: 0.9, roughness: 0.4 })
	const block = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
		const mesh = new T.Mesh(box, m)
		mesh.scale.set(w, h, d)
		mesh.position.set(x, y, z)
		return mesh
	}

	// ---------- the course ----------
	const ground = new T.Mesh(new T.PlaneGeometry(600, 200).rotateX(-Math.PI / 2), mat(0x0f2a16, { roughness: 1 }))
	ground.position.set(DISTANCE / 2, -0.02, 0)
	ground.receiveShadow = true
	scene.add(ground)

	/** The near rail stands back, so it never crosses the nearest horse's legs. */
	const FAR_RAIL = -0.5
	const NEAR_RAIL = TRACK_W + 1.5
	const dirt = new T.Mesh(new T.PlaneGeometry(DISTANCE + 120, NEAR_RAIL - FAR_RAIL + 0.6).rotateX(-Math.PI / 2), mat(0x4d3226, { roughness: 1 }))
	dirt.position.set(DISTANCE / 2 + 20, 0, (NEAR_RAIL + FAR_RAIL) / 2)
	dirt.receiveShadow = true
	scene.add(dirt)

	// Faint lane lines.
	const laneMat = mat(0x664532, { roughness: 1 })
	for (let i = 1; i < 6; i++) scene.add(block(DISTANCE + 120, 0.01, 0.05, laneMat, DISTANCE / 2 + 20, 0.01, i * LANE))

	// Rails: neon bars on posts either side of the track.
	const postCount = Math.ceil((DISTANCE + 120) / 3)
	const posts = new T.InstancedMesh(box, mat(0xe8e4ff, { roughness: 0.5 }), postCount * 2)
	const m4 = new T.Matrix4()
	let pi = 0
	for (const z of [FAR_RAIL, NEAR_RAIL])
		for (let i = 0; i < postCount; i++)
			posts.setMatrixAt(pi++, m4.compose(new T.Vector3(-30 + i * 3, 0.45, z), new T.Quaternion(), new T.Vector3(0.12, 0.9, 0.12)))
	posts.castShadow = true
	scene.add(posts)
	scene.add(block(DISTANCE + 120, 0.1, 0.1, glow(0xff4fa8), DISTANCE / 2 + 30, 0.95, FAR_RAIL))
	scene.add(block(DISTANCE + 120, 0.1, 0.1, glow(0x3ee8ff), DISTANCE / 2 + 30, 0.95, NEAR_RAIL))

	// Distance poles every 50.
	for (let x = 50; x < DISTANCE; x += 50) scene.add(block(0.2, 2.6, 0.2, glow(0xffd43b), x, 1.3, -0.9))

	// The finish: a post at the line, holding a beam of light and a checked board over it. There is no post
	// on the near side, where it would hide the horses as they cross.
	const archMat = glow(0xffd43b)
	scene.add(block(0.3, 6, 0.3, archMat, DISTANCE + 0.15, 3, -0.9))
	scene.add(block(0.3, 0.3, TRACK_W + 1.5, archMat, DISTANCE + 0.15, 6, TRACK_W / 2 - 0.3))
	const checker = document.createElement("canvas")
	checker.width = checker.height = 64
	const cg = checker.getContext("2d")!
	for (let i = 0; i < 8; i++)
		for (let j = 0; j < 8; j++) {
			cg.fillStyle = (i + j) % 2 ? "#0b0a1a" : "#f4efe1"
			cg.fillRect(i * 8, j * 8, 8, 8)
		}
	const checkTex = new T.CanvasTexture(checker)
	checkTex.magFilter = T.NearestFilter
	const flag = new T.Mesh(new T.PlaneGeometry(2.6, 1.3), new T.MeshBasicMaterial({ map: checkTex, side: T.DoubleSide }))
	owned.push(flag.material as THREE.Material)
	flag.position.set(DISTANCE, 5.1, TRACK_W / 2)
	flag.rotation.y = Math.PI / 2
	scene.add(flag)
	// The line itself: two checks deep, its near edge exactly on the distance.
	const lineTex = checkTex.clone()
	lineTex.wrapS = lineTex.wrapT = T.RepeatWrapping
	lineTex.repeat.set(2 / 8, 24 / 8)
	const lineMat = new T.MeshStandardMaterial({ map: lineTex, roughness: 0.6 })
	owned.push(lineMat)
	const line = new T.Mesh(new T.PlaneGeometry(0.8, TRACK_W).rotateX(-Math.PI / 2), lineMat)
	line.position.set(DISTANCE + 0.4, 0.015, TRACK_W / 2)
	line.receiveShadow = true
	scene.add(line)

	// The starting gate: open stalls of padded rails under neon beams, with a barred door on each.
	const gateMat = mat(0x4f8dff, { roughness: 0.5 })
	const barMat = mat(0xe8e4ff, { roughness: 0.5 })
	for (let i = 0; i <= 6; i++) {
		for (const x of [-2.9, 0.1]) scene.add(block(0.1, 2.8, 0.1, gateMat, x, 1.4, i * LANE))
		scene.add(block(3, 0.14, 0.1, gateMat, -1.4, 1.3, i * LANE), block(3, 0.06, 0.06, gateMat, -1.4, 0.75, i * LANE))
	}
	for (const x of [-2.9, 0.1]) scene.add(block(0.14, 0.14, TRACK_W + 0.2, glow(0x4f8dff), x, 2.85, MID))
	const doors = Array.from({ length: 6 }, (_, i) => {
		const hinge = new T.Group()
		hinge.position.set(0.2, 0, i * LANE + 0.05)
		const w = LANE - 0.12
		for (const y of [0.5, 0.85, 1.2]) hinge.add(block(0.05, 0.06, w, barMat, 0, y, w / 2))
		for (const z of [0.03, w / 2, w - 0.03]) hinge.add(block(0.05, 0.76, 0.05, barMat, 0, 0.85, z))
		scene.add(hinge)
		return hinge
	})

	// Stands behind the far rail, packed with a crowd that jumps at the finish.
	const tiers = 7
	const standLen = 150
	const standX = DISTANCE - 65
	const standMat = mat(0x221a3a)
	for (let k = 0; k < tiers; k++)
		scene.add(block(standLen, 0.6 + k * 0.7, 1.4, standMat, standX + standLen / 2 - 20, (0.6 + k * 0.7) / 2, -4 - k * 1.4))
	const crowdPer = 90
	// Each one a little turned figure, like a game piece.
	const figure = [0, 0, 0.2, 0, 0.23, 0.34, 0.09, 0.44, 0.15, 0.54, 0.13, 0.68, 0, 0.74]
	const crowd = new T.InstancedMesh(
		new T.LatheGeometry(Array.from({ length: figure.length / 2 }, (_, i) => new T.Vector2(figure[i * 2], figure[i * 2 + 1])), 6),
		new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }),
		crowdPer * tiers
	)
	owned.push(crowd.material as THREE.Material)
	const crowdBase: [number, number, number][] = []
	for (let k = 0; k < tiers; k++)
		for (let i = 0; i < crowdPer; i++) {
			const x = standX - 18 + (i / crowdPer) * (standLen - 4) + Math.random() * 0.8
			const y = 0.6 + k * 0.7
			const z = -4 - k * 1.4 + (Math.random() - 0.5) * 0.5
			crowdBase.push([x, y, z])
			crowd.setColorAt(
				crowdBase.length - 1,
				new T.Color(NEON[Math.floor(Math.random() * NEON.length)]!).multiplyScalar(0.55 + Math.random() * 0.45)
			)
		}
	crowd.frustumCulled = false
	scene.add(crowd)
	const placeCrowd = (time: number, cheer: number) => {
		crowdBase.forEach(([x, y, z], i) => {
			const hop = cheer ? Math.max(0, Math.sin(time * 9 + i * 1.7)) * 0.35 * cheer : 0
			crowd.setMatrixAt(i, m4.compose(new T.Vector3(x, y + hop, z), new T.Quaternion(), new T.Vector3(1.15, 1.15, 1.15)))
		})
		crowd.instanceMatrix.needsUpdate = true
	}
	placeCrowd(0, 0)

	// Floodlight towers.
	for (let x = -10; x < DISTANCE + 40; x += 60) {
		scene.add(block(0.4, 14, 0.4, mat(0x2a2440), x, 7, -16))
		scene.add(block(3, 1, 0.6, glow(0xfff2dd), x, 14.2, -15.6))
	}

	// A sky of a few stars.
	const starGeo = new T.BufferGeometry()
	const stars: number[] = []
	for (let i = 0; i < 300; i++) stars.push(-80 + Math.random() * (DISTANCE + 200), 20 + Math.random() * 60, -60 - Math.random() * 60)
	starGeo.setAttribute("position", new T.Float32BufferAttribute(stars, 3))
	const starMat = new T.PointsMaterial({ color: 0xd6d0ff, size: 0.35, sizeAttenuation: true })
	owned.push(starMat)
	scene.add(new T.Points(starGeo, starMat))

	// ---------- horses ----------
	let runners: Runner[] = []

	// Dirt thrown up by the hooves.
	const clods = Array.from({ length: 140 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, age: 1 }))
	const dirtMesh = new T.InstancedMesh(box, mat(0x8a6048, { roughness: 1 }), clods.length)
	dirtMesh.frustumCulled = false
	scene.add(dirtMesh)
	let nextClod = 0
	const kickUp = (x: number, z: number) => {
		if (still) return
		for (let i = 0; i < 3; i++)
			Object.assign(clods[nextClod++ % clods.length]!, {
				x,
				y: 0.05,
				z: z + (Math.random() - 0.5) * 0.2,
				vx: 1 - Math.random() * 5,
				vy: 1.4 + Math.random() * 2.4,
				vz: (Math.random() - 0.5) * 1.8,
				size: 0.05 + Math.random() * 0.09,
				age: 0
			})
	}
	const moveClods = (dt: number) => {
		clods.forEach((c, i) => {
			c.age += dt
			c.vy -= 9.8 * dt
			c.x += c.vx * dt
			c.y = Math.max(0, c.y + c.vy * dt)
			c.z += c.vz * dt
			const s = c.size * Math.max(0, 1 - c.age / 0.6)
			dirtMesh.setMatrixAt(i, m4.makeScale(s, s, s).setPosition(c.x, c.y, c.z))
		})
		dirtMesh.instanceMatrix.needsUpdate = true
	}
	moveClods(0)

	const setField = (horses: ReadonlyArray<Horse>) => {
		for (const r of runners) {
			scene.remove(r.group)
			r.dispose()
		}
		// Six horses, six different coats.
		const deal = horses.reduce((sum, h) => sum + h.name.length, 0)
		runners = horses.map((h, i) => buildHorse(T, h, laneZ(i), (i * 5 + deal) % COAT_COUNT, kickUp))
		for (const r of runners) scene.add(r.group)
		for (const d of doors) d.rotation.y = 0
		playing = null
		finishedAt = -1
	}

	// ---------- playback ----------
	let playing: {
		trace: Trace
		hooks: RaceHooks
		t: number
		/** How fast race time runs: 1, or less in slow motion. */
		rate: number
		photoAt: number | null
		flash: number
		/** Each horse's speed as it pulls up, once the trace has run out. */
		easing: number[] | null
		doneSent: boolean
	} | null = null
	let lastTick = 0
	let finishedAt = -1

	/** Where horse `h` is at race time `t`. Sample i is where it stood at the end of step i. */
	const sample = (trace: Trace, h: number, t: number) => {
		const s = trace.positions[h]!
		const f = clamp(t * RATE - 1, 0, s.length - 1)
		const i = Math.floor(f)
		const a = s[i]!
		const b = s[Math.min(s.length - 1, i + 1)]!
		return a + (b - a) * (f - i)
	}

	const start = (trace: Trace, photoAt: number | null, hooks: RaceHooks) => {
		playing = { trace, hooks, t: 0, rate: 1, photoAt: still ? null : photoAt, flash: 0, easing: null, doneSent: false }
		for (const r of runners) r.x = 0
		finishedAt = -1
	}

	const skip = () => {
		if (!playing) return
		const { trace } = playing
		playing.t = trace.duration
		playing.photoAt = null
		runners.forEach((r, h) => {
			r.run(sample(trace, h, trace.duration), 0, 0)
			r.speed = 7
		})
	}

	const flashEl = document.createElement("div")
	Object.assign(flashEl.style, { position: "absolute", inset: "0", background: "#fff", opacity: "0", pointerEvents: "none" })
	host.appendChild(flashEl)

	// ---------- camera ----------
	/** The corners of the space a horse takes up, with `room` to spare. */
	const around = (r: Runner, room: number, x = r.x): Point[] =>
		[x - 2.8 - room, x + room].flatMap((px) => [-room, 2.4 + room].map((py): Point => [px, py, r.group.position.z]))

	/** Turns and zooms a camera standing at `x, y, z` to get every point in the picture. */
	const fit = (x: number, y: number, z: number, points: Point[]): Shot => {
		const yaws = points.map((p) => Math.atan2(p[0] - x, z - p[2]))
		const pitches = points.map((p) => Math.atan2(p[1] - y, Math.hypot(p[0] - x, z - p[2])))
		const right = Math.max(...yaws)
		const left = Math.max(Math.min(...yaws), right - WIDEST)
		const [low, high] = [Math.min(...pitches), Math.max(...pitches)]
		const zoom = Math.max(Math.tan((high - low) / 2), Math.tan((right - left) / 2) / camera.aspect)
		const xs = points.map((p) => p[0])
		return [x, y, z, (left + right) / 2, (low + high) / 2, zoom, (Math.max(...xs) + Math.min(...xs)) / 2]
	}

	/** In front of the field and to one side, so the horses fan out. */
	const gateShot = (lead: number) => fit(lead + 12.5, 4.4, MID + 11.5, runners.flatMap((r) => around(r, 0.3)))
	/**
	 * Alongside, a little ahead of the leader and looking back along the field. It stops at the line, so it
	 * is square to it when they cross.
	 */
	const raceShot = (lead: number, last: number) => {
		const upTo = (x: number) => brake(x, DISTANCE + 2, 3)
		return fit(brake(lead + 6 + Math.min(lead - last, 24) * 0.2, DISTANCE, 5), 6.2, MID + 16, [
			[upTo(lead) + 2, 1, MID],
			[upTo(lead) - 11, 1, MID],
			...runners.flatMap((r) => around(r, 0.4, upTo(r.x)))
		])
	}
	/** Close to the winner as it pulls up, high enough to see over the near rail, with space below for the result. */
	const winnerShot = (r: Runner) => fit(r.x + 4.8, 3.9, r.group.position.z + 7, [...around(r, 0.3), [r.x - 1.4, -1.1, r.group.position.z]])

	const film = (from: Shot, to: Shot = from, t = 0) => {
		const [x, y, z, yaw, pitch, zoom, focus] = from.map((v, i) => v + (to[i]! - v) * t) as unknown as Shot
		camera.position.set(x, y, z)
		camera.rotation.set(pitch, -yaw, 0, "YXZ")
		camera.fov = T.MathUtils.radToDeg(2 * Math.atan(zoom))
		camera.updateProjectionMatrix()
		flood.position.set(focus + 4, 24, MID + 14)
		flood.target.position.set(focus, 0, MID)
		rim.position.set(focus - 6, 8, MID - 14)
		rim.target.position.set(focus, 0, MID)
	}

	// ---------- frame loop ----------
	const resize = () => {
		const w = host.clientWidth || 1
		const h = host.clientHeight || 1
		renderer.setSize(w, h, false)
		camera.aspect = w / h
	}
	const ro = new ResizeObserver(resize)
	ro.observe(host)
	resize()

	let raf = 0
	let prev = performance.now()
	const frame = (now: number) => {
		raf = requestAnimationFrame(frame)
		const dt = Math.min(0.05, (now - prev) / 1000)
		prev = now
		const time = now / 1000

		if (playing) {
			const p = playing
			const { trace, photoAt } = p
			// A photo finish slows to a crawl as the leaders reach the line, and flashes as they cross it.
			const slow = photoAt !== null && p.t > photoAt - 0.4 && p.t < photoAt + 0.05
			p.rate += ((slow ? 0.14 : 1) - p.rate) * Math.min(1, dt * 9)
			const before = p.t
			p.t = Math.min(trace.duration, p.t + dt * p.rate)
			if (photoAt !== null && before < photoAt && p.t >= photoAt) p.flash = 1
			const step = p.t - before
			if (!step) p.easing ??= runners.map((r) => r.speed)
			runners.forEach((r, h) => {
				if (!p.easing) return r.run(sample(trace, h, p.t), step, time)
				p.easing[h]! *= 1 - dt * 0.9
				r.run(r.x + p.easing[h]! * dt, dt, time)
			})
			moveClods(step)
			const positions = runners.map((r) => r.x)
			const lead = Math.max(...positions)
			// Doors swing open at the off.
			for (const d of doors) d.rotation.y = Math.max(d.rotation.y - dt * 6, -1.6)
			if (lead >= DISTANCE && finishedAt < 0) finishedAt = time
			if (!p.doneSent && (now - lastTick > 100 || p.t >= trace.duration)) {
				lastTick = now
				p.hooks.tick(p.t, positions)
			}
			if (p.t >= trace.duration && !p.doneSent) {
				p.doneSent = true
				p.hooks.done()
			}
			p.flash = Math.max(0, p.flash - dt * 2.5)
			flashEl.style.opacity = String(p.flash * 0.85)

			// Out of the gate, along with the race, then over to the winner once they are all home.
			const home = Math.max(...trace.times) + 0.4
			const race = raceShot(lead, Math.min(...positions))
			if (p.t > home) film(race, winnerShot(runners[trace.order[0]!]!), still ? 1 : smoothstep(p.t, home, home + 1.8))
			else film(gateShot(lead), race, still ? 1 : smoothstep(p.t, 0.3, 3))
		} else {
			for (const r of runners) r.run(r.x, dt, time)
			if (runners.length) film(gateShot(0))
		}

		const cheer = finishedAt > 0 && !still ? Math.min(1, (time - finishedAt) * 2) : 0
		if (cheer || playing) placeCrowd(time, cheer)
		renderer.render(scene, camera)
	}
	raf = requestAnimationFrame(frame)

	return {
		setField,
		start,
		skip,
		dispose: () => {
			cancelAnimationFrame(raf)
			ro.disconnect()
			scene.traverse((o) => {
				const mesh = o as THREE.Mesh
				if (mesh.geometry && mesh.geometry !== box) mesh.geometry.dispose()
			})
			box.dispose()
			for (const r of runners) r.dispose()
			for (const m of owned) m.dispose()
			checkTex.dispose()
			lineTex.dispose()
			renderer.dispose()
			renderer.domElement.remove()
			flashEl.remove()
		}
	}
}
