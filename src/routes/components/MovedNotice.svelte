<script lang="ts">
	import { onMount } from "svelte"
	import { NEW_HOST, OLD_HOST } from "#lib/moved.ts"

	/** Greets a player who came through the arcade's old address, so they update their bookmark. */
	interface Props {
		onclose: () => void
	}

	let { onclose }: Props = $props()

	let dialog = $state<HTMLDivElement>()
	onMount(() => dialog?.focus({ preventScroll: true }))
</script>

<!-- Caught before the page gets them, so no key starts the game behind the notice. -->
<svelte:window
	onkeydowncapture={(e) => {
		e.stopPropagation()
		if (e.key !== "Escape" && e.key !== "Enter") return
		e.preventDefault()
		onclose()
	}}
/>

<div class="fixed inset-0 z-[70] grid place-items-center overflow-y-auto p-4" data-moved-notice>
	<div class="fixed inset-0 bg-ink/90 backdrop-blur-sm" role="presentation" onclick={onclose}></div>
	<div
		class="arc-panel tone-yellow animate-pop-in relative w-full max-w-md p-5 text-center outline-none sm:p-6"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		bind:this={dialog}
		aria-labelledby="moved-title"
		aria-describedby="moved-text"
	>
		<p class="font-pixel-label text-[0.5rem] text-(--tone)">New address</p>
		<h2 id="moved-title" class="arc-title mt-4 text-sm text-phosphor normal-case sm:text-lg">{NEW_HOST}</h2>
		<p id="moved-text" class="mt-3 text-xl leading-snug text-balance text-dim">Got {OLD_HOST} bookmarked? Switch it to this one.</p>
		<button type="button" class="arc-btn mt-5 w-full" onclick={onclose}>Got it</button>
	</div>
</div>
