<script lang="ts" module>
	export type { GhostShip, ShipOnBoard, ShotOnBoard } from "../lib/shipScene"
</script>

<script lang="ts">
	import type { GhostShip, ShipOnBoard, ShotOnBoard } from "../lib/shipScene"
	import { onMount, untrack } from "svelte"

	interface Props {
		ships: ReadonlyArray<ShipOnBoard>
		ghost?: GhostShip | null
		/** The latest shot into this board, for its shell and splash or explosion. */
		shot?: ShotOnBoard | null
		/** Called once three.js is running (true) or could not start (false). */
		onReady?: (ok: boolean) => void
	}

	let { ships, ghost = null, shot = null, onReady }: Props = $props()

	type Apply = (ships: ReadonlyArray<ShipOnBoard>, ghost: GhostShip | null, shot: ShotOnBoard | null) => void

	let host = $state<HTMLDivElement>()
	let sync = $state<Apply | null>(null)

	$effect(() => {
		const list = ships
		const g = ghost
		const s = shot
		const apply = sync
		if (apply) untrack(() => apply(list, g, s))
	})

	onMount(() => {
		let stopped = false
		let stop = () => {}

		;(async () => {
			try {
				const T = await import("three")
				const { createShipScene } = await import("../lib/shipScene")
				if (stopped || !host) return
				const scene = createShipScene(T, host)
				sync = scene.apply
				stop = () => {
					sync = null
					scene.dispose()
				}
				onReady?.(true)
			} catch {
				onReady?.(false)
			}
		})()

		return () => {
			stopped = true
			stop()
		}
	})
</script>

<div bind:this={host} class="h-full w-full" aria-hidden="true"></div>
