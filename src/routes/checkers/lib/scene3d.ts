/**
 * Checkers in 3D: ridged pieces that hop square to square (through every landing of a multi-jump), and
 * kings stacked two high under a gold crown.
 */
import type * as THREE from "three"
import { createPieceScene, pieceMaterial, turned } from "#lib/three/pieces.ts"
import { NEON, type Three } from "#lib/three/overlay.ts"

export const CHECKER_COLORS = [0xe8364a, 0xf1e9d2] as const

let shared: {
	man: THREE.BufferGeometry
	ring: THREE.BufferGeometry
	spike: THREE.BufferGeometry
} | null = null

const geometry = (T: Three) =>
	(shared ??= {
		man: turned(T, [
			[0, 0],
			[0.36, 0],
			[0.4, 0.025],
			[0.4, 0.105],
			[0.37, 0.13],
			[0.3, 0.13],
			[0.27, 0.11],
			[0.24, 0.115],
			[0, 0.115]
		]),
		ring: new T.TorusGeometry(0.17, 0.035, 6, 20).rotateX(Math.PI / 2),
		spike: new T.ConeGeometry(0.045, 0.12, 5).translate(0, 0.06, 0)
	})

export const createCheckersScene = createPieceScene({
	build: (T, kind, side) => {
		const g = geometry(T)
		const group = new T.Group()
		const body = pieceMaterial(T, CHECKER_COLORS[side], CHECKER_COLORS[side], side === 0 ? 0.18 : 0.04)
		group.add(new T.Mesh(g.man, body))
		if (kind === "king") {
			const upper = new T.Mesh(g.man, body)
			upper.position.y = 0.13
			const gold = pieceMaterial(T, NEON.yellow, NEON.yellow, 0.35)
			const ring = new T.Mesh(g.ring, gold)
			ring.position.y = 0.27
			group.add(upper, ring)
			for (let i = 0; i < 5; i++) {
				const spike = new T.Mesh(g.spike, gold)
				const a = (i / 5) * Math.PI * 2
				spike.position.set(Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17)
				group.add(spike)
			}
		}
		return group
	},
	hop: () => 0.5,
	dispose: () => {
		if (!shared) return
		Object.values(shared).forEach((x) => x.dispose())
		shared = null
	}
})
