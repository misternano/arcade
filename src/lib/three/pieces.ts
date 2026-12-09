/**
 * 3D pieces for the board games (Reversi, Checkers, Chess), drawn over the page's own board by the shared
 * overlay. A piece is followed by its `id`, so the scene can tell what happened between two updates:
 *
 * - a new id drops in with a bounce (a whole new set cascades in, square by square);
 * - an id on a new square hops there, through any squares in `via` (a multi-jump);
 * - an id whose side changed flips over (a Reversi disc);
 * - an id whose kind changed pops into its new shape (a crowned checker, a promoted pawn);
 * - a missing id sinks into the board, spinning (captured).
 *
 * Squares are found on the board by `data-cell="r:c"`. Models are built one cell wide; heights are in
 * cell widths too.
 */
import type * as THREE from "three"
import { NEON, dropBounce, easeOutBack, easeOutCubic, type Overlay, type SceneFactory, type Three } from "./overlay"

export type PieceSpec = Readonly<{
	id: string
	kind: string
	side: 0 | 1
	/** "r:c", matching a square's `data-cell`. */
	cell: string
	/** Squares passed through on the way here, in order (multi-jumps). */
	via?: ReadonlyArray<string>
	/** Seconds to wait before this piece's change starts (a wave of flips). */
	delay?: number
}>

export type PiecesData = Readonly<{
	pieces: ReadonlyArray<PieceSpec>
	/** The piece the player has picked up: it floats and glows. */
	selected?: string | null
	/** Pieces to pulse red (a king in check). */
	alert?: ReadonlyArray<string>
	/** Pieces to light up (the winning side, say). */
	glow?: ReadonlyArray<string>
	/** Once the game is decided, pieces not glowing dim. */
	over?: boolean
}>

export type ModelKit = {
	/** One piece, built one cell wide, standing on y = 0. */
	build(T: Three, kind: string, side: 0 | 1): THREE.Object3D
	/** How high a piece of this kind hops, in cell widths, when it moves one square. */
	hop?(kind: string): number
	/** Pieces that slide low rather than hop (chess pieces, except knights). */
	slides?(kind: string): boolean
	/** Called once with the scene, to share geometry between pieces. */
	dispose?(): void
}

type Leg = { from: { x: number; z: number }; to: { x: number; z: number } }

type Live = {
	spec: PieceSpec
	model: THREE.Object3D
	materials: THREE.MeshStandardMaterial[]
	born: number
	/** A move under way: its legs, when it started and how long each leg takes. */
	moveAt: number
	legs: Leg[]
	flipAt: number
	popAt: number
	/** Its kind changed: rebuild the model once `popAt` comes. */
	stale: boolean
	/** Where it was last drawn, in layer units, to start a move from. */
	at: { x: number; z: number } | null
	w: number
}

type Dying = {
	model: THREE.Object3D
	at: number
	x: number
	z: number
	w: number
}

const LEG = 0.3
const FLIP = 0.5
const DIE = 0.45
const DIE_AFTER = 0.22

const materialsOf = (root: THREE.Object3D) => {
	const out: THREE.MeshStandardMaterial[] = []
	root.traverse((node) => {
		const mesh = node as THREE.Mesh
		if (!mesh.isMesh) return
		mesh.castShadow = true
		const m = mesh.material as THREE.MeshStandardMaterial
		if (m && !out.includes(m)) {
			m.userData.emissive ??= m.emissive.clone()
			m.userData.color ??= m.color.clone()
			out.push(m)
		}
	})
	return out
}

/** Frees a piece's materials. Its geometry belongs to the model kit, shared with other pieces. */
const release = (root: THREE.Object3D) =>
	root.traverse((node) => {
		const material = (node as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
		if (Array.isArray(material)) material.forEach((m) => m.dispose())
		else material?.dispose()
	})

export const createPieceScene =
	(kit: ModelKit): SceneFactory<PiecesData> =>
	(o: Overlay) => {
		const { T, scene } = o
		const live = new Map<string, Live>()
		const dying: Dying[] = []
		let data: PiecesData = { pieces: [] }
		let primed = false

		const cellRect = (cell: string) => {
			const el = o.anchor?.querySelector(`[data-cell="${cell}"]`)
			return el ? o.rectOf(el) : null
		}
		const centre = (cell: string) => {
			const r = cellRect(cell)
			return r ? { x: r.cx, z: r.cz, w: r.w } : null
		}

		/** The model in a holder whose origin is its middle, so flips turn it about its centre. */
		const build = (spec: PieceSpec) => {
			const inner = kit.build(T, spec.kind, spec.side)
			const half = new T.Box3().setFromObject(inner).max.y / 2
			inner.position.y = -half
			const holder = new T.Group()
			holder.add(inner)
			holder.userData.half = half
			return holder
		}

		const spawn = (spec: PieceSpec, born: number): Live => {
			const model = build(spec)
			scene.add(model)
			return {
				spec,
				model,
				materials: materialsOf(model),
				born,
				moveAt: -10,
				legs: [],
				flipAt: -10,
				popAt: -10,
				stale: false,
				at: null,
				w: 0
			}
		}

		const rebuild = (piece: Live) => {
			scene.remove(piece.model)
			release(piece.model)
			piece.model = build(piece.spec)
			piece.materials = materialsOf(piece.model)
			scene.add(piece.model)
		}

		return {
			update: (next) => {
				const t = o.now()
				const seen = new Set<string>()
				const fresh = next.pieces.filter((p) => !live.has(p.id))
				// A first look, or a whole new set (a new game): cascade them in rather than all at once.
				const cascade = !primed || fresh.length > 6
				primed = true
				fresh.forEach((spec, i) => {
					const born = o.still ? -10 : t + (cascade ? i * 0.018 : 0) + (spec.delay ?? 0)
					live.set(spec.id, spawn(spec, born))
				})
				for (const spec of next.pieces) {
					seen.add(spec.id)
					const piece = live.get(spec.id)!
					const before = piece.spec
					piece.spec = spec
					if (fresh.includes(spec)) continue
					const start = t + (spec.delay ?? 0)
					if (before.cell !== spec.cell) {
						const stops = [...(spec.via ?? []), spec.cell].map(centre)
						let from = piece.at ?? centre(before.cell)
						const legs: Leg[] = []
						for (const stop of stops) {
							if (!stop || !from) continue
							legs.push({
								from: { x: from.x, z: from.z },
								to: { x: stop.x, z: stop.z }
							})
							from = stop
						}
						piece.legs = legs
						piece.moveAt = o.still ? -10 : start
					}
					if (before.side !== spec.side) {
						// The new model shows the new side; the flip starts it upside down, showing the old one.
						rebuild(piece)
						piece.flipAt = o.still ? -10 : start
					}
					if (before.kind !== spec.kind) {
						// Change shape once it has landed.
						piece.popAt = o.still ? -10 : start + (before.cell !== spec.cell ? piece.legs.length * LEG : 0)
						piece.stale = true
					}
				}
				for (const [id, piece] of live) {
					if (seen.has(id)) continue
					live.delete(id)
					const at = piece.at ?? centre(piece.spec.cell)
					dying.push({
						model: piece.model,
						at: o.still ? -10 : t + DIE_AFTER,
						x: at?.x ?? 0,
						z: at?.z ?? 0,
						w: piece.w
					})
				}
				data = next
			},

			frame: (time) => {
				let moving = false
				const selected = data.selected ?? null
				const alert = new Set(data.alert ?? [])
				const glow = new Set(data.glow ?? [])

				for (const piece of live.values()) {
					const spot = centre(piece.spec.cell)
					if (!spot) {
						piece.model.visible = false
						continue
					}
					if (piece.stale && time >= piece.popAt) {
						piece.stale = false
						rebuild(piece)
					}
					piece.model.visible = time >= piece.born || piece.born < 0
					const { w } = spot
					piece.w = w
					let x = spot.x
					let z = spot.z
					let y = 0

					// Dropping in.
					const kb = (time - piece.born) / 0.55
					if (kb < 1) {
						moving = true
						y += Math.max(0, dropBounce(kb)) * w * 2.4
					}

					// Hopping along its legs.
					const km = (time - piece.moveAt) / LEG
					if (piece.legs.length && km < piece.legs.length) {
						moving = true
						if (km < 0) {
							const leg = piece.legs[0]!
							x = leg.from.x
							z = leg.from.z
						} else {
							const leg = piece.legs[Math.floor(km)]!
							const k = easeOutCubic(km - Math.floor(km))
							x = leg.from.x + (leg.to.x - leg.from.x) * k
							z = leg.from.z + (leg.to.z - leg.from.z) * k
							const span = Math.hypot(leg.to.x - leg.from.x, leg.to.z - leg.from.z) / w
							const slide = kit.slides?.(piece.spec.kind) ?? false
							const height = slide ? 0.12 : (kit.hop?.(piece.spec.kind) ?? 0.55) * Math.min(2, Math.max(1, span * 0.7))
							y += Math.sin((km - Math.floor(km)) * Math.PI) * height * w
						}
					}
					piece.at = { x, z }

					// Flipping over.
					const kf = (time - piece.flipAt) / FLIP
					let tilt = 0
					if (kf >= 0 && kf < 1) {
						moving = true
						y += Math.sin(kf * Math.PI) * w * 0.55
						tilt = easeOutCubic(kf) * Math.PI - Math.PI
					} else if (kf < 0 && piece.flipAt > 0) {
						moving = true
						tilt = -Math.PI
					}

					// Picked up.
					const lifted = selected === piece.spec.id
					if (lifted) {
						moving = !o.still
						y += w * (0.22 + (o.still ? 0 : Math.sin(time * 4) * 0.05))
					}

					// Popping into a new shape.
					const kp = (time - piece.popAt) / 0.4
					let scale = 1
					if (piece.stale) moving = true
					else if (kp >= 0 && kp < 1) {
						moving = true
						scale = 0.6 + 0.4 * easeOutBack(kp)
					}

					piece.model.position.set(x, y + (piece.model.userData.half as number) * w * scale, z)
					piece.model.rotation.set(tilt, 0, 0)
					piece.model.scale.setScalar(w * scale)

					const pulse = alert.has(piece.spec.id)
					if (pulse) moving = !o.still
					const dim = Boolean(data.over) && !glow.has(piece.spec.id)
					for (const m of piece.materials) {
						const base = m.userData.emissive as THREE.Color
						const color = m.userData.color as THREE.Color
						m.color.copy(color).multiplyScalar(dim ? 0.55 : 1)
						if (pulse) m.emissive.setHex(NEON.red).multiplyScalar(0.35 + 0.3 * Math.sin(time * 6))
						else if (lifted || glow.has(piece.spec.id)) m.emissive.copy(base).addScalar(0.18)
						else m.emissive.copy(base).multiplyScalar(dim ? 0.3 : 1)
					}
				}

				for (let i = dying.length - 1; i >= 0; i--) {
					const d = dying[i]!
					const k = (time - d.at) / DIE
					if (k >= 1) {
						scene.remove(d.model)
						release(d.model)
						dying.splice(i, 1)
						continue
					}
					moving = true
					if (k < 0) continue
					const s = d.w * (1 - easeOutCubic(k))
					d.model.scale.setScalar(Math.max(0.001, s))
					d.model.position.set(d.x, Math.sin(k * Math.PI) * d.w * 0.5 + (d.model.userData.half as number) * s, d.z)
					d.model.rotation.y = k * 5
				}
				return moving
			},

			relayout: () => {
				for (const piece of live.values()) piece.at = null
			},

			dispose: () => {
				for (const piece of live.values()) {
					scene.remove(piece.model)
					release(piece.model)
				}
				for (const d of dying) {
					scene.remove(d.model)
					release(d.model)
				}
				live.clear()
				kit.dispose?.()
			}
		}
	}

/** A turned (lathe) solid from a side profile of [radius, height] points, bottom to top. */
export const turned = (T: Three, points: ReadonlyArray<readonly [number, number]>, segments = 28) =>
	new T.LatheGeometry(
		points.map(([r, y]) => new T.Vector2(r, y)),
		segments
	)

/** A standard piece material: a little sheen, flat-shaded edges for the arcade look. */
export const pieceMaterial = (T: Three, color: number, emissive = 0x000000, emissiveAmount = 0) =>
	new T.MeshStandardMaterial({
		color,
		emissive: new T.Color(emissive).multiplyScalar(emissiveAmount),
		roughness: 0.38,
		metalness: 0.05,
		flatShading: true
	})
