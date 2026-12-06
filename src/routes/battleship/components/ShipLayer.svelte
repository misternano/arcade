<script lang="ts" module>
	export type { GhostShip, ShipOnBoard } from "../lib/shipScene"
</script>

<script lang="ts">
	import type { GhostShip, ShipOnBoard } from "../lib/shipScene"
	import { onMount, untrack } from "svelte"

	interface Props {
		ships: ReadonlyArray<ShipOnBoard>
		ghost?: GhostShip | null
		/** Called once three.js is running (true) or could not start (false). */
		onReady?: (ok: boolean) => void
	}

	let { ships, ghost = null, onReady }: Props = $props()

	type Apply = (ships: ReadonlyArray<ShipOnBoard>, ghost: GhostShip | null) => void

	let host = $state<HTMLDivElement>()
	let sync = $state<Apply | null>(null)

	$effect(() => {
		const list = ships
		const g = ghost
		const apply = sync
		if (apply) untrack(() => apply(list, g))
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
