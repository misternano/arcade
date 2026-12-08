/**
 * Brick Breaker in 3D: raised neon bricks (one layer per hit left) that drop in row by row at the start of
 * each level, a paddle that kicks when the ball lands on it, glowing balls, spinning power-ups, and bricks
 * that burst into shards. Drawn over the page's flat board by the shared overlay; it reads the engine
 * straight off every frame, so the page only hands it over once per game.
 */
import type * as THREE from "three"
import { NEON, disposeTree, dropBounce, type Rect, type SceneFactory } from "#lib/three/overlay.ts"
import { BALL_R, BOLT_H, H, PADDLE_H, PADDLE_Y, POWERS, POWER_SIZE, W, type Engine, type PowerKind, type Tone } from "./engine"

export type BricksData = Readonly<{ engine: Engine | null }>

const MAX_BRICKS = 120
const MAX_BALLS = 8
const MAX_POWERS = 8
const MAX_SHARDS = 360
const MAX_BOLTS = 24
const LAYER = 5
const BASE = 4

const TONE: Record<Tone, number> = {
	pink: NEON.pink,
	orange: NEON.orange,
	yellow: NEON.yellow,
	lime: NEON.lime,
	cyan: NEON.cyan,
	blue: NEON.blue,
	violet: NEON.violet,
	red: NEON.red
}
const POWER_TONE: Record<PowerKind, number> = {
	wide: NEON.lime,
	multi: NEON.pink,
	slow: NEON.violet,
	life: NEON.red,
	laser: NEON.orange,
	catch: NEON.cyan,
	fire: NEON.yellow,
	barrier: NEON.blue
}

type Shard = {
	x: number
	y: number
	z: number
	vx: number
	vy: number
	vz: number
	life: number
	size: number
	color: number
	spin: number
}

export const createBricksScene: SceneFactory<BricksData> = (o) => {
	const { T } = o
	// Everything this scene owns hangs off one group, so disposing it frees only that.
	const scene = new T.Group()
	o.scene.add(scene)
	const cube = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const dummy = new T.Object3D()
	const tint = new T.Color()
	const white = new T.Color(0xffffff)

	let engine: Engine | null = null
	let seen = 0
	let board: Rect = { x: 0, z: 0, w: 1, d: 1, cx: 0, cz: 0 }
	let s = 1
	let levelAt = -10
	let kick = 0
	/** The scene's own clock (keeps running while the game is paused or waiting for a coin). */
	let clock = 0
	const shards: Shard[] = []

	const measure = () => {
		if (o.anchor) board = o.rectOf(o.anchor)
		s = board.w / W
	}

	// ---------- bricks ----------
	const brickMaterial = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1, flatShading: true })
	const bricks = new T.InstancedMesh(cube, brickMaterial, MAX_BRICKS)
	bricks.castShadow = true
	bricks.frustumCulled = false
	for (let i = 0; i < MAX_BRICKS; i++) bricks.setColorAt(i, white)
	bricks.count = 0
	scene.add(bricks)

	// ---------- walls ----------
	const wallMaterial = new T.MeshStandardMaterial({ color: NEON.violet, emissive: 0x2a1f66, roughness: 0.5 })
	const walls = [0, 1, 2].map(() => {
		const m = new T.Mesh(cube, wallMaterial)
		m.castShadow = true
		scene.add(m)
		return m
	})

	// ---------- paddle ----------
	const paddleMaterial = new T.MeshStandardMaterial({ color: NEON.cyan, emissive: 0x0a5a66, roughness: 0.3, flatShading: true })
	const paddle = new T.Mesh(cube, paddleMaterial)
	paddle.castShadow = true
	scene.add(paddle)
	const capMaterial = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x3ee8ff, emissiveIntensity: 0.6, roughness: 0.3 })
	const caps = [-1, 1].map((side) => {
		const cap = new T.Mesh(cube, capMaterial)
		cap.userData.side = side
		scene.add(cap)
		return cap
	})

	// ---------- balls ----------
	const ballGeometry = new T.SphereGeometry(1, 16, 12)
	const ballMaterial = new T.MeshStandardMaterial({ color: 0xfff6c8, emissive: NEON.yellow, emissiveIntensity: 0.7, roughness: 0.2 })
	const balls = Array.from({ length: MAX_BALLS }, () => {
		const m = new T.Mesh(ballGeometry, ballMaterial)
		m.castShadow = true
		m.visible = false
		scene.add(m)
		return m
	})

	// ---------- power-ups ----------
	// Each capsule wears its letter, so you can tell what's falling.
	const powerMaterials = new Map<PowerKind, THREE.MeshStandardMaterial>()
	const powerTextures: THREE.Texture[] = []
	const letterTexture = (kind: PowerKind) => {
		const c = document.createElement("canvas")
		c.width = 128
		c.height = 64
		const ctx = c.getContext("2d")
		if (!ctx) return null
		ctx.fillStyle = `#${POWER_TONE[kind].toString(16).padStart(6, "0")}`
		ctx.fillRect(0, 0, 128, 64)
		ctx.fillStyle = "#0b0a1f"
		ctx.font = "bold 50px monospace"
		ctx.textAlign = "center"
		ctx.textBaseline = "middle"
		ctx.fillText(POWERS[kind].letter, 64, 36)
		const tex = new T.CanvasTexture(c)
		tex.colorSpace = T.SRGBColorSpace
		powerTextures.push(tex)
		return tex
	}
	const powerMaterial = (kind: PowerKind) => {
		let m = powerMaterials.get(kind)
		if (!m) {
			const map = letterTexture(kind)
			m = new T.MeshStandardMaterial({
				color: map ? 0xffffff : POWER_TONE[kind],
				map,
				emissive: 0xffffff,
				emissiveMap: map,
				emissiveIntensity: map ? 0.45 : 0,
				roughness: 0.3
			})
			powerMaterials.set(kind, m)
		}
		return m
	}

	// ---------- lasers, the barrier, the fireball ----------
	const boltMaterial = new T.MeshStandardMaterial({ color: 0xffd7b0, emissive: NEON.orange, emissiveIntensity: 1.2 })
	const bolts = Array.from({ length: MAX_BOLTS }, () => {
		const m = new T.Mesh(cube, boltMaterial)
		m.visible = false
		scene.add(m)
		return m
	})
	const gunMaterial = new T.MeshStandardMaterial({ color: NEON.orange, emissive: 0x6a2a00, roughness: 0.4 })
	const guns = [-1, 1].map((side) => {
		const m = new T.Mesh(cube, gunMaterial)
		m.userData.side = side
		m.visible = false
		scene.add(m)
		return m
	})
	const barrierMaterial = new T.MeshStandardMaterial({ color: NEON.blue, emissive: NEON.blue, emissiveIntensity: 0.8, transparent: true, opacity: 0.75 })
	const barrier = new T.Mesh(cube, barrierMaterial)
	barrier.visible = false
	scene.add(barrier)
	const fireMaterial = new T.MeshStandardMaterial({ color: 0xffd0a0, emissive: NEON.orange, emissiveIntensity: 1.1, roughness: 0.2 })
	const powers = Array.from({ length: MAX_POWERS }, () => {
		const m = new T.Mesh(cube, powerMaterial("wide"))
		m.castShadow = true
		m.visible = false
		scene.add(m)
		return m
	})

	// ---------- shards ----------
	const shardMaterial = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, flatShading: true })
	const shardMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), shardMaterial, MAX_SHARDS)
	shardMesh.castShadow = true
	shardMesh.frustumCulled = false
	for (let i = 0; i < MAX_SHARDS; i++) shardMesh.setColorAt(i, white)
	shardMesh.count = 0
	scene.add(shardMesh)

	const burst = (x: number, y: number, w: number, h: number, color: number, count: number) => {
		for (let i = 0; i < count; i++) {
			if (shards.length >= MAX_SHARDS) shards.shift()
			const a = Math.random() * Math.PI * 2
			const v = 60 + Math.random() * 140
			shards.push({
				x: x + (Math.random() - 0.5) * w,
				z: y + (Math.random() - 0.5) * h,
				y: 6 + Math.random() * 10,
				vx: Math.cos(a) * v,
				vz: Math.sin(a) * v * 0.7,
				vy: 140 + Math.random() * 180,
				life: 0.7 + Math.random() * 0.5,
				size: 3 + Math.random() * 5,
				color,
				spin: Math.random() * 10
			})
		}
	}

	// Engine units to the floor: x right, z down, both scaled to the board.
	const fx = (x: number) => board.x + x * s
	const fz = (y: number) => board.z + y * s

	const readEvents = (e: Engine) => {
		for (const ev of e.events) {
			if (ev.seq <= seen) continue
			seen = ev.seq
			if (o.still) continue
			if (ev.type === "break")
				burst(ev.brick.x + ev.brick.w / 2, ev.brick.y + ev.brick.h / 2, ev.brick.w, ev.brick.h, TONE[ev.brick.tone], 10)
			else if (ev.type === "hit") burst(ev.brick.x + ev.brick.w / 2, ev.brick.y + ev.brick.h / 2, ev.brick.w, ev.brick.h, 0xffffff, 3)
			else if (ev.type === "paddle") kick = 1
			else if (ev.type === "level") levelAt = clock
			else if (ev.type === "life-lost") burst(e.paddle.x, PADDLE_Y, e.paddle.w, PADDLE_H, NEON.red, 14)
		}
	}

	const place = (e: Engine, dt: number) => {
		// Walls round the field, just outside it.
		const t = 6
		const wallH = 10 * s
		walls[0]!.position.set(fx(-t / 2), 0, fz(H / 2))
		walls[0]!.scale.set(t * s, wallH, H * s)
		walls[1]!.position.set(fx(W + t / 2), 0, fz(H / 2))
		walls[1]!.scale.set(t * s, wallH, H * s)
		walls[2]!.position.set(fx(W / 2), 0, fz(-t / 2))
		walls[2]!.scale.set((W + t * 2) * s, wallH, t * s)

		// Bricks, dropping in row by row when a level starts.
		let n = 0
		for (const b of e.bricks) {
			if (!b.alive || n >= MAX_BRICKS) continue
			const delay = (b.y - 70) / 400 + (b.x / W) * 0.08
			const drop = o.still ? 0 : dropBounce((clock - levelAt - delay) / 0.55)
			const height = (BASE + LAYER * b.hits) * s
			dummy.position.set(fx(b.x + b.w / 2), drop * 90 * s, fz(b.y + b.h / 2))
			dummy.rotation.set(0, 0, 0)
			dummy.scale.set((b.w - 1) * s, height, (b.h - 1) * s)
			dummy.updateMatrix()
			bricks.setMatrixAt(n, dummy.matrix)
			tint.setHex(TONE[b.tone])
			// Tougher bricks look darker until they are worn down; a hit flashes white.
			if (b.hits > 1) tint.multiplyScalar(1 - (b.hits - 1) * 0.16)
			const flash = e.time - b.hitAt
			if (b.hitAt >= 0 && flash < 0.14) tint.lerp(white, 1 - flash / 0.14)
			bricks.setColorAt(n, tint)
			n++
		}
		bricks.count = n
		bricks.instanceMatrix.needsUpdate = true
		if (bricks.instanceColor) bricks.instanceColor.needsUpdate = true

		// Paddle, with a kick when the ball lands.
		kick = Math.max(0, kick - dt * 6)
		const pw = e.paddle.w * s
		const ph = (9 + kick * 7) * s
		paddle.position.set(fx(e.paddle.x), 0, fz(PADDLE_Y + PADDLE_H / 2))
		paddle.scale.set(pw - 10 * s, ph, PADDLE_H * s)
		for (const cap of caps) {
			cap.position.set(fx(e.paddle.x) + (cap.userData.side * (pw - 5 * s)) / 2, 0, fz(PADDLE_Y + PADDLE_H / 2))
			cap.scale.set(5 * s, ph + 2 * s, PADDLE_H * s)
		}

		// Balls float a little above the floor so their shadows read.
		const fire = e.time < e.fireUntil
		balls.forEach((m, i) => {
			const b = e.balls[i]
			m.visible = !!b
			if (!b) return
			m.material = fire ? fireMaterial : ballMaterial
			m.scale.setScalar(BALL_R * s * (fire ? 1.15 + Math.sin(clock * 20 + i) * 0.08 : 1))
			m.position.set(fx(b.x), BALL_R * s * 1.5, fz(b.y))
		})

		// Lasers: little cannons on the paddle while they last, and the bolts they fire.
		const armed = e.time < e.laserUntil
		for (const g of guns) {
			g.visible = armed
			g.position.set(fx(e.paddle.x) + (g.userData.side * (pw / 2 - 6 * s)), ph, fz(PADDLE_Y + PADDLE_H / 2))
			g.scale.set(4 * s, 6 * s, 4 * s)
		}
		bolts.forEach((m, i) => {
			const b = e.bolts[i]
			m.visible = !!b
			if (!b) return
			m.position.set(fx(b.x), 6 * s, fz(b.y + BOLT_H / 2))
			m.scale.set(3 * s, 3 * s, BOLT_H * s)
		})
		barrier.visible = e.barrier
		if (e.barrier) {
			barrier.position.set(fx(W / 2), 0, fz(H - 3))
			barrier.scale.set(W * s, (3 + Math.sin(clock * 5) * 1) * s, 3 * s)
		}

		powers.forEach((m, i) => {
			const p = e.powers[i]
			m.visible = !!p
			if (!p) return
			m.material = powerMaterial(p.kind)
			m.position.set(fx(p.x), 4 * s + Math.sin(e.time * 6 + p.id) * 2 * s, fz(p.y))
			// A gentle sway rather than a spin, so the letter on top stays readable.
			m.rotation.set(0, Math.sin(e.time * 4 + p.id) * 0.35, 0)
			m.scale.set(POWER_SIZE.w * s, POWER_SIZE.h * s * 0.8, POWER_SIZE.h * s * 1.1)
		})

		// Shards fly up and out, fall, and shrink away.
		let k = 0
		for (let i = shards.length - 1; i >= 0; i--) {
			const sh = shards[i]!
			sh.life -= dt
			if (sh.life <= 0) {
				shards.splice(i, 1)
				continue
			}
			sh.vy -= 700 * dt
			sh.x += sh.vx * dt
			sh.z += sh.vz * dt
			sh.y = Math.max(0, sh.y + sh.vy * dt)
			if (sh.y === 0) {
				sh.vy = Math.abs(sh.vy) * 0.3
				sh.vx *= 0.6
				sh.vz *= 0.6
			}
			const size = sh.size * s * Math.min(1, sh.life * 2.5)
			dummy.position.set(fx(sh.x), sh.y * s, fz(sh.z))
			dummy.rotation.set(sh.spin * sh.life, sh.spin * 0.7 * sh.life, 0)
			dummy.scale.setScalar(size)
			dummy.updateMatrix()
			shardMesh.setMatrixAt(k, dummy.matrix)
			shardMesh.setColorAt(k, tint.setHex(sh.color))
			k++
		}
		shardMesh.count = k
		shardMesh.instanceMatrix.needsUpdate = true
		if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true
	}

	const hideAll = () => {
		bricks.count = 0
		shardMesh.count = 0
		paddle.visible = false
		for (const m of [...caps, ...walls, ...balls, ...powers, ...bolts, ...guns, barrier]) m.visible = false
	}
	hideAll()

	measure()

	return {
		update: (data) => {
			if (data.engine !== engine) {
				engine = data.engine
				seen = 0
				shards.length = 0
				levelAt = clock
			}
			measure()
			if (!engine) hideAll()
			else {
				paddle.visible = true
				for (const m of [...caps, ...walls]) m.visible = true
			}
		},
		relayout: measure,
		frame: (time, dt) => {
			clock = time
			if (!engine) return false
			readEvents(engine)
			place(engine, dt)
			return true
		},
		dispose: () => {
			disposeTree(scene)
			for (const m of powerMaterials.values()) m.dispose()
			for (const t of powerTextures) t.dispose()
			fireMaterial.dispose()
			ballMaterial.dispose()
		}
	}
}
