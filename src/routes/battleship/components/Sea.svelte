<script lang="ts">
	import { ROWS, SIZE, coord } from "../lib/game"
	import { SCENE_MARGIN } from "../lib/sceneFrame"
	import type { CellLook } from "../lib/view"
	import ShipLayer, { type GhostShip, type ShipOnBoard, type ShotOnBoard } from "./ShipLayer.svelte"
	import { PeerCursor } from "../../components"

	interface Props {
		label: string
		look: (r: number, c: number) => CellLook
		/** Makes cells buttons. Omit for a read-only sea. */
		onCell?: (r: number, c: number) => void
		onHover?: (cell: readonly [number, number] | null) => void
		isDisabled?: (r: number, c: number) => boolean
		small?: boolean
		/** Ships drawn as 3D models over the water. Without them, ship cells are shaded flat. */
		ships?: ReadonlyArray<ShipOnBoard>
		/** A see-through ship following the pointer while placing. */
		ghost?: GhostShip | null
		/** The latest shot into this sea, animated as a shell landing. */
		shot?: ShotOnBoard | null
		/** The pointer over the 10 × 10 cells, as fractions of them; null once it leaves them. */
		onAim?: (at: { x: number; y: number } | null) => void
		/** Another player's pointer to draw over the cells, in the same fractions. */
		peer?: { x: number; y: number; name: string; tag?: string; tone?: string } | null
	}

	let { label, look, onCell, onHover, isDisabled, small = false, ships, ghost = null, shot = null, onAim, peer = null }: Props = $props()

	/** Covers just the cells (not the row and column labels), so both players' boards measure alike. */
	let cellsEl = $state<HTMLDivElement>()
	const aim = (e: PointerEvent) => {
		if (!onAim || !cellsEl) return
		const rect = cellsEl.getBoundingClientRect()
		const x = (e.clientX - rect.left) / rect.width
		const y = (e.clientY - rect.top) / rect.height
		onAim(rect.width > 0 && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null)
	}

	/** True once the 3D layer is drawing; until then (or if WebGL is unavailable) ship cells stay shaded. */
	let models = $state(false)

	const idx = Array.from({ length: SIZE }, (_, i) => i)

	// The 3D layer's edges, in cells (plus the 1px gaps between them) past the board.
	const reach = (cells: number) => `calc((var(--c) + 1px) * -${cells})`
	const layerInset = `${reach(SCENE_MARGIN.top)} ${reach(SCENE_MARGIN.right)} ${reach(SCENE_MARGIN.bottom)} ${reach(SCENE_MARGIN.left)}`

	const describe = (r: number, c: number, l: CellLook) =>
		`${coord(r, c)}${l.sunk ? ", sunk" : l.hit ? ", hit" : l.miss ? ", miss" : l.ship ? ", ship" : ""}`
</script>

<div
	class={`relative isolate grid gap-px ${small ? "[--c:1.1rem] sm:[--c:1.3rem]" : "[--c:min(2.4rem,calc((100vw-4.5rem)/11))]"}`}
	style="grid-template-columns: repeat(11, var(--c)); grid-template-rows: repeat(11, var(--c));"
	role="group"
	aria-label={label}
	onpointermove={aim}
	onpointerleave={() => {
		onHover?.(null)
		onAim?.(null)
	}}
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
				${l.preview === "ok" ? "bg-neon-yellow/45" : l.preview === "bad" ? "bg-neon-red/45" : l.sunk ? (models ? "bg-neon-red/10" : "bg-neon-red/25") : l.ship && models ? "bg-ink" : l.ship ? "bg-neon-blue/35 shadow-[inset_-2px_-2px_0_rgb(0_0_0/0.35),inset_2px_2px_0_rgb(255_255_255/0.15)]" : "bg-ink"}
				${l.last ? "outline-2 -outline-offset-2 outline-neon-yellow" : ""}`}
			{#snippet mark()}
				{#if l.hit}
					<!-- Smaller over a 3D ship, so its fire shows. -->
					<span
						class={`relative z-20 block rotate-45 bg-neon-red shadow-[0_0_8px_var(--color-neon-red)] ${models && (l.ship || l.sunk) ? "size-[26%] opacity-80" : "size-[55%]"} ${l.last ? "animate-pop-in" : ""}`}
					></span>
				{:else if l.miss}
					<span class="relative z-20 block size-[22%] bg-dim/70"></span>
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

	{#if ships}
		<!-- Over the 10 × 10 cells, reaching past the edges for leaning masts and smoke;
			above the water and below the hit and miss marks. -->
		<div class="pointer-events-none absolute z-10" style="grid-column: 2 / span 10; grid-row: 2 / span 10; inset: {layerInset};">
			<ShipLayer {ships} {ghost} {shot} onReady={(ok) => (models = ok)} />
		</div>
	{/if}

	<div bind:this={cellsEl} class="pointer-events-none absolute inset-0" style="grid-column: 2 / span 10; grid-row: 2 / span 10;" aria-hidden="true">
		{#if peer}
			<PeerCursor x={peer.x} y={peer.y} name={peer.name} tag={peer.tag} tone={peer.tone} />
		{/if}
	</div>
</div>
