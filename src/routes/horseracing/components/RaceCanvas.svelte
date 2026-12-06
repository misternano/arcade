<script lang="ts">
	import { onMount } from "svelte"
	import type { RaceView } from "../lib/raceScene"

	/** Hosts the 3D race. Loads three.js lazily and hands the view up once it is running (or null if WebGL is unavailable). */
	interface Props {
		onReady: (view: RaceView | null) => void
		class?: string
	}

	let { onReady, class: className = "" }: Props = $props()
	let host: HTMLDivElement

	onMount(() => {
		let view: RaceView | null = null
		let gone = false
		void (async () => {
			try {
				const [T, { createRaceView }] = await Promise.all([import("three"), import("../lib/raceScene")])
				if (gone) return
				view = createRaceView(T, host)
				onReady(view)
			} catch (e) {
				console.error("[horseracing] 3D view unavailable", e)
				if (!gone) onReady(null)
			}
		})()
		return () => {
			gone = true
			view?.dispose()
		}
	})
</script>

<!-- Positioned by the caller (e.g. absolute inset-0); relative by default, so the flash overlay has a box. -->
<div bind:this={host} class={`overflow-hidden ${className || "relative"}`}></div>
