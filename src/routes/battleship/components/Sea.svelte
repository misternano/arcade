<script lang="ts">
	import { ROWS, SIZE, coord } from "../lib/game"
	import type { CellLook } from "../lib/view"

	interface Props {
		label: string
		look: (r: number, c: number) => CellLook
		/** Makes cells buttons. Omit for a read-only sea. */
		onCell?: (r: number, c: number) => void
		onHover?: (cell: readonly [number, number] | null) => void
		isDisabled?: (r: number, c: number) => boolean
		small?: boolean
	}

	let { label, look, onCell, onHover, isDisabled, small = false }: Props = $props()

	const idx = Array.from({ length: SIZE }, (_, i) => i)

	const describe = (r: number, c: number, l: CellLook) =>
		`${coord(r, c)}${l.sunk ? ", sunk" : l.hit ? ", hit" : l.miss ? ", miss" : l.ship ? ", ship" : ""}`
</script>

<div
	class={`grid gap-px ${small ? "[--c:1.1rem] sm:[--c:1.3rem]" : "[--c:min(2.4rem,calc((100vw-4.5rem)/11))]"}`}
	style="grid-template-columns: repeat(11, var(--c)); grid-template-rows: repeat(11, var(--c));"
	role="group"
	aria-label={label}
	onpointerleave={() => onHover?.(null)}
>
	<span></span>
	{#each idx as c (c)}
		<span class={`grid place-items-center font-pixel text-faint ${small ? "text-[0.4rem]" : "text-[0.45rem] sm:text-[0.55rem]"}`} aria-hidden="true">{c + 1}</span>
	{/each}
	{#each idx as r (r)}
		<span class={`grid place-items-center font-pixel text-faint ${small ? "text-[0.4rem]" : "text-[0.45rem] sm:text-[0.55rem]"}`} aria-hidden="true">{ROWS[r]}</span>
		{#each idx as c (c)}
			{@const l = look(r, c)}
			{@const cls = `relative grid place-items-center border border-line/45
				${l.preview === "ok" ? "bg-neon-yellow/45" : l.preview === "bad" ? "bg-neon-red/45" : l.sunk ? "bg-neon-red/25" : l.ship ? "bg-neon-blue/35 shadow-[inset_-2px_-2px_0_rgb(0_0_0/0.35),inset_2px_2px_0_rgb(255_255_255/0.15)]" : "bg-ink"}
				${l.last ? "outline-2 -outline-offset-2 outline-neon-yellow" : ""}`}
			{#snippet mark()}
				{#if l.hit}
					<span class={`block size-[55%] rotate-45 bg-neon-red shadow-[0_0_8px_var(--color-neon-red)] ${l.last ? "animate-pop-in" : ""}`}></span>
				{:else if l.miss}
					<span class="block size-[22%] bg-dim/70"></span>
				{/if}
			{/snippet}
			{#if onCell}
				{@const disabled = isDisabled?.(r, c) ?? false}
				<button
					type="button"
					class={`${cls} ${disabled ? "cursor-default" : "cursor-crosshair hover:bg-neon-blue/25 focus-visible:bg-neon-blue/25"}`}
					aria-label={describe(r, c, l)}
					{disabled}
					data-cell={coord(r, c)}
					onclick={() => onCell(r, c)}
					onpointerenter={() => onHover?.([r, c])}
					onfocus={() => onHover?.([r, c])}
				>
					{@render mark()}
				</button>
			{:else}
				<span class={cls} aria-label={describe(r, c, l)}>{@render mark()}</span>
			{/if}
		{/each}
	{/each}
</div>
