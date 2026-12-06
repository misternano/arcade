/**
 * Tic-Tac-Toe in 3D: chunky X and O pieces drop onto the board with a bounce and a twist, and the
 * winning three lift and glow while the rest dim. Drawn over the real board by the shared overlay.
 */
import type * as THREE from "three"
import { NEON, disposeTree, dropBounce, easeOutBack, easeOutCubic, type SceneFactory } from "#lib/three/overlay.ts"
import { Move } from "./util"

export type TicTacToeData = Readonly<{ board: Move[][]; winning: ReadonlyArray<string>; over: boolean }>

type Piece = { group: THREE.Group; mark: Move; born: number; material: THREE.MeshStandardMaterial }

export const createTicTacToeScene: SceneFactory<TicTacToeData> = (o) => {
	const { T, scene } = o
	const bar = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const ring = new T.TorusGeometry(1, 0.3, 10, 36).rotateX(Math.PI / 2)
	const pieces = new Map<string, Piece>()
	let winning: string[] = []
	let wonAt = 0
	let over = false
	let primed = false

	const makePiece = (mark: Move): Omit<Piece, "born"> => {
		const tone = new T.Color(mark === Move.X ? NEON.pink : NEON.cyan)
		const material = new T.MeshStandardMaterial({
			color: tone,
			emissive: tone.clone().multiplyScalar(0.35),
			roughness: 0.35,
			flatShading: true
		})
		const group = new T.Group()
		if (mark === Move.X) {
			for (const angle of [Math.PI / 4, -Math.PI / 4]) {
				const arm = new T.Mesh(bar, material)
				arm.rotation.y = angle
				arm.castShadow = true
				arm.userData.arm = true
				group.add(arm)
			}
		} else {
			const o = new T.Mesh(ring, material)
			o.castShadow = true
			group.add(o)
		}
		scene.add(group)
		return { group, mark, material }
	}

	const removePiece = (key: string) => {
		const piece = pieces.get(key)
		if (!piece) return
		scene.remove(piece.group)
		piece.material.dispose()
		pieces.delete(key)
	}

	return {
		update: (data) => {
			const t = o.now()
			const fresh = !primed
			primed = true
			const seen = new Set<string>()
			data.board.forEach((row, r) =>
				row.forEach((mark, c) => {
					if (mark === Move.Empty) return
					const key = `${r}:${c}`
					seen.add(key)
					const piece = pieces.get(key)
					if (piece?.mark === mark) return
					removePiece(key)
					pieces.set(key, { ...makePiece(mark), born: fresh || o.still ? -10 : t })
				})
			)
			for (const key of [...pieces.keys()]) if (!seen.has(key)) removePiece(key)
			const nextWinning = [...data.winning]
			if (nextWinning.join() !== winning.join()) wonAt = fresh || o.still ? -10 : t
			winning = nextWinning
			over = data.over
		},

		frame: (time) => {
			let moving = false
			for (const [key, piece] of pieces) {
				const tile = o.anchor?.querySelector(`[data-rc="${key}"]`)
				if (!tile) continue
				const { cx, cz, w } = o.rectOf(tile)
				const size = w * 0.62
				const k = (time - piece.born) / 0.5
				if (k < 1) moving = true
				const win = winning.indexOf(key)
				let lift = 0
				if (win >= 0) {
					const kw = (time - wonAt - win * 0.12) / 0.45
					if (kw < 1) moving = true
					lift = w * 0.22 * Math.max(0, easeOutBack(kw)) + (o.still ? 0 : Math.sin(time * 3 + win) * w * 0.03)
					if (!o.still) moving = true
				}
				piece.group.position.set(cx, dropBounce(k) * w * 2.2 + lift, cz)
				piece.group.rotation.y = (1 - easeOutCubic(k)) * 1.3
				for (const part of piece.group.children) {
					if (part.userData.arm) part.scale.set(size, w * 0.16, w * 0.15)
					else part.scale.set(size * 0.4, w * 0.5, size * 0.4)
				}
				// Winners glow; everything else dims once the round is decided.
				const tone = piece.mark === Move.X ? NEON.pink : NEON.cyan
				piece.material.emissive.set(tone).multiplyScalar(win >= 0 ? 0.75 : over ? 0.08 : 0.35)
				piece.material.color.set(tone).multiplyScalar(over && win < 0 ? 0.45 : 1)
			}
			return moving
		},

		dispose: () => {
			for (const key of [...pieces.keys()]) removePiece(key)
			disposeTree(scene)
			bar.dispose()
			ring.dispose()
		}
	}
}
