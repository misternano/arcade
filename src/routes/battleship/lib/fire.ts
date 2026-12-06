/**
 * Fire and smoke for hit ships: flickering low-poly flames that ride the deck, and a column of smoke
 * puffs that rises from the same spot and drifts downwind. Both are animated by `update(time)`, which
 * gives the same picture for the same time (time 0 when motion is reduced).
 */
import type * as THREE from "three"

type Three = typeof THREE

export type Effect = { object: THREE.Object3D; update(time: number): void; dispose(): void }

const fract = (x: number) => x - Math.floor(x)

/** Layered additive cones flickering on their own beats; `size` 1 for a hit, larger on a wreck. */
export function buildFlames(T: Three, size: number, seed: number): Effect {
	const group = new T.Group()
	const disposables: Array<{ dispose(): void }> = []
	const layers = [
		{ color: 0xff3d2e, r: 0.14, h: 0.42, speed: 9.1 },
		{ color: 0xff8a1f, r: 0.11, h: 0.34, speed: 12.7 },
		{ color: 0xffe066, r: 0.06, h: 0.22, speed: 15.3 }
	].map(({ color, r, h, speed }, i) => {
		const geometry = new T.ConeGeometry(r * size, h * size, 6).translate(0, (h * size) / 2, 0)
		const material = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false })
		disposables.push(geometry, material)
		const mesh = new T.Mesh(geometry, material)
		mesh.renderOrder = 4
		mesh.rotation.y = i * 0.7
		group.add(mesh)
		return { mesh, speed }
	})
	// A warm glow on the deck around the base.
	const glowGeometry = new T.CircleGeometry(0.2 * size, 10).rotateX(-Math.PI / 2)
	const glowMaterial = new T.MeshBasicMaterial({
		color: 0xff7a1a,
		transparent: true,
		opacity: 0.35,
		blending: T.AdditiveBlending,
		depthWrite: false
	})
	disposables.push(glowGeometry, glowMaterial)
	const glow = new T.Mesh(glowGeometry, glowMaterial)
	glow.position.y = 0.005
	glow.renderOrder = 4
	group.add(glow)

	return {
		object: group,
		update: (time) => {
			const t = time + seed
			for (const [i, { mesh, speed }] of layers.entries()) {
				const flicker = Math.sin(t * speed + i) * 0.5 + Math.sin(t * speed * 0.53 + i * 2.1) * 0.5
				mesh.scale.set(1 + flicker * 0.12, 1 + flicker * 0.35, 1 + flicker * 0.12)
				// Bent downwind (toward +x), swaying with the gusts.
				mesh.rotation.z = -0.25 - Math.sin(t * 3.1 + i) * 0.12
			}
			glowMaterial.opacity = 0.28 + Math.sin(t * 11) * 0.08
		},
		dispose: () => disposables.forEach((d) => d.dispose())
	}
}

/** A rising, widening, fading column of puffs; `heavy` for the thick black smoke over a wreck. */
export function buildSmoke(T: Three, heavy: boolean, seed: number): Effect {
	const group = new T.Group()
	const count = heavy ? 8 : 6
	const rise = heavy ? 1.15 : 0.8
	const geometry = new T.IcosahedronGeometry(1, 0)
	const disposables: Array<{ dispose(): void }> = [geometry]
	const puffs = Array.from({ length: count }, (_, i) => {
		const material = new T.MeshStandardMaterial({
			color: heavy ? 0x6a6678 : 0x9c9ab2,
			flatShading: true,
			roughness: 1,
			transparent: true,
			depthWrite: false
		})
		disposables.push(material)
		const mesh = new T.Mesh(geometry, material)
		mesh.renderOrder = 5
		group.add(mesh)
		return { mesh, material, offset: i / count, spin: (i % 2 ? 1 : -1) * (0.6 + i * 0.1) }
	})

	return {
		object: group,
		update: (time) => {
			const t = time + seed
			for (const { mesh, material, offset, spin } of puffs) {
				const age = fract(t * (heavy ? 0.22 : 0.3) + offset)
				// Up, then carried downwind (+x, slightly north) as it climbs, with a little wobble.
				mesh.position.set(age * age * 0.45 + Math.sin(t * 1.7 + offset * 9) * 0.03, 0.05 + age * rise, -age * 0.12)
				mesh.scale.setScalar((heavy ? 0.07 : 0.05) + age * (heavy ? 0.2 : 0.13))
				mesh.rotation.set(t * spin, t * spin * 0.7, 0)
				material.opacity = (age < 0.12 ? age / 0.12 : 1 - (age - 0.12) / 0.88) * (heavy ? 0.9 : 0.7)
			}
		},
		dispose: () => disposables.forEach((d) => d.dispose())
	}
}
