<script lang="ts">
	import type { Snippet } from "svelte"

	interface Props {
		/** Shown beside the "Debug" label. */
		status: string
		/** Label and value pairs, one per line. */
		rows?: ReadonlyArray<readonly [label: string, value: string | number]>
		onReset?: () => void
		children?: Snippet
	}

	let { status, rows = [], onReset, children }: Props = $props()
</script>

<div
	class="arc-panel tone-yellow fixed top-20 right-4 z-40 max-h-[calc(100vh-6rem)] w-72 space-y-1 overflow-y-auto p-3 text-lg leading-tight"
	data-debug-panel
>
	<div class="flex justify-between gap-2">
		<span class="font-pixel-label text-[0.5rem] text-neon-yellow">Debug</span>
		<span class="truncate">{status}</span>
	</div>
	{#each rows as [label, value] (label)}
		<div class="flex justify-between gap-2"><span class="text-dim">{label}</span><span class="text-right">{value}</span></div>
	{/each}
	{@render children?.()}
	{#if onReset}
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={onReset}>Reset</button>
	{/if}
</div>
