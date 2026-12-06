/**
 * Minesweeper in 3D: every unopened square is a raised block that sinks into the board when revealed
 * (cascading outward from the click), the square under the pointer lifts a little, flags are poles with
 * waving pennants, and a lost game pops spiky mines out of the floor with a shockwave rippling the blocks.
 * Drawn over the real board by the shared overlay; the board's own buttons still take the clicks.
 */
import type * as THREE from "three"
import { disposeTree, easeOutBack, easeOutCubic, type SceneFactory } from "#lib/three/overlay.ts"
import type { Cell, GameStatus } from "./util"

export type MinesData = Readonly<{
	grid: Cell[][]
	status: GameStatus
	hovered: Readonly<{ r: number; c: number }> | null
	/** The square the player last acted on: reveals cascade and blasts spread from here. */
	origin: readonly [r: number, c: number] | null
}>

type Tween = { from: number; to: number; start: number; dur: number; back: boolean }

const valueOf = (tw: Tween, t: number) => {
	const k = tw.dur <= 0 ? 1 : (t - tw.start) / tw.dur
	if (k <= 0) return tw.from
	return tw.from + (tw.to - tw.from) * (tw.back ? easeOutBack(k) : easeOutCubic(k))
}

const BLOCK = 0x434791
const CAP = 0x6a70c8
const HOVER = 0x8c92f0
const WON = 0x3fbf74
const SPIKES = 12

export const createMinesScene: SceneFactory<MinesData> = (o) => {
	const { T, scene } = o
	const blockGeometry = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
	const blockMaterial = new T.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.55, metalness: 0.15 })
	const poleGeometry = new T.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0)
	const poleMaterial = new T.MeshStandardMaterial({ color: 0xd8d4f0, roughness: 0.5 })
	const pennant = new T.Shape()
	pennant.moveTo(0, 0)
	pennant.lineTo(1, 0.32)
	pennant.lineTo(0, 0.64)
	pennant.closePath()
	const pennantGeometry = new T.ShapeGeometry(pennant)
	const pennantMaterial = new T.MeshStandardMaterial({ color: 0xffd43b, emissive: 0x806010, side: T.DoubleSide, roughness: 0.6 })
	const mineGeometry = new T.IcosahedronGeometry(1, 1)
	const spikeGeometry = new T.ConeGeometry(0.28, 0.9, 5).translate(0, 1.15, 0)
	const mineMaterial = new T.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.35, metalness: 0.6 })
	const spikeMaterial = new T.MeshStandardMaterial({ color: 0x9a96b8, flatShading: true, roughness: 0.4, metalness: 0.5 })
	const ringMaterial = new T.MeshBasicMaterial({
		color: 0xff8a3d,
		transparent: true,
		opacity: 0,
		blending: T.AdditiveBlending,
		depthWrite: false
	})
	const ring = new T.Mesh(new T.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), ringMaterial)
	ring.renderOrder = 6
	ring.visible = false
	scene.add(ring)

	let rows = 0
	let cols = 0
	let blocks: THREE.InstancedMesh | null = null
	let caps: THREE.InstancedMesh | null = null
	let lift: Tween[] = []
	let hover: number[] = []
	let revealed: boolean[] = []
	let status: GameStatus = "ready"
	let hovered = -1
	const flags = new Map<number, { group: THREE.Group; pennant: THREE.Mesh; born: number; phase: number }>()
	let mines: { body: THREE.InstancedMesh; spikes: THREE.InstancedMesh; cells: number[]; start: number[]; blast: number } | null = null
	let wave: { start: number; x: number; z: number; color: number; strength: number } | null = null

	// Board layout in px, measured from the real buttons.
	let x0 = 0
	let z0 = 0
	let px = 32
	let pz = 32
	let w = 32
	let d = 32
	const height = () => w * 0.4

	const measure = () => {
		const first = o.anchor?.querySelector('[data-cell="0-0"]')
		const last = o.anchor?.querySelector(`[data-cell="${rows - 1}-${cols - 1}"]`)
		if (!first || !last) return
		const a = o.rectOf(first)
		const b = o.rectOf(last)
		x0 = a.x
		z0 = a.z
		w = a.w
		d = a.d
		px = cols > 1 ? (b.x - a.x) / (cols - 1) : a.w
		pz = rows > 1 ? (b.z - a.z) / (rows - 1) : a.d
	}

	const centreX = (i: number) => x0 + (i % cols) * px + w / 2
	const centreZ = (i: number) => z0 + Math.floor(i / cols) * pz + d / 2
	/** Distance between two squares, in squares. */
	const gap = (i: number, r: number, c: number) => Math.hypot(Math.floor(i / cols) - r, (i % cols) - c)

	const clearMines = () => {
		if (!mines) return
		scene.remove(mines.body, mines.spikes)
		mines.body.dispose()
		mines.spikes.dispose()
		mines = null
	}

	const removeFlag = (i: number) => {
		const flag = flags.get(i)
		if (!flag) return
		scene.remove(flag.group)
		flags.delete(i)
	}

	const rebuild = (grid: Cell[][]) => {
		if (blocks && caps) {
			scene.remove(blocks, caps)
			blocks.dispose()
			caps.dispose()
		}
		for (const i of [...flags.keys()]) removeFlag(i)
		clearMines()
		rows = grid.length
		cols = grid[0]?.length ?? 0
		const n = rows * cols
		blocks = new T.InstancedMesh(blockGeometry, blockMaterial, n)
		blocks.castShadow = true
		blocks.frustumCulled = false
		blocks.instanceMatrix.setUsage(T.DynamicDrawUsage)
		// A lighter raised panel on each block's top reads as a bevel.
		caps = new T.InstancedMesh(blockGeometry, blockMaterial, n)
		caps.instanceMatrix.setUsage(T.DynamicDrawUsage)
		caps.frustumCulled = false
		for (let i = 0; i < n; i++) {
			blocks.setColorAt(i, new T.Color(BLOCK))
			caps.setColorAt(i, new T.Color(CAP))
		}
		scene.add(blocks, caps)
		revealed = grid.flat().map((cell) => cell.revealed)
		lift = revealed.map((open) => ({ from: open ? 0 : 1, to: open ? 0 : 1, start: 0, dur: 0, back: false }))
		hover = revealed.map(() => 0)
		measure()
	}

	const spawnMines = (grid: Cell[][], blast: number, t: number) => {
		clearMines()
		const cells = grid.flat().flatMap((cell, i) => (cell.mine ? [i] : []))
		const body = new T.InstancedMesh(mineGeometry, mineMaterial, cells.length)
		const spikes = new T.InstancedMesh(spikeGeometry, spikeMaterial, cells.length * SPIKES)
		body.castShadow = spikes.castShadow = true
		body.frustumCulled = spikes.frustumCulled = false
		const br = Math.floor(blast / cols)
		const bc = blast % cols
		cells.forEach((i, k) => body.setColorAt(k, new T.Color(i === blast ? 0xff4d5e : 0x3a3550)))
		const start = cells.map((i) => (o.still ? t : t + 0.12 + gap(i, br, bc) * 0.05))
		scene.add(body, spikes)
		mines = { body, spikes, cells, start, blast }
	}

	const startWave = (r: number, c: number, color: number, strength: number) => {
		if (o.still) return
		wave = { start: o.now(), x: x0 + c * px + w / 2, z: z0 + r * pz + d / 2, color, strength }
		ringMaterial.color.set(color)
	}

	// Scratch objects for per-frame matrices.
	const m = new T.Matrix4()
	const q = new T.Quaternion()
	const pos = new T.Vector3()
	const size = new T.Vector3()
	const colour = new T.Color()
	const base = new T.Color(BLOCK)
	const capBase = new T.Color(CAP)
	const lit = new T.Color(HOVER)
	const won = new T.Color(WON)
	const up = new T.Vector3(0, 1, 0)
	const directions = Array.from({ length: SPIKES }, (_, k) => {
		// Twelve spikes spread evenly over the ball (an icosahedron's corners).
		const phi = (1 + Math.sqrt(5)) / 2
		const v = [
			[-1, phi, 0],
			[1, phi, 0],
			[-1, -phi, 0],
			[1, -phi, 0],
			[0, -1, phi],
			[0, 1, phi],
			[0, -1, -phi],
			[0, 1, -phi],
			[phi, 0, -1],
			[phi, 0, 1],
			[-phi, 0, -1],
			[-phi, 0, 1]
		][k]!
		return new T.Quaternion().setFromUnitVectors(up, new T.Vector3(v[0], v[1], v[2]).normalize())
	})

	/** How far the shockwave lifts a block at (x, z) right now, as a share of block height. */
	const shock = (x: number, z: number, t: number) => {
		if (!wave) return 0
		const age = t - wave.start
		const front = age * Math.max(px, 20) * 13
		const band = Math.max(px, 20) * 1.6
		const pulse = Math.max(0, 1 - Math.abs(Math.hypot(x - wave.x, z - wave.z) - front) / band)
		return pulse * Math.max(0, 1 - age / 1.6) * wave.strength
	}

	return {
		update: (data) => {
			const { grid } = data
			const t = o.now()
			if (grid.length !== rows || (grid[0]?.length ?? 0) !== cols) rebuild(grid)
			const [or, oc] = data.origin ?? [Math.floor(rows / 2), Math.floor(cols / 2)]

			grid.flat().forEach((cell, i) => {
				if (cell.revealed !== revealed[i]) {
					const current = valueOf(lift[i]!, t)
					const delay = o.still ? 0 : gap(i, or, oc) * (cell.revealed ? 0.028 : 0.018)
					lift[i] = {
						from: current,
						to: cell.revealed ? 0 : 1,
						start: t + delay,
						dur: o.still ? 0 : cell.revealed ? 0.22 : 0.5,
						back: !cell.revealed
					}
					revealed[i] = cell.revealed
				}
				const wantFlag = cell.flagged && !cell.revealed
				if (wantFlag && !flags.has(i)) {
					const group = new T.Group()
					const pole = new T.Mesh(poleGeometry, poleMaterial)
					const cloth = new T.Mesh(pennantGeometry, pennantMaterial)
					pole.castShadow = cloth.castShadow = true
					group.add(pole, cloth)
					scene.add(group)
					flags.set(i, { group, pennant: cloth, born: t, phase: Math.random() * 6 })
				} else if (!wantFlag && flags.has(i)) removeFlag(i)
			})

			if (data.status !== status) {
				const blast = or * cols + oc
				if (data.status === "lost") {
					spawnMines(grid, blast, t)
					startWave(or, oc, 0xff8a3d, 1.3)
				} else if (data.status === "won") startWave(or, oc, 0x5be38a, 0.8)
				else clearMines()
				status = data.status
			}
			hovered = data.hovered && status !== "won" && status !== "lost" ? data.hovered.r * cols + data.hovered.c : -1
		},

		relayout: measure,

		frame: (time, dt) => {
			if (!blocks || !caps) return false
			const t = o.still ? time + 100 : time
			const H = height()
			let moving = false

			for (let i = 0; i < lift.length; i++) {
				const tw = lift[i]!
				const v = valueOf(tw, t)
				if (t < tw.start + tw.dur) moving = true
				const target = i === hovered && !revealed[i] ? 1 : 0
				const h = hover[i]!
				const next = o.still ? target : h + (target - h) * Math.min(1, dt * 18)
				if (Math.abs(next - h) > 0.002) moving = true
				hover[i] = next
				const x = centreX(i)
				const z = centreZ(i)
				const lifted = shock(x, z, time) * H
				const top = H * v * (1 + next * 0.35)
				if (v < 0.01) size.set(0, 0, 0)
				else size.set(w * 0.9, top, d * 0.9)
				m.compose(pos.set(x, lifted, z), q.identity(), size)
				blocks.setMatrixAt(i, m)
				if (v >= 0.01) size.set(w * 0.62, H * 0.12, d * 0.62)
				m.compose(pos.set(x, lifted + top, z), q.identity(), size)
				caps.setMatrixAt(i, m)
				colour.copy(base).lerp(lit, next * 0.6)
				if (status === "won") colour.lerp(won, 0.5)
				blocks.setColorAt(i, colour)
				colour.copy(capBase).lerp(lit, next)
				if (status === "won") colour.lerp(won, 0.6)
				caps.setColorAt(i, colour)
				const flag = flags.get(i)
				if (flag) {
					const pop = o.still ? 1 : easeOutBack((time - flag.born) / 0.3)
					flag.group.position.set(x - w * 0.12, lifted + top + H * 0.12, z + d * 0.12)
					flag.group.scale.setScalar(Math.max(0.001, pop))
					const pole = flag.group.children[0]!
					pole.scale.set(w * 0.04, w * 0.85, w * 0.04)
					// The pennant streams right, tipped toward the viewer so it shows from above.
					flag.pennant.scale.set(w * 0.55 * (o.still ? 1 : 0.88 + Math.sin(time * 7 + flag.phase) * 0.12), w * 0.5, 1)
					flag.pennant.position.set(0, w * 0.52, 0)
					flag.pennant.rotation.set(-0.7, o.still ? 0.15 : 0.15 + Math.sin(time * 4.5 + flag.phase) * 0.3, 0)
				}
			}
			for (const mesh of [blocks, caps]) {
				mesh.instanceMatrix.needsUpdate = true
				if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
			}
			if (flags.size && !o.still) moving = true

			if (mines) {
				const r = w * 0.24
				mines.cells.forEach((i, k) => {
					const pop = easeOutBack((t - mines!.start[k]!) / 0.35)
					if (t < mines!.start[k]! + 0.35) moving = true
					const s = Math.max(0.0001, pop) * r
					const spin = o.still ? 0 : time * 0.6 + k
					q.setFromAxisAngle(up, spin)
					m.compose(pos.set(centreX(i), r * 1.25 * Math.max(0, pop), centreZ(i)), q, size.set(s, s, s))
					mines!.body.setMatrixAt(k, m)
					for (let j = 0; j < SPIKES; j++) {
						const spike = new T.Quaternion().copy(q).multiply(directions[j]!)
						m.compose(pos, spike, size)
						mines!.spikes.setMatrixAt(k * SPIKES + j, m)
					}
				})
				mines.body.instanceMatrix.needsUpdate = true
				mines.spikes.instanceMatrix.needsUpdate = true
				if (!o.still) moving = true
			}

			if (wave) {
				const age = time - wave.start
				const radius = age * Math.max(px, 20) * 13
				ring.visible = age < 1.2
				ring.position.set(wave.x, H + 1, wave.z)
				ring.scale.setScalar(Math.max(1, radius))
				ringMaterial.opacity = Math.max(0, 0.75 * (1 - age / 1.2)) * Math.min(1, wave.strength)
				if (age > 1.7) {
					wave = null
					ring.visible = false
				}
				moving = true
			}
			return moving
		},

		dispose: () => {
			for (const i of [...flags.keys()]) removeFlag(i)
			clearMines()
			blocks?.dispose()
			caps?.dispose()
			disposeTree(scene)
			for (const g of [blockGeometry, poleGeometry, pennantGeometry, mineGeometry, spikeGeometry]) g.dispose()
		}
	}
}
