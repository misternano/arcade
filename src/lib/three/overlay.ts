/**
 * A transparent 3D layer drawn over a game's own board, in the same top-down oblique view as Battleship.
 *
 * Units are CSS pixels of the host element: x runs right from its left edge, z runs down from its top edge,
 * and y is height above the board. The floor (y = 0) lines up exactly with the page below, so a scene can
 * place objects on the board's real cells by measuring them (`rectOf`). Anything above the floor is drawn
 * up and to the right in proportion to its height. three.js is passed in so pages can load it lazily.
 */
import type * as THREE from "three"

export type Three = typeof THREE

/** Where something 1px above the floor is drawn, relative to its footprint: px right and up. */
export const LEAN_RIGHT = 0.32
export const LEAN_UP = 0.72
const CAMERA_HEIGHT = 2000

export type Rect = Readonly<{ x: number; z: number; w: number; d: number; cx: number; cz: number }>

export type Overlay = {
	T: Three
	scene: THREE.Scene
	/** The element the scene measures cells in (the board), if any. */
	anchor: HTMLElement | null
	/** True while the visitor prefers reduced motion: scenes should jump straight to their final poses. */
	readonly still: boolean
	readonly width: number
	readonly height: number
	/** An element's box on the floor, in this layer's units. */
	rectOf(el: Element): Rect
	/** Ask for a redraw (needed after changes made outside `frame`). */
	invalidate(): void
	/** Seconds since the layer started, the clock `frame` gets. */
	now(): number
}

export type SceneHandle<D> = {
	/** Draws through this camera instead of the oblique one above. The scene keeps it in shape (`relayout`). */
	camera?: THREE.Camera
	update(data: D): void
	/** Called after the layer is resized: re-measure the board. */
	relayout?(): void
	/** Called every animation frame; return true while something is still moving. */
	frame?(time: number, dt: number): boolean
	dispose?(): void
}

export type SceneFactory<D> = (o: Overlay) => SceneHandle<D>

export type OverlayOptions = Readonly<{
	shadows?: boolean
	/** False for a scene with a floor of its own: nothing else then catches the shadows. */
	ground?: boolean
}>

export function createOverlay<D>(
	T: Three,
	host: HTMLElement,
	anchor: HTMLElement | null,
	factory: SceneFactory<D>,
	options: OverlayOptions = {}
) {
	const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
	renderer.setClearColor(0x000000, 0)
	renderer.shadowMap.enabled = options.shadows ?? true
	renderer.shadowMap.type = T.PCFShadowMap
	// Only costs anything in scenes whose materials have clipping planes.
	renderer.localClippingEnabled = true
	Object.assign(renderer.domElement.style, { width: "100%", height: "100%", display: "block" })
	host.appendChild(renderer.domElement)

	const scene = new T.Scene()
	scene.add(new T.HemisphereLight(0xc9d6ff, 0x1a1640, 1.15))
	// High sun from the top right: tops are lit, and the sides the view shows (south and west) are shaded.
	const sun = new T.DirectionalLight(0xffffff, 3.4)
	sun.castShadow = renderer.shadowMap.enabled
	sun.shadow.mapSize.set(2048, 2048)
	sun.shadow.bias = -0.0015
	sun.shadow.normalBias = 1
	scene.add(sun, sun.target)

	const shadowMaterial = new T.ShadowMaterial({ color: 0x000010, opacity: 0.5 })
	const shadowPlane = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial)
	shadowPlane.receiveShadow = true
	shadowPlane.renderOrder = 3
	shadowPlane.position.y = 0.2
	if (renderer.shadowMap.enabled && options.ground !== false) scene.add(shadowPlane)

	const camera = new T.OrthographicCamera(0, 1, 0, -1, 1, CAMERA_HEIGHT * 2)
	camera.position.set(0, CAMERA_HEIGHT, 0)
	camera.up.set(0, 0, -1)
	camera.lookAt(0, 0, 0)
	// Oblique projection: shear view space by height above the floor (view z + CAMERA_HEIGHT).
	// prettier-ignore
	const shear = new T.Matrix4().set(
		1, 0, LEAN_RIGHT, LEAN_RIGHT * CAMERA_HEIGHT,
		0, 1, LEAN_UP, LEAN_UP * CAMERA_HEIGHT,
		0, 0, 1, 0,
		0, 0, 0, 1
	)

	const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
	const start = performance.now()
	let width = 1
	let height = 1
	let dirty = true

	const overlay: Overlay = {
		T,
		scene,
		anchor,
		get still() {
			return reduceMotion.matches
		},
		get width() {
			return width
		},
		get height() {
			return height
		},
		rectOf: (el) => {
			const h = host.getBoundingClientRect()
			const r = el.getBoundingClientRect()
			const x = r.left - h.left
			const z = r.top - h.top
			return { x, z, w: r.width, d: r.height, cx: x + r.width / 2, cz: z + r.height / 2 }
		},
		invalidate: () => {
			dirty = true
		},
		now: () => (performance.now() - start) / 1000
	}

	const handle = factory(overlay)

	const resize = () => {
		const r = host.getBoundingClientRect()
		if (r.width < 1 || r.height < 1) return
		width = r.width
		height = r.height
		renderer.setSize(width, height, false)
		Object.assign(camera, { left: 0, right: width, top: 0, bottom: -height })
		camera.updateProjectionMatrix()
		camera.projectionMatrix.multiply(shear)
		camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
		// The sun keeps its direction; its shadow box covers the whole layer.
		const reach = Math.max(width, height)
		sun.target.position.set(width / 2, 0, height / 2)
		sun.position.set(width / 2 + reach * 0.4, reach, height / 2 - reach * 0.5)
		Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 3 })
		sun.shadow.camera.updateProjectionMatrix()
		shadowPlane.scale.set(width * 1.5, 1, height * 1.5)
		shadowPlane.position.set(width / 2, 0.2, height / 2)
		handle.relayout?.()
		dirty = true
	}
	const observer = new ResizeObserver(resize)
	observer.observe(host)
	if (anchor) observer.observe(anchor)
	resize()

	let raf = 0
	let last = 0
	const frame = (ms: number) => {
		raf = requestAnimationFrame(frame)
		const time = (ms - start) / 1000
		const dt = Math.min(0.05, Math.max(0, time - last))
		last = time
		const moving = handle.frame?.(time, dt) ?? false
		if (!moving && !dirty) return
		renderer.render(scene, handle.camera ?? camera)
		dirty = false
	}
	raf = requestAnimationFrame(frame)

	return {
		update: (data: D) => {
			handle.update(data)
			dirty = true
		},
		dispose: () => {
			cancelAnimationFrame(raf)
			observer.disconnect()
			handle.dispose?.()
			shadowPlane.geometry.dispose()
			shadowMaterial.dispose()
			renderer.dispose()
			renderer.forceContextLoss()
			renderer.domElement.remove()
		}
	}
}

/** Frees every geometry and material under `root`. */
export const disposeTree = (root: THREE.Object3D) => {
	root.traverse((node) => {
		const mesh = node as THREE.Mesh
		mesh.geometry?.dispose()
		const material = mesh.material as THREE.Material | THREE.Material[] | undefined
		if (Array.isArray(material)) material.forEach((m) => m.dispose())
		else material?.dispose()
	})
}

/** Eases 0 → 1 with a small overshoot, for things dropping or popping into place. */
export const easeOutBack = (t: number) => {
	const k = 1.70158
	const x = Math.min(1, Math.max(0, t)) - 1
	return 1 + (k + 1) * x * x * x + k * x * x
}

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)

/** A bounce landing: falls 1 → 0 with two decaying hops. */
export const dropBounce = (t: number) => {
	const x = Math.min(1, Math.max(0, t))
	if (x < 0.55) return 1 - (x / 0.55) ** 2
	if (x < 0.8) return Math.sin(((x - 0.55) / 0.25) * Math.PI) * 0.14
	return Math.sin(((x - 0.8) / 0.2) * Math.PI) * 0.04
}

/** The arcade's theme colours (see app.css), for scenes. */
export const NEON = {
	ink: 0x0b0916,
	panel: 0x17132f,
	line: 0x3b3373,
	phosphor: 0xeeeaff,
	pink: 0xff4fa8,
	cyan: 0x3ee8ff,
	yellow: 0xffd43b,
	lime: 0x8cff5a,
	orange: 0xff8a3d,
	violet: 0xa98bff,
	red: 0xff4d5e,
	blue: 0x4f8dff
} as const
