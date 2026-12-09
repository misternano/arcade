/**
 * Reversi discs in 3D: two-tone, so a flip shows the other colour coming up from underneath.
 */
import type * as THREE from "three"
import { createPieceScene, pieceMaterial, turned } from "#lib/three/pieces.ts"
import type { Three } from "#lib/three/overlay.ts"

export const DISC_COLORS = [0x17141f, 0xf4efe1] as const

let halves: { bottom: THREE.BufferGeometry; top: THREE.BufferGeometry } | null = null

const geometry = (T: Three) =>
	(halves ??= {
		bottom: turned(T, [
			[0, 0],
			[0.33, 0],
			[0.39, 0.025],
			[0.41, 0.06]
		]),
		top: turned(T, [
			[0.41, 0.06],
			[0.39, 0.095],
			[0.33, 0.12],
			[0, 0.12]
		])
	})

export const createReversiScene = createPieceScene({
	build: (T, _kind, side) => {
		const g = geometry(T)
		const group = new T.Group()
		const tone = (s: 0 | 1) => pieceMaterial(T, DISC_COLORS[s], s === 0 ? 0x6b5bd6 : 0x000000, s === 0 ? 0.05 : 0)
		group.add(new T.Mesh(g.bottom, tone(side === 0 ? 1 : 0)), new T.Mesh(g.top, tone(side)))
		return group
	},
	hop: () => 0.4,
	dispose: () => {
		halves?.bottom.dispose()
		halves?.top.dispose()
		halves = null
	}
})
