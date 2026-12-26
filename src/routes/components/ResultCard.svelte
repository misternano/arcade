<script lang="ts">
	import type { Snippet } from "svelte"
	import type { CoinSlot } from "#lib/coinSlot.svelte.ts"
	import Token from "./Token.svelte"

	/** How a round went (or that it is paused), over the screen it was played on, and the way on from there. */
	interface Props {
		title: string
		/** Accent, a tone-* class. */
		tone: string
		line?: string
		/** The game's coin slot: after a paid round, shows what came out of it and what the next one takes. */
		coin?: CoinSlot
		fee?: number
		/** Tokens won without a coin: for beating someone online. */
		bonus?: number
		/** Milliseconds to leave the last move on show first. */
		delay?: number
		/** What the button says. */
		button?: string
		onagain: () => void
		disabled?: boolean
		children?: Snippet
	}

	let { title, tone, line, coin, fee = 0, bonus = 0, delay = 900, button = "Play Again", onagain, disabled = false, children }: Props = $props()

	const paid = $derived(coin?.paid ?? false)
	const won = $derived(paid ? (coin?.won ?? 0) : bonus)
</script>

<div class="result absolute inset-0 z-30 grid place-items-center p-3" style={`--wait:${delay}ms`} data-result>
	<div class="absolute inset-0 bg-ink/60"></div>
	<div class={`card arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${tone}`}>
		<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">{title}</h2>
		{#if line}<p class="mt-3 text-2xl leading-tight text-dim">{line}</p>{/if}
		{@render children?.()}
		{#if paid || won}
			<p class={`mt-3 flex items-center justify-center gap-1.5 text-xl leading-none ${won ? "text-neon-lime" : "text-neon-red"}`}>
				<Token size={14} class="fill-current" />
				{won ? `+${won}` : `−${fee}`} tokens
			</p>
		{/if}
		<button type="button" class="arc-btn tone-yellow mt-5" onclick={onagain} {disabled}>{button}{paid ? ` · ${fee}` : ""}</button>
	</div>
</div>

<style>
	.result {
		animation: result-in 0s linear var(--wait) both;
	}

	.card {
		animation-delay: var(--wait);
	}

	@keyframes result-in {
		from {
			visibility: hidden;
		}
		to {
			visibility: visible;
		}
	}
</style>
