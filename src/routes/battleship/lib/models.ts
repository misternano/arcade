/**
 * Low-poly ship models for the battle boards, built in code: neon vector edges over flat-shaded steel.
 *
 * One world unit is one board cell. A model lies along +x with its bow at +x, centred on the origin,
 * with the waterline at y = 0. three.js is passed in so the battleship page can load it lazily.
 */
import type * as THREE from "three"
import type { ShipId } from "./game"

type Three = typeof THREE

export type ShipStyle = "afloat" | "sunk" | "ghost-ok" | "ghost-bad"

export type ShipModel = {
	/** Sways with the water. */
	body: THREE.Group
	/** Wake on the water's surface; stays put while the body sways. */
	wake: THREE.Object3D
	/** Mast-top lights, blinked by the renderer. */
	beacons: THREE.Mesh[]
	dispose(): void
}

const PALETTES: Record<ShipStyle, { hull: number; deck: number; detail: number; edge: number; glow: number; wake: number }> = {
	afloat: { hull: 0x4a5aa8, deck: 0x2f3a7c, detail: 0x7286d8, edge: 0x4f8dff, glow: 0x3ee8ff, wake: 0x3ee8ff },
	sunk: { hull: 0x5a2030, deck: 0x3a1420, detail: 0x7a2c40, edge: 0xff4d5e, glow: 0xff8a3d, wake: 0xff4d5e },
	"ghost-ok": { hull: 0x4a5aa8, deck: 0x2f3a7c, detail: 0x7286d8, edge: 0xffd43b, glow: 0xffd43b, wake: 0xffd43b },
	"ghost-bad": { hull: 0x3d1622, deck: 0x2a0e17, detail: 0x56202f, edge: 0xff4d5e, glow: 0xff4d5e, wake: 0xff4d5e }
}

export function buildShip(T: Three, id: ShipId, length: number, style: ShipStyle): ShipModel {
	const palette = PALETTES[style]
	const ghost = style === "ghost-ok" || style === "ghost-bad"
	const disposables: Array<{ dispose(): void }> = []
	const keep = <D extends { dispose(): void }>(d: D) => (disposables.push(d), d)

	const surface = (color: number) =>
		keep(
			new T.MeshStandardMaterial({
				color,
				flatShading: true,
				metalness: 0.25,
				roughness: 0.65,
				transparent: ghost,
				opacity: ghost ? 0.5 : 1,
				depthWrite: !ghost
			})
		)
	const hullMat = surface(palette.hull)
	const deckMat = surface(palette.deck)
	const detailMat = surface(palette.detail)
	const glowMat = keep(new T.MeshBasicMaterial({ color: palette.glow, transparent: ghost, opacity: ghost ? 0.6 : 1 }))
	const beaconMat = keep(new T.MeshBasicMaterial({ color: style === "afloat" ? 0xff4d5e : palette.glow }))
	const edgeMat = keep(new T.LineBasicMaterial({ color: palette.edge, transparent: true, opacity: ghost ? 0.9 : 0.85 }))

	const body = new T.Group()
	const beacons: THREE.Mesh[] = []

	/** Adds a mesh at (x, y, z) with neon outlines along its hard edges. */
	const part = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], x: number, y: number, z: number, outline = true) => {
		keep(geometry)
		const mesh = new T.Mesh(geometry, material)
		mesh.position.set(x, y, z)
		if (outline) mesh.add(new T.LineSegments(keep(new T.EdgesGeometry(geometry, 28)), edgeMat))
		body.add(mesh)
		return mesh
	}
	const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number, outline = true) =>
		part(new T.BoxGeometry(w, h, d), material, x, y + h / 2, z, outline)
	const cylinder = (r: number, h: number, material: THREE.Material, x: number, y: number, z: number, segments = 10) =>
		part(new T.CylinderGeometry(r, r, h, segments), material, x, y + h / 2, z)

	const half = length / 2
	const bowX = half - 0.06
	const sternX = -half + 0.1

	/** A pointed-bow hull outline in the (x, z) plane, half-width `w`. */
	const hullShape = (w: number, scale = 1) => {
		const s = new T.Shape()
		const b = bowX * scale
		const st = sternX * scale
		const ww = w * scale
		const shoulder = b - Math.min(0.85, length * 0.32)
		s.moveTo(st, -ww * 0.82)
		s.quadraticCurveTo(st, -ww, st + 0.12, -ww)
		s.lineTo(shoulder, -ww)
		s.quadraticCurveTo(b - 0.12, -ww * 0.88, b, 0)
		s.quadraticCurveTo(b - 0.12, ww * 0.88, shoulder, ww)
		s.lineTo(st + 0.12, ww)
		s.quadraticCurveTo(st, ww, st, ww * 0.82)
		s.closePath()
		return s
	}

	/** Extruded hull from 0.06 below the waterline up to deck height `h`; deck faces get the deck colour. */
	const hull = (w: number, h: number) => {
		const geometry = new T.ExtrudeGeometry(hullShape(w), {
			depth: h + 0.06,
			bevelEnabled: true,
			bevelThickness: 0.02,
			bevelSize: 0.02,
			bevelSegments: 1,
			curveSegments: 8
		})
		geometry.rotateX(-Math.PI / 2)
		part(geometry, [deckMat, hullMat], 0, -0.06, 0)
	}

	/** A gun turret at `x`, barrels pointing toward the bow (dir 1) or stern (dir -1). */
	const turret = (x: number, deck: number, dir: 1 | -1, r = 0.11, barrels = 2) => {
		cylinder(r, 0.07, detailMat, x, deck, 0)
		for (let i = 0; i < barrels; i++) {
			const z = barrels === 1 ? 0 : (i - 0.5) * 0.07
			box(0.26, 0.025, 0.028, detailMat, x + dir * (r + 0.1), deck + 0.03, z)
		}
	}

	const funnel = (x: number, deck: number, r = 0.075, h = 0.2) => {
		cylinder(r, h, detailMat, x, deck, 0)
		part(new T.CylinderGeometry(r * 0.6, r * 0.6, 0.012, 10), deckMat, x, deck + h + 0.006, 0, false)
	}

	const mast = (x: number, deck: number, z = 0, h = 0.28) => {
		part(new T.CylinderGeometry(0.012, 0.018, h, 5), detailMat, x, deck + h / 2, z, false)
		const beacon = part(new T.SphereGeometry(0.03, 6, 4), beaconMat, x, deck + h, z, false)
		beacons.push(beacon)
	}

	/** Lit bridge windows: a thin glowing band around a superstructure block. */
	const windows = (w: number, d: number, x: number, y: number, z = 0) =>
		box(w + 0.006, 0.022, d + 0.006, glowMat, x, y, z, false)

	switch (id) {
		case "carrier": {
			const deck = 0.12
			hull(0.27, deck)
			// Flight deck overhangs the hull, with a dashed centreline and a few parked jets.
			box(length - 0.4, 0.035, 0.68, deckMat, -0.08, deck, 0)
			for (let x = -half + 0.45; x < half - 0.6; x += 0.34) box(0.16, 0.004, 0.025, glowMat, x, deck + 0.035, -0.04, false)
			box(0.52, 0.16, 0.15, hullMat, 0.45, deck + 0.035, 0.25)
			windows(0.52, 0.15, 0.45, deck + 0.16, 0.25)
			mast(0.5, deck + 0.195, 0.25, 0.22)
			for (const [x, z] of [[-1.55, 0.17], [-1.15, 0.17], [1.25, -0.18], [-0.55, -0.2]] as const) {
				const jet = new T.Shape()
				jet.moveTo(0.13, 0)
				jet.lineTo(-0.09, 0.09)
				jet.lineTo(-0.05, 0)
				jet.lineTo(-0.09, -0.09)
				jet.closePath()
				const geometry = new T.ExtrudeGeometry(jet, { depth: 0.02, bevelEnabled: false })
				geometry.rotateX(-Math.PI / 2)
				part(geometry, detailMat, x, deck + 0.035, z)
			}
			break
		}
		case "battleship": {
			const deck = 0.11
			hull(0.27, deck)
			turret(1.12, deck, 1)
			turret(0.74, deck + 0.03, 1)
			box(0.05, 0.03, 0.2, deckMat, 0.74, deck, 0)
			turret(-1.12, deck, -1)
			box(0.95, 0.09, 0.34, hullMat, 0, deck, 0)
			box(0.5, 0.1, 0.24, detailMat, 0.16, deck + 0.09, 0)
			windows(0.5, 0.24, 0.16, deck + 0.13)
			funnel(-0.3, deck + 0.09)
			mast(0.28, deck + 0.19)
			break
		}
		case "cruiser": {
			const deck = 0.1
			hull(0.25, deck)
			turret(0.88, deck, 1, 0.1)
			turret(-0.86, deck, -1, 0.1)
			box(0.66, 0.08, 0.3, hullMat, 0.02, deck, 0)
			box(0.3, 0.09, 0.2, detailMat, 0.2, deck + 0.08, 0)
			windows(0.3, 0.2, 0.2, deck + 0.145)
			funnel(-0.22, deck + 0.08, 0.065, 0.16)
			mast(0.3, deck + 0.17, 0, 0.22)
			break
		}
		case "submarine": {
			// A long, low capsule riding mostly under the surface.
			const geometry = new T.CapsuleGeometry(0.17, length - 0.62, 6, 14)
			geometry.rotateZ(Math.PI / 2)
			geometry.scale(1, 0.55, 1)
			part(geometry, hullMat, 0.02, 0.02, 0)
			box(0.42, 0.17, 0.12, detailMat, 0.38, 0.06, 0)
			box(0.07, 0.014, 0.36, detailMat, 0.44, 0.17, 0)
			windows(0.2, 0.12, 0.42, 0.2)
			box(0.2, 0.014, 0.38, detailMat, -half + 0.3, 0.04, 0)
			box(0.2, 0.13, 0.02, detailMat, -half + 0.3, 0.04, 0)
			break
		}
		case "destroyer": {
			const deck = 0.09
			hull(0.22, deck)
			turret(0.5, deck, 1, 0.085, 1)
			box(0.36, 0.1, 0.22, hullMat, 0.02, deck, 0)
			windows(0.36, 0.22, 0.02, deck + 0.075)
			funnel(-0.28, deck, 0.055, 0.15)
			box(0.16, 0.05, 0.18, detailMat, -0.66, deck, 0)
			mast(0.1, deck + 0.1, 0, 0.2)
			break
		}
	}

	// Wake: a soft halo of the hull's outline on the water around the ship.
	const wakeMat = keep(
		new T.MeshBasicMaterial({ color: palette.wake, transparent: true, opacity: style === "sunk" ? 0.14 : 0.12, depthWrite: false })
	)
	const wakeGeometry = keep(new T.ShapeGeometry(hullShape(id === "submarine" ? 0.21 : id === "carrier" ? 0.38 : 0.31, 1.05), 8))
	wakeGeometry.rotateX(-Math.PI / 2)
	const wake = new T.Mesh(wakeGeometry, wakeMat)
	wake.position.y = 0.001

	return {
		body,
		wake,
		beacons,
		dispose: () => disposables.forEach((d) => d.dispose())
	}
}
