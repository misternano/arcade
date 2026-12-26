<script lang="ts" module>
	/** Where the window was dragged to (its top left corner), kept from game to game. Null: the top right. */
	let place = $state<{ x: number; y: number } | null>(null)
</script>

<script lang="ts">
	import { onMount, type Snippet } from "svelte"
	import { X } from "@lucide/svelte"
	import { turnDebugOff } from "#lib/debug.ts"

	/** The debug menu, as a small window: drag it by its bar; the X turns debug off everywhere. */
	interface Props {
		/** The first line. */
		status: string
		/** Label and value pairs, one per line. */
		rows?: ReadonlyArray<readonly [label: string, value: string | number]>
		onReset?: () => void
		children?: Snippet
	}

	let { status, rows = [], onReset, children }: Props = $props()

	const MARGIN = 8
	let win = $state<HTMLElement>()
	/** Where the bar was picked up, measured from the window's corner. */
	let grip: { x: number; y: number } | null = null

	/** Moves the window, keeping all of it on the screen. */
	const moveTo = (x: number, y: number) => {
		if (!win) return
		const page = document.documentElement
		place = {
			x: Math.max(MARGIN, Math.min(x, page.clientWidth - win.offsetWidth - MARGIN)),
			y: Math.max(MARGIN, Math.min(y, page.clientHeight - win.offsetHeight - MARGIN))
		}
	}
	const stayInside = () => place && moveTo(place.x, place.y)
	onMount(stayInside)

	const onGrab = (e: PointerEvent & { currentTarget: HTMLElement }) => {
		if (!win || e.button || (e.target as Element).closest("button")) return
		const box = win.getBoundingClientRect()
		grip = { x: e.clientX - box.left, y: e.clientY - box.top }
		e.currentTarget.setPointerCapture(e.pointerId)
	}
	const onDrag = (e: PointerEvent) => grip && moveTo(e.clientX - grip.x, e.clientY - grip.y)
	const onDrop = () => (grip = null)
</script>

<svelte:window onresize={stayInside} />

<section
	bind:this={win}
	class={`arc-panel tone-yellow fixed z-[60] flex max-h-[calc(100dvh-1rem)] w-72 max-w-[calc(100vw-1rem)] flex-col text-lg leading-tight ${place ? "" : "top-20 right-4"}`}
	style={place ? `left:${place.x}px;top:${place.y}px;` : undefined}
	aria-label="Debug"
	data-debug-panel
>
	<div
		class="flex shrink-0 cursor-grab touch-none items-center gap-2.5 border-b-2 border-black bg-(--tone) p-1 pl-2.5 text-ink select-none active:cursor-grabbing"
		role="presentation"
		onpointerdown={onGrab}
		onpointermove={onDrag}
		onpointerup={onDrop}
		onpointercancel={onDrop}
		data-debug-bar
	>
		<span class="font-pixel-label text-[0.55rem]">Debug</span>
		<span class="ridges h-2.5 flex-1" aria-hidden="true"></span>
		<button
			type="button"
			class="grid size-6 shrink-0 place-items-center border-2 border-black bg-ink text-(--tone) hover:bg-neon-red hover:text-ink"
			onclick={turnDebugOff}
			title="Turn debug off"
			aria-label="Turn debug off"
			data-debug-close
		>
			<X size={13} strokeWidth={4} />
		</button>
	</div>

	<div class="min-h-0 space-y-1 overflow-y-auto p-3">
		<p class="truncate text-phosphor">{status}</p>
		{#each rows as [label, value] (label)}
			<div class="flex justify-between gap-2"><span class="text-dim">{label}</span><span class="text-right">{value}</span></div>
		{/each}
		{@render children?.()}
		{#if onReset}
			<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={onReset}>Reset</button>
		{/if}
	</div>
</section>

<style>
	/* What an old window's title bar is made of. */
	.ridges {
		background: repeating-linear-gradient(to bottom, #000 0 2px, transparent 2px 4px);
	}
</style>
