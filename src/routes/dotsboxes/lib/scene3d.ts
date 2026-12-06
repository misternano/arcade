/**
 * Dots & Boxes in 3D: the dots are pegs, each drawn line drops in as a neon bar in its player's colour,
 * and a claimed box rises out of the board as a block, so a captured chain becomes a little skyline.
 * Drawn over the real board by the shared overlay; the board's own buttons still take the clicks.
 */
import type * as THREE from "three"
import { NEON, disposeTree, dropBounce, easeOutBack, type SceneFactory } from "#lib/three/overlay.ts"
import { lineKey, type Board, type Line, type Player } from "./game"

export type DotsData = Readonly<{ board: Board; lastKey: string | null; over: boolean; winner: Player | null }>

const TONES: Record<Player, number> = { 0: NEON.pink, 1: NEON.cyan }

type Piece = { mesh: THREE.Mesh; born: number; owner: Player }

export const createDotsScene: SceneFactory<DotsData> = (o) => {
	const { T, scene } = o
	const unit = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const pegGeometry = new T.CylinderGeometry(1, 1.15, 1, 8).translate(0, 0.5, 0)
	const pegMaterial = new T.MeshStandardMaterial({ color: NEON.phosphor, emissive: 0x403c60, roughness: 0.35, metalness: 0.2 })
	const materials = new Map<string, THREE.MeshStandardMaterial>()
	/** One material per player and role, shared by every bar or block of that kind. */
	const material = (owner: Player, kind: "bar" | "box") => {
		const key = `${owner}${kind}`
		let m = materials.get(key)
		if (!m) {
			const tone = new T.Color(TONES[owner])
			m = new T.MeshStandardMaterial({
				color: kind === "bar" ? tone : tone.clone().multiplyScalar(0.36),
				emissive: tone.clone().multiplyScalar(kind === "bar" ? 0.55 : 0.1),
				roughness: 0.4,
				flatShading: true
			})
			materials.set(key, m)
		}
		return m
	}
	// The last line drawn flickers bright, on its own material.
	const flashMaterial = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, roughness: 0.4 })

	let size = 0
	let pegs: THREE.InstancedMesh | null = null
	const bars = new Map<string, Piece>()
	const boxes = new Map<string, Piece>()
	let lastKey: string | null = null
	let winner: Player | null = null
	let over = false
	let flashUntil = 0
	/** False until the first look at a board, which shows what is there without dropping it in. */
	let primed = false

	// Layout in px: the first dot's centre, the dot pitch and the dot size, measured from the page.
	let x0 = 0
	let z0 = 0
	let pitch = 60
	let dot = 12

	const measure = () => {
		const first = o.anchor?.querySelector('[data-dot="0-0"]')
		const last = o.anchor?.querySelector(`[data-dot="${size}-${size}"]`)
		if (!first || !last) return
		const a = o.rectOf(first)
		const b = o.rectOf(last)
		x0 = a.cx
		z0 = a.cz
		dot = a.w
		pitch = size > 0 ? (b.cx - a.cx) / size : 60
	}

	const rebuild = (n: number) => {
		for (const piece of [...bars.values(), ...boxes.values()]) scene.remove(piece.mesh)
		bars.clear()
		boxes.clear()
		if (pegs) {
			scene.remove(pegs)
			pegs.dispose()
		}
		size = n
		primed = false
		pegs = new T.InstancedMesh(pegGeometry, pegMaterial, (n + 1) * (n + 1))
		pegs.castShadow = true
		pegs.frustumCulled = false
		scene.add(pegs)
		measure()
	}

	const place = () => {
		if (!pegs) return
		const m = new T.Matrix4()
		const s = new T.Vector3(dot * 0.5, dot * 1.7, dot * 0.5)
		const q = new T.Quaternion()
		for (let r = 0; r <= size; r++)
			for (let c = 0; c <= size; c++)
				pegs.setMatrixAt(r * (size + 1) + c, m.compose(new T.Vector3(x0 + c * pitch, 0, z0 + r * pitch), q, s))
		pegs.instanceMatrix.needsUpdate = true
	}

	const addBar = (l: Line, owner: Player, t: number) => {
		const mesh = new T.Mesh(unit, material(owner, "bar"))
		mesh.castShadow = true
		mesh.userData.line = l
		scene.add(mesh)
		bars.set(lineKey(l), { mesh, born: o.still ? -10 : t, owner })
	}

	const addBox = (r: number, c: number, owner: Player, t: number) => {
		const mesh = new T.Mesh(unit, material(owner, "box"))
		mesh.castShadow = true
		mesh.userData.box = [r, c]
		scene.add(mesh)
		// Rises just after the bar that closed it lands.
		boxes.set(`${r}-${c}`, { mesh, born: o.still ? -10 : t + 0.3, owner })
	}

	return {
		update: (data) => {
			const { board } = data
			const t = o.now()
			if (board.size !== size) rebuild(board.size)
			const fresh = !primed
			primed = true
			const when = fresh ? -10 : t

			const seen = new Set<string>()
			const visit = (l: Line, owner: Player | null) => {
				const key = lineKey(l)
				if (owner === null) return
				seen.add(key)
				const piece = bars.get(key)
				if (piece && piece.owner === owner) return
				if (piece) scene.remove(piece.mesh)
				addBar(l, owner, when)
			}
			board.h.forEach((row, r) => row.forEach((owner, c) => visit({ kind: "h", r, c }, owner)))
			board.v.forEach((row, r) => row.forEach((owner, c) => visit({ kind: "v", r, c }, owner)))
			for (const [key, piece] of bars) {
				if (seen.has(key)) continue
				scene.remove(piece.mesh)
				bars.delete(key)
			}

			const claimed = new Set<string>()
			board.boxes.forEach((row, r) =>
				row.forEach((owner, c) => {
					if (owner === null) return
					const key = `${r}-${c}`
					claimed.add(key)
					const piece = boxes.get(key)
					if (piece && piece.owner === owner) return
					if (piece) scene.remove(piece.mesh)
					addBox(r, c, owner, when)
				})
			)
			for (const [key, piece] of boxes) {
				if (claimed.has(key)) continue
				scene.remove(piece.mesh)
				boxes.delete(key)
			}

			if (data.lastKey !== lastKey) {
				lastKey = data.lastKey
				flashUntil = lastKey && !fresh ? t + 1.1 : 0
			}
			over = data.over
			winner = data.winner
		},

		relayout: () => {
			measure()
			place()
		},

		frame: (time) => {
			place()
			let moving = false
			const barW = dot * 0.62
			const barH = dot * 0.95
			for (const [key, { mesh, born, owner }] of bars) {
				const l = mesh.userData.line as Line
				const k = (time - born) / 0.45
				if (k < 1) moving = true
				const fall = dropBounce(k) * dot * 9
				const length = pitch - dot * 0.55
				if (l.kind === "h") {
					mesh.position.set(x0 + (l.c + 0.5) * pitch, fall, z0 + l.r * pitch)
					mesh.scale.set(length, barH, barW)
				} else {
					mesh.position.set(x0 + l.c * pitch, fall, z0 + (l.r + 0.5) * pitch)
					mesh.scale.set(barW, barH, length)
				}
				const flashing = key === lastKey && time < flashUntil && !o.still
				mesh.material = flashing && Math.sin(time * 28) > 0 ? flashMaterial : material(owner, "bar")
				if (flashing) moving = true
			}
			const span = (pitch - dot) * 0.84
			for (const { mesh, born, owner } of boxes.values()) {
				const [r, c] = mesh.userData.box as [number, number]
				const k = (time - born) / 0.5
				if (k < 1) moving = true
				const rise = Math.max(0.001, easeOutBack(k))
				// The winner's boxes bob in a wave once the game is over.
				const cheer = over && winner === owner && !o.still ? Math.max(0, Math.sin(time * 4 - (r + c) * 0.7)) * 0.35 : 0
				if (cheer) moving = true
				mesh.position.set(x0 + (c + 0.5) * pitch, 0, z0 + (r + 0.5) * pitch)
				mesh.scale.set(span, Math.max(0.001, pitch * 0.3 * rise * (1 + cheer)), span)
			}
			return moving
		},

		dispose: () => {
			pegs?.dispose()
			disposeTree(scene)
			unit.dispose()
			pegGeometry.dispose()
			for (const m of materials.values()) m.dispose()
			flashMaterial.dispose()
		}
	}
}
