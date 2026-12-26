<script lang="ts">
	import type { Snippet } from "svelte"
	import Token from "./Token.svelte"

	/** Lining up a bet: tap tokens to add them, or type it in. The button that places it goes in as a child. */
	interface Props {
		amount: number
		/** The most that can be staked. */
		max: number
		children: Snippet
	}

	let { amount = $bindable(), max, children }: Props = $props()

	/** The colours the same tokens have in Blackjack's stacks. */
	const TOKENS = [
		{ value: 1, color: "#ece8ff" },
		{ value: 5, color: "var(--color-neon-red)" },
		{ value: 25, color: "var(--color-neon-lime)" },
		{ value: 100, color: "var(--color-neon-cyan)" },
		{ value: 500, color: "var(--color-neon-violet)" }
	]

	const set = (n: number) => (amount = Math.max(0, Math.min(max, Math.floor(n || 0))))
</script>

<div class="flex flex-wrap items-center gap-2 sm:gap-3">
	<div class="flex h-10 min-w-0 grow items-center justify-between gap-1.5" role="group" aria-label="Add to the bet">
		{#each TOKENS as { value, color } (value)}
			<button type="button" class="token font-pixel" style={`--c:${color}`} onclick={() => set(amount + value)} disabled={amount >= max} aria-label={`Add ${value}`}>{value}</button>
		{/each}
		<button type="button" class="arc-btn arc-btn-ghost h-10 px-2.5 py-0" onclick={() => set(0)}>Clear</button>
		<button type="button" class="arc-btn arc-btn-ghost h-10 px-2.5 py-0" onclick={() => set(max)}>Max</button>
	</div>
	<div class="flex h-10 grow gap-2 sm:gap-3">
		<div class="relative min-w-0 grow basis-32">
			<input
				type="number"
				inputmode="numeric"
				min="0"
				{max}
				step="1"
				bind:value={amount}
				onblur={() => set(amount)}
				class="arc-input h-full w-full pr-8 pl-2.5 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
				aria-label="Bet amount"
			/>
			<Token size={16} class="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 fill-neon-yellow" />
		</div>
		{@render children()}
	</div>
</div>

<style>
	.token {
		position: relative;
		flex: 0 1 36px;
		min-width: 28px;
		aspect-ratio: 1;
		margin-bottom: 4px;
		border: 2px solid #000;
		border-radius: 50%;
		background: var(--c);
		color: #0b0916;
		font-size: 0.5rem;
		font-size-adjust: none;
		box-shadow:
			0 4px 0 0 color-mix(in srgb, var(--c) 50%, #000),
			0 4px 0 2px #000;
	}

	/* The dashed inlay round the token's edge. */
	.token::after {
		content: "";
		position: absolute;
		inset: 1px;
		border: 3px dashed rgb(255 255 255 / 0.7);
		border-radius: 50%;
	}

	.token:enabled:hover {
		filter: brightness(1.12);
	}

	.token:enabled:active {
		transform: translateY(3px);
		box-shadow:
			0 1px 0 0 color-mix(in srgb, var(--c) 50%, #000),
			0 1px 0 2px #000;
	}

	.token:disabled {
		filter: grayscale(0.7) brightness(0.6);
	}
</style>
