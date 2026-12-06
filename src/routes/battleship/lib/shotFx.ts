/**
 * Shot effects for the Battleship boards, in board units (one per cell): a glowing shell arcing in from
 * off the board with a short trail, then a white splash and ripple for a miss or a fireball with flying
 * debris for a hit (bigger when the shot sinks a ship).
 */
import type * as THREE from "three"

type Three = typeof THREE

/** One live effect; `tick` returns false once it is finished. */
type Fx = { tick(t: number): boolean; dispose(): void }

const FLIGHT = 0.38

export function createShotFx(T: Three, scene: THREE.Scene) {
	const live: Fx[] = []
	const sphere = new T.IcosahedronGeometry(1, 1)
	const cube = new T.BoxGeometry(1, 1, 1)
	const column = new T.CylinderGeometry(0.55, 1, 1, 10, 1, true).translate(0, 0.5, 0)
	const ringGeometry = new T.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2)

	const glow = (color: number, opacity = 1) =>
		new T.MeshBasicMaterial({ color, transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false })

	const add = (mesh: THREE.Mesh, order = 6) => {
		mesh.renderOrder = order
		scene.add(mesh)
		return mesh
	}

	/** Bits thrown out from `at` that arc under gravity and fade. */
	const scatter = (at: THREE.Vector3, count: number, color: number, speed: number, size: number, t0: number, life: number) => {
		const material = new T.MeshStandardMaterial({ color, transparent: true, flatShading: true, roughness: 0.6 })
		const bits = Array.from({ length: count }, () => {
			const mesh = add(new T.Mesh(cube, material))
			const a = Math.random() * Math.PI * 2
			const v = speed * (0.5 + Math.random() * 0.7)
			return { mesh, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: speed * (1.2 + Math.random()), spin: Math.random() * 10 }
		})
		live.push({
			tick: (t) => {
				const k = (t - t0) / life
				for (const b of bits) {
					const dt = Math.max(0, t - t0)
					b.mesh.position.set(at.x + b.vx * dt, Math.max(0, at.y + b.vy * dt - 9 * dt * dt), at.z + b.vz * dt)
					b.mesh.rotation.set(b.spin * dt, b.spin * dt * 0.7, 0)
					b.mesh.scale.setScalar(size * Math.max(0, 1 - k * 0.6))
				}
				material.opacity = Math.max(0, 1 - k)
				return k < 1
			},
			dispose: () => {
				for (const b of bits) scene.remove(b.mesh)
				material.dispose()
			}
		})
	}

	const splash = (at: THREE.Vector3, t0: number) => {
		const waterMaterial = new T.MeshBasicMaterial({
			color: 0xcfe9ff,
			transparent: true,
			opacity: 0.85,
			depthWrite: false,
			side: T.DoubleSide
		})
		const spout = add(new T.Mesh(column, waterMaterial))
		const rippleMaterial = glow(0x9fdcff, 0.8)
		const ripple = add(new T.Mesh(ringGeometry, rippleMaterial))
		spout.position.copy(at)
		ripple.position.set(at.x, 0.02, at.z)
		live.push({
			tick: (t) => {
				const k = (t - t0) / 0.75
				const up = Math.sin(Math.min(1, k * 1.4) * Math.PI)
				spout.scale.set(0.16 + k * 0.1, Math.max(0.001, up * 1.1), 0.16 + k * 0.1)
				waterMaterial.opacity = 0.85 * Math.max(0, 1 - k)
				ripple.scale.setScalar(0.15 + k * 0.75)
				rippleMaterial.opacity = 0.8 * Math.max(0, 1 - k)
				return k < 1
			},
			dispose: () => {
				scene.remove(spout, ripple)
				waterMaterial.dispose()
				rippleMaterial.dispose()
			}
		})
		scatter(at, 6, 0xdff2ff, 1.1, 0.06, t0, 0.6)
	}

	const boom = (at: THREE.Vector3, big: boolean, t0: number) => {
		const scale = big ? 1.8 : 1
		const fireMaterial = glow(0xff8a3d)
		const coreMaterial = glow(0xffe066)
		const fire = add(new T.Mesh(sphere, fireMaterial), 7)
		const core = add(new T.Mesh(sphere, coreMaterial), 8)
		const flashMaterial = glow(0xffd9a0, 0.7)
		const flash = add(new T.Mesh(ringGeometry, flashMaterial), 7)
		fire.position.copy(at)
		core.position.copy(at)
		flash.position.set(at.x, 0.03, at.z)
		live.push({
			tick: (t) => {
				const k = (t - t0) / (big ? 0.9 : 0.6)
				fire.scale.setScalar(Math.max(0.001, (0.25 + Math.sqrt(Math.max(0, k)) * 0.7) * scale))
				fire.position.y = at.y + k * 0.4 * scale
				core.scale.setScalar(Math.max(0.001, (0.12 + k * 0.2) * scale * Math.max(0, 1 - k * 1.5)))
				fireMaterial.opacity = Math.max(0, 1 - k)
				coreMaterial.opacity = Math.max(0, 1 - k * 1.4)
				flash.scale.setScalar(0.2 + k * 1.2 * scale)
				flashMaterial.opacity = 0.7 * Math.max(0, 1 - k * 1.8)
				return k < 1
			},
			dispose: () => {
				scene.remove(fire, core, flash)
				fireMaterial.dispose()
				coreMaterial.dispose()
				flashMaterial.dispose()
			}
		})
		scatter(at, big ? 14 : 8, 0x3a3048, 1.6 * scale, 0.07 * scale, t0, big ? 1.1 : 0.8)
	}

	/** Sends a shell from `from` to `to`; it lands after a short flight and splashes or explodes there. */
	const fire = (from: THREE.Vector3, to: THREE.Vector3, hit: boolean, sinks: boolean, t0: number) => {
		const shellMaterial = glow(0xffe066)
		const shell = add(new T.Mesh(sphere, shellMaterial), 8)
		const trailMaterial = glow(0xff8a3d, 0.5)
		const trail = Array.from({ length: 5 }, () => add(new T.Mesh(sphere, trailMaterial), 7))
		const apex = 1.6 + from.distanceTo(to) * 0.12
		const at = (k: number, out: THREE.Vector3) =>
			out.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(k * Math.PI) * apex, from.z + (to.z - from.z) * k)
		let landed = false
		live.push({
			tick: (t) => {
				const k = (t - t0) / FLIGHT
				if (k >= 1 && !landed) {
					landed = true
					if (hit) boom(to, sinks, t0 + FLIGHT)
					else splash(to, t0 + FLIGHT)
				}
				shell.visible = k < 1
				at(Math.min(1, Math.max(0, k)), shell.position)
				shell.scale.setScalar(0.12)
				trail.forEach((bit, i) => {
					const kk = Math.min(1, Math.max(0, k - (i + 1) * 0.05))
					bit.visible = k < 1 && kk > 0
					at(kk, bit.position)
					bit.scale.setScalar(0.09 - i * 0.014)
				})
				return k < 1
			},
			dispose: () => {
				scene.remove(shell, ...trail)
				shellMaterial.dispose()
				trailMaterial.dispose()
			}
		})
	}

	return {
		fire,
		boom,
		/** Advances every effect; true while any is still running. */
		update: (t: number) => {
			for (let i = live.length - 1; i >= 0; i--) {
				const fx = live[i]!
				if (!fx.tick(t)) {
					fx.dispose()
					live.splice(i, 1)
				}
			}
			return live.length > 0
		},
		dispose: () => {
			for (const fx of live) fx.dispose()
			live.length = 0
			for (const g of [sphere, cube, column, ringGeometry]) g.dispose()
		}
	}
}
