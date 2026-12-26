<script lang="ts">
	import type { Snippet } from "svelte"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { SceneFactory } from "#lib/three/overlay.ts"
	import type { PiecesData } from "#lib/three/pieces.ts"
	import { pointerWithin } from "#lib/gameRoom.svelte.ts"
	import PeerCursor from "./PeerCursor.svelte"

	/**
	 * An 8 × 8 board for Reversi, Checkers and Chess: clickable squares (each `data-cell="r:c"` in the game's
	 * own coordinates), move hints, and the game's 3D pieces drawn over it. `flipped` turns it round for the
	 * player at the top (Black, say), so everyone plays up the screen. Until the 3D layer is drawing, `piece`
	 * draws a flat stand-in on each square. It takes the width of the nearest `@container`, up to 34rem.
	 */
	interface Props {
		/** Board colours: green felt, or light and dark squares. */
		theme: "felt" | "checkers" | "chess"
		flipped?: boolean
		/** Squares that can be clicked right now. */
		clickable?: (r: number, c: number) => boolean
		onCell: (r: number, c: number) => void
		/** Where the picked piece (or the player) can go: a dot, or a ring when it takes something. */
		targets?: ReadonlyMap<string, "move" | "take">
		/** The last move's squares, tinted. */
		trail?: ReadonlySet<string>
		selected?: string | null
		/** A square to glow red (a king in check). */
		danger?: string | null
		/** File and rank letters round the edge (chess). */
		labels?: boolean
		load: () => Promise<SceneFactory<PiecesData>>
		scene: PiecesData
		/** A flat stand-in for the piece on a square, shown until (or unless) 3D is drawing. */
		piece: Snippet<[string]>
		/** The other player's pointer, in board fractions of the game's own orientation. */
		peer?: { x: number; y: number; name: string; tag: string; tone: string } | null
		onAim?: (x: number, y: number) => void
		onUnaim?: () => void
		/** Overlays over the board (coin gate, result card, pickers). */
		children?: Snippet
	}

	let {
		theme,
		flipped = false,
		clickable = () => true,
		onCell,
		targets = new Map(),
		trail = new Set(),
		selected = null,
		danger = null,
		labels = false,
		load,
		scene,
		piece,
		peer = null,
		onAim,
		onUnaim,
		children
	}: Props = $props()

	const order = $derived(flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7])
	let grid = $state<HTMLDivElement>()
	let solid = $state(false)

	const dark = (r: number, c: number) => (r + c) % 2 === 1
	const squareClass = (r: number, c: number) => {
		if (theme === "felt") return "bg-[#1d7a4f]"
		if (theme === "checkers") return dark(r, c) ? "bg-[#2f2864]" : "bg-[#b8aee8]"
		return dark(r, c) ? "bg-[#5b4fa3]" : "bg-[#d8cdf5]"
	}

	const onMove = (e: PointerEvent) => {
		if (!grid || !onAim) return
		const at = pointerWithin(e, grid)
		if (at) onAim(flipped ? 1 - at.x : at.x, flipped ? 1 - at.y : at.y)
	}

	const FILES = "abcdefgh"
</script>

<div class="relative w-[min(100cqw,34rem)] select-none">
	<div class={`arc-panel relative p-2 sm:p-3 ${theme === "felt" ? "tone-lime bg-[#0f3d28]" : theme === "checkers" ? "tone-pink" : "tone-violet"}`}>
		<div
			bind:this={grid}
			class={`relative grid aspect-square grid-cols-8 ${theme === "felt" ? "gap-[2px] bg-[#0b2e1e] p-[2px]" : ""}`}
			role="grid"
			aria-label="Board"
			tabindex="-1"
			onpointermove={onMove}
			onpointerleave={() => onUnaim?.()}
		>
			{#each order as r (r)}
				{#each order as c (c)}
					{@const key = `${r}:${c}`}
					{@const target = targets.get(key)}
					{@const can = clickable(r, c)}
					<button
						type="button"
						class={`relative grid aspect-square place-items-center outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-neon-yellow ${squareClass(r, c)} ${can ? "cursor-pointer" : "cursor-default"}`}
						data-cell={key}
						data-target={target}
						aria-disabled={!can}
						aria-label={`${FILES[c]}${8 - r}${target ? (target === "take" ? ", take" : ", move here") : ""}`}
						onclick={() => can && onCell(r, c)}
						tabindex={can ? 0 : -1}
					>
						{#if trail.has(key)}<span class="absolute inset-0 bg-neon-yellow/30" aria-hidden="true"></span>{/if}
						{#if selected === key}<span class="absolute inset-0 bg-neon-cyan/35 ring-2 ring-neon-cyan ring-inset" aria-hidden="true"></span>{/if}
						{#if danger === key}<span class="danger absolute inset-0" aria-hidden="true"></span>{/if}
						{#if !solid}{@render piece(key)}{/if}
						{#if target === "move"}
							<span class="absolute size-[30%] rounded-full bg-ink/45 ring-2 ring-neon-yellow/70" aria-hidden="true"></span>
						{:else if target === "take"}
							<span class="absolute inset-[6%] rounded-full ring-4 ring-neon-red/80" aria-hidden="true"></span>
						{/if}
						{#if labels && c === order[0]}
							<span class={`absolute top-0.5 left-1 font-pixel text-[0.45rem] leading-none sm:text-[0.5rem] ${dark(r, c) ? "text-[#d8cdf5]" : "text-[#5b4fa3]"}`} aria-hidden="true">{8 - r}</span>
						{/if}
						{#if labels && r === order[7]}
							<span class={`absolute right-1 bottom-0.5 font-pixel text-[0.45rem] leading-none sm:text-[0.5rem] ${dark(r, c) ? "text-[#d8cdf5]" : "text-[#5b4fa3]"}`} aria-hidden="true">{FILES[c]}</span>
						{/if}
					</button>
				{/each}
			{/each}

			{#if grid}
				<!-- The pieces in 3D; the layer reaches above and right of the board for their height. -->
				<Scene3D {load} data={scene} anchor={grid} class="absolute z-20" style="inset: -90px -40px 0 0;" onReady={(ok) => (solid = ok)} />
			{/if}

			{#if peer}
				<PeerCursor x={flipped ? 1 - peer.x : peer.x} y={flipped ? 1 - peer.y : peer.y} name={peer.name} tag={peer.tag} tone={peer.tone} />
			{/if}
		</div>

		{@render children?.()}
	</div>
</div>

<style>
	.danger {
		background: radial-gradient(circle, rgb(255 77 94 / 0.85) 0 30%, rgb(255 77 94 / 0.25) 70%, transparent 72%);
		animation: dangerPulse 0.9s ease-in-out infinite alternate;
	}

	@keyframes dangerPulse {
		from {
			opacity: 0.6;
		}
		to {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.danger {
			animation: none;
		}
	}
</style>
