/**
 * The 3D layer over a Battleship board, drawn top-down in an oblique projection: x is the column, z the
 * row, one unit per cell. The waterline lines up exactly with the grid, and anything above it is drawn
 * shifted up and to the right in proportion to its height, so every ship shows its sides from deck to
 * waterline. Each ship rolls about its waterline on its own swell: the hull stays on its cells while the
 * deck, bridge and masts swing over it. Hit squares burn, with smoke drifting off downwind.
 */
import type * as THREE from "three"
import { SIZE, shipById, type Placement } from "./game"
import { buildFlames, buildSmoke, type Effect } from "./fire"
import { buildShip, type ShipModel, type ShipStyle } from "./models"
import { SCENE_MARGIN } from "./sceneFrame"
import { createShotFx } from "./shotFx"

/** Where something one unit above the water is drawn, relative to its footprint: cells right and up. */
const LEAN_RIGHT = 0.32
const LEAN_UP = 0.72
const CAMERA_HEIGHT = 20

/** `hits` are the ship's hit squares, counted from the bow; `peek` draws it see-through (the debug reveal). */
export type ShipOnBoard = Readonly<{ p: Placement; sunk: boolean; hits?: ReadonlyArray<number>; peek?: boolean }>
export type GhostShip = Readonly<{ p: Placement; ok: boolean }>
/**
 * The latest shot into this board, for the shell and its splash or explosion. `key` changes with every
 * shot; `incoming` shells fly in from the top right (at your fleet), others from the bottom left.
 */
export type ShotOnBoard = Readonly<{ key: string; r: number; c: number; hit: boolean; sinks: boolean; incoming: boolean }>

type Entry = {
	key: string
	outer: THREE.Group
	model: ShipModel
	phase: number
	style: ShipStyle
	/** Fires by hit square: flames on the deck (riding the roll) and smoke in the open air above. */
	burns: Map<number, { flames: Effect; smoke: Effect }>
	/** When this wreck started going down (null when it was already down when first shown). */
	sinkAt: number | null
}

export function createShipScene(T: typeof THREE, el: HTMLElement) {
	const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = T.PCFShadowMap
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
	renderer.setClearColor(0x000000, 0)
	renderer.domElement.style.width = "100%"
	renderer.domElement.style.height = "100%"
	renderer.domElement.style.display = "block"
	el.appendChild(renderer.domElement)

	const scene = new T.Scene()
	const centre = SIZE / 2
	scene.add(new T.HemisphereLight(0xc9d6ff, 0x1a1640, 1.1))
	// High sun from the top right: decks are lit, and the sides the projection shows (south and west) are
	// in shade, which is what makes their height read. Shadows fall down-left.
	const sun = new T.DirectionalLight(0xffffff, 3.6)
	sun.position.set(centre + 4, 10, centre - 5)
	sun.target.position.set(centre, 0, centre)
	sun.castShadow = true
	sun.shadow.mapSize.set(2048, 2048)
	sun.shadow.bias = -0.002
	sun.shadow.normalBias = 0.03
	sun.shadow.radius = 3
	Object.assign(sun.shadow.camera, {
		left: -9,
		right: 9,
		top: 9,
		bottom: -9,
		near: 1,
		far: 30
	})
	scene.add(sun, sun.target)

	// Only the shadows show on this plane; the board's own cells stay visible through it.
	const shadowPlane = new T.Mesh(
		new T.PlaneGeometry(SIZE + 4, SIZE + 4).rotateX(-Math.PI / 2),
		new T.ShadowMaterial({ color: 0x000010, opacity: 0.55 })
	)
	shadowPlane.position.set(centre, 0.004, centre)
	shadowPlane.receiveShadow = true
	shadowPlane.renderOrder = 3
	scene.add(shadowPlane)

	// Straight down over the middle; the view meets the water exactly at the canvas edges.
	const half = SIZE / 2
	const { top, right, bottom, left } = SCENE_MARGIN
	const camera = new T.OrthographicCamera(-half - left, half + right, half + top, -half - bottom, 1, CAMERA_HEIGHT * 2)
	camera.position.set(centre, CAMERA_HEIGHT, centre)
	camera.up.set(0, 0, -1)
	camera.lookAt(centre, 0, centre)
	// Oblique projection: shear view space by height above the water (view z + CAMERA_HEIGHT), so the
	// waterline stays put and everything above it is drawn up and to the right. Lighting and shadows are
	// still worked out in true 3D.
	// prettier-ignore
	const shear = new T.Matrix4().set(
		1, 0, LEAN_RIGHT, LEAN_RIGHT * CAMERA_HEIGHT,
		0, 1, LEAN_UP, LEAN_UP * CAMERA_HEIGHT,
		0, 0, 1, 0,
		0, 0, 0, 1
	)

	const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
	const entries = new Map<string, Entry>()
	let dirty = true

	const keyOf = (p: Placement, style: ShipStyle) => `${p.id}:${p.r}:${p.c}:${p.o}:${style}`

	const add = (p: Placement, style: ShipStyle): Entry => {
		const length = shipById(p.id).length
		const model = buildShip(T, p.id, length, style)
		const outer = new T.Group()
		// Bow on the placement's first cell: toward the left when horizontal, the top when vertical.
		if (p.o === "h") {
			outer.position.set(p.c + length / 2, 0, p.r + 0.5)
			outer.rotation.y = Math.PI
		} else {
			outer.position.set(p.c + 0.5, 0, p.r + length / 2)
			outer.rotation.y = Math.PI / 2
		}
		outer.add(model.water, model.body)
		scene.add(outer)
		return { key: keyOf(p, style), outer, model, phase: Math.random() * Math.PI * 2, style, burns: new Map(), sinkAt: null }
	}

	const spot = new T.Vector3()

	/** Lights fires on newly hit squares and puts out any that are no longer hit. */
	const syncBurns = (entry: Entry, hits: ReadonlyArray<number>) => {
		for (const [i, burn] of entry.burns) {
			if (!hits.includes(i)) {
				douse(burn)
				entry.burns.delete(i)
			}
		}
		const wreck = entry.style === "sunk"
		const length = shipById(entry.model.id).length
		for (const i of hits) {
			if (entry.burns.has(i)) continue
			const seed = Math.random() * 100
			// Square i's centre along the hull (the bow is at +x), nudged off the centreline a little.
			const x = length / 2 - 0.5 - i
			const z = (((i * 3) % 5) - 2) * 0.035
			const flames = buildFlames(T, wreck ? 1.35 : 1, seed)
			flames.object.position.set(x, entry.model.deck, z)
			entry.model.body.add(flames.object)
			const smoke = buildSmoke(T, wreck, seed)
			entry.outer.updateMatrixWorld(true)
			smoke.object.position.copy(entry.outer.localToWorld(spot.set(x, entry.model.deck + (wreck ? -0.1 : 0), z)))
			scene.add(smoke.object)
			entry.burns.set(i, { flames, smoke })
		}
	}

	const douse = ({ flames, smoke }: { flames: Effect; smoke: Effect }) => {
		flames.object.removeFromParent()
		smoke.object.removeFromParent()
		flames.dispose()
		smoke.dispose()
	}

	const remove = (entry: Entry) => {
		for (const burn of entry.burns.values()) douse(burn)
		entry.burns.clear()
		scene.remove(entry.outer)
		entry.model.dispose()
	}

	const fx = createShotFx(T, scene)
	const clock = () => performance.now() / 1000
	let primed = false
	let shotKey: string | null = null

	const apply = (list: ReadonlyArray<ShipOnBoard>, g: GhostShip | null, shot: ShotOnBoard | null = null) => {
		const wanted = new Map<string, [Placement, ShipStyle, ReadonlyArray<number>]>()
		for (const s of list) {
			const style: ShipStyle = s.sunk ? "sunk" : s.peek ? "ghost-ok" : "afloat"
			wanted.set(keyOf(s.p, style), [s.p, style, s.hits ?? []])
		}
		if (g) {
			const style: ShipStyle = g.ok ? "ghost-ok" : "ghost-bad"
			wanted.set(keyOf(g.p, style), [g.p, style, []])
		}
		for (const [key, entry] of entries) {
			if (!wanted.has(key)) {
				remove(entry)
				entries.delete(key)
			}
		}
		for (const [key, [p, style, hits]] of wanted) {
			let entry = entries.get(key)
			if (!entry) {
				entry = add(p, style)
				// A ship sunk while you watch goes under; one already sunk when the board appears is just there.
				if (style === "sunk" && primed && !reduceMotion.matches) entry.sinkAt = clock()
				entries.set(key, entry)
			}
			syncBurns(entry, hits)
		}
		if (shot && shot.key !== shotKey) {
			if (primed && !reduceMotion.matches) {
				const to = new T.Vector3(shot.c + 0.5, 0.05, shot.r + 0.5)
				const from = shot.incoming ? new T.Vector3(SIZE + 0.4, 0.3, -0.6) : new T.Vector3(-0.3, 0.3, SIZE + 0.3)
				fx.fire(from, to, shot.hit, shot.sinks, clock())
			}
			shotKey = shot.key
		}
		primed = true
		dirty = true
	}

	const roll = (t: number) => Math.sin(t * 1.1) * 0.17 + Math.sin(t * 0.63 + 0.4) * 0.06

	/**
	 * Rolls and pitches each ship about its waterline on its own swell, so the deck and masts swing much
	 * further than the hull. Masts whip a beat behind the roll. Wrecks list hard, settle low and barely move.
	 */
	const sway = (time: number) => {
		const still = reduceMotion.matches
		for (const { model, phase, style, burns, sinkAt } of entries.values()) {
			const t = still ? 0 : time + phase
			const body = model.body
			if (style === "sunk") {
				// Going down: rolls over and dips under before settling as a listing wreck.
				const k = sinkAt === null ? 1 : Math.min(1, (time - sinkAt) / 1.8)
				const ease = 1 - Math.pow(1 - k, 3)
				body.rotation.set(
					(0.55 + Math.sin(t * 0.5) * 0.03) * ease,
					Math.sin(t * 0.3) * 0.02,
					(-0.12 + Math.sin(t * 0.4) * 0.015) * ease - Math.sin(k * Math.PI) * 0.12
				)
				body.position.set(0, -0.1 * ease - Math.sin(k * Math.PI) * 0.18 + Math.sin(t * 0.7) * 0.008, 0)
				for (const m of model.masts) m.rotation.set(0.25 * ease, 0, 0)
			} else {
				body.rotation.x = roll(t)
				body.rotation.z = Math.sin(t * 0.8 + 1) * 0.05
				body.rotation.y = Math.sin(t * 0.4) * 0.03
				body.position.y = Math.sin(t * 1.5) * 0.025
				body.position.z = Math.sin(t * 0.5) * 0.03
				for (const m of model.masts) m.rotation.set((roll(t - 0.35) - roll(t)) * 1.2, 0, Math.sin(t * 0.8 + 0.6) * 0.04)
			}
			for (const beacon of model.beacons) beacon.visible = still || style !== "afloat" || Math.sin(t * 3) > -0.2
			for (const { flames, smoke } of burns.values()) {
				// Flames stand upright however far the deck rolls or lists.
				flames.object.rotation.set(-body.rotation.x, 0, -body.rotation.z)
				flames.update(t)
				smoke.update(t)
			}
		}
	}

	const resize = () => {
		const { width, height } = el.getBoundingClientRect()
		if (width > 0 && height > 0) {
			renderer.setSize(width, height, false)
			camera.updateProjectionMatrix()
			camera.projectionMatrix.multiply(shear)
			camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
		}
		dirty = true
	}
	const observer = new ResizeObserver(resize)
	observer.observe(el)
	resize()

	let raf = 0
	const frame = (now: number) => {
		raf = requestAnimationFrame(frame)
		if (reduceMotion.matches && !dirty) return
		sway(now / 1000)
		fx.update(now / 1000)
		renderer.render(scene, camera)
		dirty = false
	}
	raf = requestAnimationFrame(frame)

	const dispose = () => {
		cancelAnimationFrame(raf)
		observer.disconnect()
		fx.dispose()
		for (const entry of entries.values()) remove(entry)
		entries.clear()
		shadowPlane.geometry.dispose()
		shadowPlane.material.dispose()
		renderer.dispose()
		// Release the WebGL context now; pass-and-play remounts the boards on every handoff.
		renderer.forceContextLoss()
		renderer.domElement.remove()
	}

	return { apply, dispose }
}
