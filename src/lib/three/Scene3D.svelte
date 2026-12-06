<script lang="ts" generics="D">
	import { onMount, untrack } from "svelte"
	import type { OverlayOptions, SceneFactory } from "./overlay"

	interface Props {
		/** Loads the game's scene module (keep it a dynamic import so three.js stays out of the page bundle). */
		load: () => Promise<SceneFactory<D>>
		data: D
		/** The board the scene measures its cells in. */
		anchor?: HTMLElement | null
		options?: OverlayOptions
		/** Called once three.js is drawing (true) or could not start (false). */
		onReady?: (ok: boolean) => void
		class?: string
		style?: string
	}

	let { load, data, anchor = null, options, onReady, class: className = "", style = "" }: Props = $props()

	let host = $state<HTMLDivElement>()
	let push = $state<((data: D) => void) | null>(null)

	$effect(() => {
		const next = data
		const apply = push
		if (apply) untrack(() => apply(next))
	})

	onMount(() => {
		let stopped = false
		let stop = () => {}
		;(async () => {
			try {
				const [T, { createOverlay }, factory] = await Promise.all([import("three"), import("./overlay"), load()])
				if (stopped || !host) return
				const layer = createOverlay(T, host, untrack(() => anchor), factory, options)
				push = layer.update
				stop = () => {
					push = null
					layer.dispose()
				}
				onReady?.(true)
			} catch (e) {
				console.error("[3D layer]", e)
				onReady?.(false)
			}
		})()
		return () => {
			stopped = true
			stop()
		}
	})
</script>

<div bind:this={host} class={`pointer-events-none ${className}`} {style} aria-hidden="true"></div>
