/**
 * The 3D layer over a Battleship board: an orthographic camera looking straight down at the 10 × 10
 * sea (x is the column, z the row, one unit per cell), with each ship swaying on its own slow swell.
 */
import type * as THREE from "three"
import { SIZE, shipById, type Placement } from "./game"
import { buildShip, type ShipModel, type ShipStyle } from "./models"

export type ShipOnBoard = Readonly<{ p: Placement; sunk: boolean }>
export type GhostShip = Readonly<{ p: Placement; ok: boolean }>

type Entry = { key: string; outer: THREE.Group; model: ShipModel; phase: number; style: ShipStyle }

export function createShipScene(T: typeof THREE, el: HTMLElement) {
	const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
	renderer.setClearColor(0x000000, 0)
	renderer.domElement.style.width = "100%"
	renderer.domElement.style.height = "100%"
	renderer.domElement.style.display = "block"
	el.appendChild(renderer.domElement)

	const scene = new T.Scene()
	scene.add(new T.HemisphereLight(0xc9d6ff, 0x1a1640, 2.2))
	const sun = new T.DirectionalLight(0xffffff, 2.4)
	sun.position.set(-4, 10, -3)
	scene.add(sun)

	// Straight down at the 10 × 10 board: x is the column, z the row, one unit per cell.
	const camera = new T.OrthographicCamera(0, SIZE, 0, -SIZE, 0.1, 40)
	camera.position.set(0, 20, 0)
	camera.up.set(0, 0, -1)
	camera.lookAt(0, 0, 0)
	camera.left = 0
	camera.right = SIZE
	camera.top = 0
	camera.bottom = -SIZE
	camera.updateProjectionMatrix()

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
		outer.add(model.wake, model.body)
		scene.add(outer)
		return { key: keyOf(p, style), outer, model, phase: Math.random() * Math.PI * 2, style }
	}

	const remove = (entry: Entry) => {
		scene.remove(entry.outer)
		entry.model.dispose()
	}

	const apply = (list: ReadonlyArray<ShipOnBoard>, g: GhostShip | null) => {
		const wanted = new Map<string, [Placement, ShipStyle]>()
		for (const s of list) {
			const style: ShipStyle = s.sunk ? "sunk" : "afloat"
			wanted.set(keyOf(s.p, style), [s.p, style])
		}
		if (g) {
			const style: ShipStyle = g.ok ? "ghost-ok" : "ghost-bad"
			wanted.set(keyOf(g.p, style), [g.p, style])
		}
		for (const [key, entry] of entries) {
			if (!wanted.has(key)) {
				remove(entry)
				entries.delete(key)
			}
		}
		for (const [key, [p, style]] of wanted) if (!entries.has(key)) entries.set(key, add(p, style))
		dirty = true
	}

	/** Rolls, pitches and bobs each ship on its own slow swell; wrecks list hard and barely move. */
	const sway = (time: number) => {
		const still = reduceMotion.matches
		for (const { model, phase, style } of entries.values()) {
			const t = still ? 0 : time + phase
			const body = model.body
			if (style === "sunk") {
				body.rotation.set(0.32 + Math.sin(t * 0.6) * 0.015, Math.sin(t * 0.3) * 0.01, -0.05)
				body.position.set(0, -0.07, 0.03)
			} else {
				body.rotation.x = Math.sin(t * 1.3) * 0.11 + Math.sin(t * 0.7) * 0.04
				body.rotation.z = Math.sin(t * 0.9 + 1) * 0.035
				body.rotation.y = Math.sin(t * 0.45) * 0.03
				body.position.y = Math.sin(t * 1.6) * 0.02
				body.position.z = Math.sin(t * 0.5) * 0.04
				body.position.x = Math.sin(t * 0.35) * 0.03
			}
			for (const beacon of model.beacons) beacon.visible = still || style !== "afloat" || Math.sin(t * 3) > -0.2
		}
	}

	const resize = () => {
		const { width, height } = el.getBoundingClientRect()
		if (width > 0 && height > 0) renderer.setSize(width, height, false)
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
		renderer.render(scene, camera)
		dirty = false
	}
	raf = requestAnimationFrame(frame)

	const dispose = () => {
		cancelAnimationFrame(raf)
		observer.disconnect()
		for (const entry of entries.values()) remove(entry)
		entries.clear()
		renderer.dispose()
		// Release the WebGL context now; pass-and-play remounts the boards on every handoff.
		renderer.forceContextLoss()
		renderer.domElement.remove()
	}

	return { apply, dispose }
}
