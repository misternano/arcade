/**
 * The race in 3D: a floodlit night straight with neon rails, a starting gate, a finish arch and packed
 * stands, and six blocky horses whose legs gallop in step with how far they move. The view replays a
 * precomputed trace (see race.ts), with the camera tracking the leaders and a slow-motion flash if the
 * finish is a photo.
 */
import type * as THREE from "three"
import { DISTANCE, RATE, type Horse, type Trace } from "./race"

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
const COATS = [0x6b3f22, 0x4a2a16, 0x8a4a22, 0x221c1c, 0x9a9aa6, 0xc9a060]
const NEON = [0xff4fa8, 0x3ee8ff, 0xffd43b, 0x8cff5a, 0xa98bff]

type Runner = {
	group: THREE.Group
	legs: THREE.Group[]
	body: THREE.Group
	rider: THREE.Group
	tail: THREE.Mesh
	phase: number
	x: number
}

export function createRaceView(T: Three, host: HTMLElement): RaceView {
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
	scene.add(new T.HemisphereLight(0x8c7cff, 0x1a1030, 0.9))
	const flood = new T.DirectionalLight(0xfff2dd, 2.1)
	flood.castShadow = true
	flood.shadow.mapSize.set(1024, 1024)
	const sc = flood.shadow.camera
	sc.left = -26
	sc.right = 26
	sc.top = 30
	sc.bottom = -30
	sc.near = 1
	sc.far = 80
	scene.add(flood, flood.target)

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

	const dirt = new T.Mesh(new T.PlaneGeometry(DISTANCE + 120, TRACK_W + 1.6).rotateX(-Math.PI / 2), mat(0x3d2618, { roughness: 1 }))
	dirt.position.set(DISTANCE / 2 + 20, 0, TRACK_W / 2)
	dirt.receiveShadow = true
	scene.add(dirt)

	// Faint lane lines.
	const laneMat = mat(0x5a3a26, { roughness: 1 })
	for (let i = 1; i < 6; i++) scene.add(block(DISTANCE + 120, 0.01, 0.05, laneMat, DISTANCE / 2 + 20, 0.01, i * LANE))

	// Rails: neon bars on posts either side of the track.
	const postCount = Math.ceil((DISTANCE + 120) / 3)
	const posts = new T.InstancedMesh(box, mat(0xe8e4ff, { roughness: 0.5 }), postCount * 2)
	const m4 = new T.Matrix4()
	let pi = 0
	for (const z of [-0.5, TRACK_W + 0.5])
		for (let i = 0; i < postCount; i++)
			posts.setMatrixAt(pi++, m4.compose(new T.Vector3(-30 + i * 3, 0.45, z), new T.Quaternion(), new T.Vector3(0.12, 0.9, 0.12)))
	posts.castShadow = true
	scene.add(posts)
	scene.add(block(DISTANCE + 120, 0.1, 0.1, glow(0xff4fa8), DISTANCE / 2 + 30, 0.95, -0.5))
	scene.add(block(DISTANCE + 120, 0.1, 0.1, glow(0x3ee8ff), DISTANCE / 2 + 30, 0.95, TRACK_W + 0.5))

	// Distance poles every 50.
	for (let x = 50; x < DISTANCE; x += 50) scene.add(block(0.2, 2.6, 0.2, glow(0xffd43b), x, 1.3, -0.9))

	// The finish: a white line, an arch of light and a checked board.
	scene.add(block(0.35, 0.02, TRACK_W, mat(0xf4efe1, { roughness: 0.4 }), DISTANCE, 0.015, TRACK_W / 2))
	const archMat = glow(0xffd43b)
	scene.add(block(0.3, 6, 0.3, archMat, DISTANCE, 3, -0.9))
	scene.add(block(0.3, 6, 0.3, archMat, DISTANCE, 3, TRACK_W + 0.9))
	scene.add(block(0.3, 0.3, TRACK_W + 2.1, archMat, DISTANCE, 6, TRACK_W / 2))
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

	// The starting gate: a frame across the lanes with a door in each.
	const gateMat = mat(0x4f8dff, { roughness: 0.5 })
	scene.add(block(0.25, 2.6, TRACK_W + 0.4, gateMat, -2.4, 2.6, TRACK_W / 2))
	for (let i = 0; i <= 6; i++) scene.add(block(2.4, 2.4, 0.08, gateMat, -1.2, 1.2, i * LANE))
	const doors = Array.from({ length: 6 }, (_, i) => {
		const hinge = new T.Group()
		hinge.position.set(0.2, 0, i * LANE + 0.05)
		const door = block(0.06, 1.8, LANE - 0.12, mat(0xe8e4ff), 0, 1, (LANE - 0.12) / 2)
		hinge.add(door)
		scene.add(hinge)
		return hinge
	})

	// Stands behind the far rail, packed with a crowd that jumps at the finish.
	const tiers = 7
	const standLen = 150
	const standX = DISTANCE - 100
	const standMat = mat(0x221a3a)
	for (let k = 0; k < tiers; k++)
		scene.add(block(standLen, 0.6 + k * 0.7, 1.4, standMat, standX + standLen / 2 - 20, (0.6 + k * 0.7) / 2, -4 - k * 1.4))
	const crowdPer = 90
	const crowd = new T.InstancedMesh(
		box,
		new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }),
		crowdPer * tiers
	)
	owned.push(crowd.material as THREE.Material)
	const crowdBase: [number, number, number][] = []
	for (let k = 0; k < tiers; k++)
		for (let i = 0; i < crowdPer; i++) {
			const x = standX - 18 + (i / crowdPer) * (standLen - 4) + Math.random() * 0.8
			const y = 0.6 + k * 0.7 + 0.35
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
			crowd.setMatrixAt(i, m4.compose(new T.Vector3(x, y + hop, z), new T.Quaternion(), new T.Vector3(0.42, 0.6, 0.42)))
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

	const buildHorse = (horse: Horse, lane: number): Runner => {
		const coat = mat(COATS[(horse.id * 7 + horse.name.length) % COATS.length]!)
		const dark = mat(0x140e0c)
		const silk = mat(horse.silk, { emissive: horse.silk, emissiveIntensity: 0.25 })
		const cap = mat(horse.cap, { emissive: horse.cap, emissiveIntensity: 0.3 })
		const group = new T.Group()
		const body = new T.Group()
		group.add(body)
		body.add(block(1.7, 0.62, 0.52, coat, 0, 1.2, 0))
		const neck = block(0.36, 0.85, 0.34, coat, 0.88, 1.6, 0)
		neck.rotation.z = -0.62
		const mane = block(0.12, 0.8, 0.12, dark, 0.76, 1.72, 0)
		mane.rotation.z = -0.62
		const head = block(0.66, 0.3, 0.3, coat, 1.3, 1.92, 0)
		head.rotation.z = -0.35
		body.add(neck, mane, head)
		const tail = block(0.12, 0.7, 0.12, dark, -0.95, 1.15, 0)
		tail.rotation.z = 0.5
		body.add(tail)
		// Saddle cloth in the silks, a number card in white.
		body.add(block(0.55, 0.05, 0.58, silk, 0.05, 1.53, 0))
		const rider = new T.Group()
		rider.position.set(0.2, 1.55, 0)
		const torso = block(0.36, 0.48, 0.42, silk, 0, 0.3, 0)
		torso.rotation.z = -0.7
		const helmet = block(0.28, 0.24, 0.28, cap, 0.28, 0.58, 0)
		const arms = block(0.4, 0.1, 0.5, silk, 0.32, 0.28, 0)
		rider.add(torso, helmet, arms)
		body.add(rider)
		const legs = [
			[0.62, 0.17],
			[0.62, -0.17],
			[-0.62, 0.17],
			[-0.62, -0.17]
		].map(([x, z]) => {
			const hip = new T.Group()
			hip.position.set(x!, 1.0, z!)
			hip.add(block(0.15, 0.9, 0.15, coat, 0, -0.45, 0))
			hip.add(block(0.18, 0.12, 0.18, dark, 0, -0.94, 0))
			group.add(hip)
			return hip
		})
		group.traverse((o) => {
			if ((o as THREE.Mesh).isMesh) o.castShadow = true
		})
		group.position.set(0, 0, laneZ(lane))
		scene.add(group)
		return { group, legs, body, rider, tail, phase: lane * 0.9, x: 0 }
	}

	/** Strides and bobs a horse to match how far it has come since the last frame. */
	const gallop = (r: Runner, x: number, time: number) => {
		const moved = Math.max(0, x - r.x)
		r.x = x
		r.group.position.x = x - 1.5
		r.phase += moved * 1.25
		const going = Math.min(1, moved * 8)
		const p = r.phase
		const swing = 0.75 * going
		r.legs[0]!.rotation.z = Math.sin(p) * swing
		r.legs[1]!.rotation.z = Math.sin(p + 0.5) * swing
		r.legs[2]!.rotation.z = Math.sin(p + Math.PI) * swing * 0.85
		r.legs[3]!.rotation.z = Math.sin(p + Math.PI + 0.5) * swing * 0.85
		r.body.position.y = Math.abs(Math.sin(p)) * 0.12 * going + (going ? 0 : Math.sin(time * 2 + r.phase) * 0.015)
		r.body.rotation.z = Math.sin(p) * 0.05 * going
		r.rider.position.y = 1.55 - Math.abs(Math.sin(p)) * 0.06 * going
		r.tail.rotation.z = 0.5 + Math.sin(p * 0.5) * 0.25 * going + 0.4 * going
	}

	const setField = (horses: ReadonlyArray<Horse>) => {
		for (const r of runners) scene.remove(r.group)
		runners = horses.map((h, i) => buildHorse(h, i))
		for (const d of doors) d.rotation.y = 0
		playing = null
		camX = 4
	}

	// ---------- playback ----------
	let playing: {
		trace: Trace
		hooks: RaceHooks
		t: number
		photoAt: number | null
		slowUntil: number
		flash: number
		doneSent: boolean
	} | null = null
	let camX = 4
	let lastTick = 0
	let finishedAt = -1

	const sample = (trace: Trace, h: number, t: number) => {
		const s = trace.positions[h]!
		const f = Math.min(s.length - 1, Math.max(0, t * RATE))
		const i = Math.floor(f)
		const a = s[i]!
		const b = s[Math.min(s.length - 1, i + 1)]!
		return a + (b - a) * (f - i)
	}

	const start = (trace: Trace, photoAt: number | null, hooks: RaceHooks) => {
		playing = { trace, hooks, t: 0, photoAt: still ? null : photoAt, slowUntil: -1, flash: 0, doneSent: false }
		for (const r of runners) r.x = 0
		finishedAt = -1
	}

	const skip = () => {
		if (!playing) return
		playing.t = playing.trace.duration
		playing.photoAt = null
	}

	const flashEl = document.createElement("div")
	Object.assign(flashEl.style, { position: "absolute", inset: "0", background: "#fff", opacity: "0", pointerEvents: "none" })
	host.appendChild(flashEl)

	// ---------- frame loop ----------
	const resize = () => {
		const w = host.clientWidth || 1
		const h = host.clientHeight || 1
		renderer.setSize(w, h, false)
		camera.aspect = w / h
		// Narrow screens pull back to fit the lanes.
		camera.fov = w / h < 1.3 ? 50 : 38
		camera.updateProjectionMatrix()
	}
	const ro = new ResizeObserver(resize)
	ro.observe(host)
	resize()

	const look = new T.Vector3()
	let raf = 0
	let prev = performance.now()
	const frame = (now: number) => {
		raf = requestAnimationFrame(frame)
		const dt = Math.min(0.05, (now - prev) / 1000)
		prev = now
		const time = now / 1000
		let lead = 0
		let tail = 0

		if (playing) {
			const p = playing
			// A photo finish slows to a crawl as the leaders reach the line, with a camera flash.
			let scale = 1
			if (p.photoAt !== null && p.t > p.photoAt - 0.6 && p.slowUntil < 0) {
				p.slowUntil = time + 1.6
				p.flash = 1
			}
			if (p.slowUntil > 0 && time < p.slowUntil) scale = 0.22
			p.t = Math.min(p.trace.duration, p.t + dt * scale)
			const positions = runners.map((_, h) => sample(p.trace, h, p.t))
			runners.forEach((r, h) => gallop(r, positions[h]!, time))
			lead = Math.max(...positions)
			tail = Math.min(...positions)
			// Doors swing open at the off.
			for (const d of doors) d.rotation.y = Math.max(d.rotation.y - dt * 6, -1.6)
			if (lead >= DISTANCE && finishedAt < 0) finishedAt = time
			if (now - lastTick > 100 || p.t >= p.trace.duration) {
				lastTick = now
				p.hooks.tick(p.t, positions)
			}
			if (p.t >= p.trace.duration && !p.doneSent) {
				p.doneSent = true
				p.hooks.done()
			}
			p.flash = Math.max(0, p.flash - dt * 2.5)
			flashEl.style.opacity = String(p.flash * 0.85)
		} else {
			runners.forEach((r) => gallop(r, r.x, time))
		}

		// The camera rides alongside the leaders, holds at the line for the finish, and pulls back as the
		// field strings out.
		const spread = Math.min(26, lead - tail)
		const goal = playing ? Math.min(lead - 3 - spread * 0.3, DISTANCE + 2) : 2
		camX += (goal - camX) * Math.min(1, dt * (playing ? 2.2 : 4))
		const back = 17 + spread * 0.45
		camera.position.set(camX - 4, 6.4 + spread * 0.12, TRACK_W / 2 + back)
		look.set(camX + 5, 1, TRACK_W / 2 - 1)
		camera.lookAt(look)
		flood.position.set(camX + 8, 24, TRACK_W / 2 + 14)
		flood.target.position.set(camX + 4, 0, TRACK_W / 2)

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
			for (const m of owned) m.dispose()
			checkTex.dispose()
			renderer.dispose()
			renderer.domElement.remove()
			flashEl.remove()
		}
	}
}
