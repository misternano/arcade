import { positionAt } from "./race"
import type { RaceView } from "./raceScene"

/** Plays a race with no 3D: what drives the lane map until the track has loaded, or where WebGL is off. */
export const createFlatRace = (): RaceView => {
	let raf = 0
	let t = 0
	const stop = () => cancelAnimationFrame(raf)
	return {
		setField: stop,
		start: (trace, _photoAt, hooks) => {
			stop()
			t = 0
			let prev = performance.now()
			const frame = (now: number) => {
				t = Math.min(trace.duration, t + Math.min(0.05, Math.max(0, now - prev) / 1000))
				prev = now
				const positions = trace.positions.map((_, h) => positionAt(trace, h, t))
				hooks.move(positions)
				hooks.tick(t, positions)
				if (t < trace.duration) raf = requestAnimationFrame(frame)
				else hooks.done()
			}
			raf = requestAnimationFrame(frame)
		},
		skip: () => (t = Infinity),
		dispose: stop
	}
}
