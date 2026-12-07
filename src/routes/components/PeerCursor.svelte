<script lang="ts">
	/**
	 * The other player's pointer, drawn over a board: a square dot with their name beside it. Fill the board
	 * with this (it covers its positioned parent); `x` and `y` are fractions of that box.
	 */
	interface Props {
		x: number
		y: number
		name: string
		/** A short mark before the name, such as their piece or seat. */
		tag?: string
		/** The tone class that colours the dot and tag. */
		tone?: string
	}

	let { x, y, name, tag, tone = "tone-cyan" }: Props = $props()

	// Past the board's right half the label sits on the dot's left, so it isn't cut off at the edge.
	const flip = $derived(x > 0.6)
</script>

<div class="pointer-events-none absolute inset-0 z-40" aria-hidden="true" data-peer-cursor>
	<div
		class={`absolute flex items-center gap-1.5 transition-[left,top] duration-75 ease-linear ${flip ? "flex-row-reverse" : ""} ${tone}`}
		style={`left:${x * 100}%; top:${y * 100}%; transform:translate(${flip ? "calc(-100% + 5px)" : "-5px"},-50%);`}
	>
		<div class="size-2.5 shrink-0 border-2 border-black bg-(--tone)" data-cursor-dot></div>
		<div class="flex items-center gap-1.5 border-2 border-black bg-ink/85 px-1.5 py-0.5 text-base leading-none whitespace-nowrap text-phosphor">
			{#if tag}<span class="font-pixel text-[0.5rem] text-(--tone)">{tag}</span>{/if}
			<span>{name}</span>
		</div>
	</div>
</div>
