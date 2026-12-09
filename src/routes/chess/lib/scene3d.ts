/**
 * Chess in 3D: turned pieces on a common base, a cut-out horse head for the knight, crenellations for the
 * rook, a crown of beads for the queen and a cross for the king. Pieces slide; knights jump.
 */
import type * as THREE from "three"
import { createPieceScene, pieceMaterial, turned } from "#lib/three/pieces.ts"
import type { Three } from "#lib/three/overlay.ts"

export const CHESS_COLORS = [0xf2ead6, 0x1c1828] as const

type P = readonly [number, number]
const BASE: P[] = [
	[0, 0],
	[0.34, 0],
	[0.35, 0.05],
	[0.3, 0.08],
	[0.28, 0.1]
]

const PROFILES: Record<string, P[]> = {
	p: [...BASE, [0.19, 0.13], [0.11, 0.3], [0.17, 0.32], [0.17, 0.34], [0.09, 0.36], [0, 0.36]],
	r: [...BASE, [0.23, 0.12], [0.19, 0.48], [0.26, 0.51], [0.26, 0.62], [0, 0.62]],
	b: [...BASE, [0.2, 0.13], [0.12, 0.44], [0.2, 0.47], [0.2, 0.49], [0.11, 0.52], [0, 0.52]],
	q: [...BASE, [0.22, 0.13], [0.12, 0.55], [0.22, 0.6], [0.22, 0.62], [0.14, 0.65], [0.21, 0.79], [0, 0.8]],
	k: [...BASE, [0.23, 0.13], [0.13, 0.6], [0.23, 0.64], [0.23, 0.66], [0.15, 0.69], [0.2, 0.84], [0, 0.85]],
	n: [...BASE, [0.24, 0.12], [0.23, 0.18], [0, 0.18]]
}

// A horse's head in side view, snout to the left; x across, y up, sitting on the knight's base.
const HEAD: P[] = [
	[-0.17, 0],
	[0.19, 0],
	[0.2, 0.18],
	[0.13, 0.34],
	[0.15, 0.5],
	[0.09, 0.62],
	[0.04, 0.54],
	[-0.08, 0.5],
	[-0.2, 0.38],
	[-0.27, 0.27],
	[-0.25, 0.2],
	[-0.16, 0.19],
	[-0.06, 0.24],
	[-0.12, 0.1]
]

let cache: Map<string, THREE.BufferGeometry> | null = null

const geom = (T: Three, key: string, make: () => THREE.BufferGeometry) => {
	cache ??= new Map()
	let g = cache.get(key)
	if (!g) {
		g = make()
		cache.set(key, g)
	}
	return g
}

export const createChessScene = createPieceScene({
	build: (T, kind, side) => {
		const group = new T.Group()
		const body = pieceMaterial(T, CHESS_COLORS[side], side === 0 ? 0x000000 : 0x8f7cff, side === 0 ? 0 : 0.035)
		const add = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
			const mesh = new T.Mesh(g, body)
			mesh.position.set(x, y, z)
			group.add(mesh)
			return mesh
		}
		add(geom(T, kind, () => turned(T, PROFILES[kind] ?? PROFILES.p!)))
		const ball = (r: number) => geom(T, `ball${r}`, () => new T.IcosahedronGeometry(r, 1))
		if (kind === "p") add(ball(0.13), 0, 0.45)
		else if (kind === "r") {
			const tooth = geom(T, "tooth", () => new T.BoxGeometry(0.11, 0.09, 0.11))
			for (let i = 0; i < 4; i++) {
				const a = (i / 4) * Math.PI * 2 + Math.PI / 4
				add(tooth, Math.cos(a) * 0.19, 0.665, Math.sin(a) * 0.19).rotation.y = -a
			}
		} else if (kind === "b") {
			add(
				geom(T, "mitre", () => new T.IcosahedronGeometry(0.15, 1).scale(1, 1.45, 1)),
				0,
				0.68
			)
			add(ball(0.05), 0, 0.92)
		} else if (kind === "q") {
			for (let i = 0; i < 8; i++) {
				const a = (i / 8) * Math.PI * 2
				add(ball(0.045), Math.cos(a) * 0.17, 0.8, Math.sin(a) * 0.17)
			}
			add(ball(0.075), 0, 0.88)
		} else if (kind === "k") {
			add(
				geom(T, "crossUp", () => new T.BoxGeometry(0.07, 0.24, 0.07)),
				0,
				0.97
			)
			add(
				geom(T, "crossBar", () => new T.BoxGeometry(0.2, 0.07, 0.07)),
				0,
				1
			)
		} else if (kind === "n") {
			const head = geom(T, "head", () => {
				const shape = new T.Shape(HEAD.map(([x, y]) => new T.Vector2(x, y)))
				return new T.ExtrudeGeometry(shape, {
					depth: 0.16,
					bevelEnabled: true,
					bevelSize: 0.025,
					bevelThickness: 0.03,
					bevelSegments: 1
				}).translate(0, 0, -0.08)
			})
			// White's knights look left, Black's right, so the two sides face each other across the board.
			const mesh = add(head, 0, 0.17)
			if (side === 1) mesh.rotation.y = Math.PI
			const eye = geom(T, "eye", () => new T.IcosahedronGeometry(0.03, 0))
			const eyes = pieceMaterial(T, side === 0 ? 0x2e2747 : 0xf2ead6)
			const e = new T.Mesh(eye, eyes)
			e.position.set(side === 0 ? -0.1 : 0.1, 0.6, 0.11)
			group.add(e)
		}
		return group
	},
	hop: (kind) => (kind === "n" ? 0.9 : 0.3),
	slides: (kind) => kind !== "n",
	dispose: () => {
		cache?.forEach((g) => g.dispose())
		cache = null
	}
})
