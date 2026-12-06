<script lang="ts">
	import { onMount } from "svelte"
	import type { CoinSlot } from "#lib/coinSlot.svelte.ts"
	import { tokens, topUpIfLow } from "#lib/wallet.ts"
	import Token from "./Token.svelte"

	/**
	 * "Insert coin": covers a game board until the player pays the entry fee or picks free play. Shows
	 * while the slot is waiting; place it inside a `relative` box over the board.
	 */
	interface Props {
		slot: CoinSlot;
		fee: number;
		/** What a win pays, e.g. "Win 30" or "2 tokens per apple". */
		prize: string;
		/** Accent, a tone-* class. */
		tone?: string;
		/** Runs once a round has been paid for or started free. */
		onstart?: () => void;
	}

	let { slot, fee, prize, tone = "tone-yellow", onstart }: Props = $props()

	let mounted = $state(false)
	onMount(() => (mounted = true))

	// Waiting for a coin is a safe moment to top up a player who has run low (nothing is in play).
	$effect(() => {
		if (mounted && slot.waiting) topUpIfLow()
	})

	const short = $derived(mounted && $tokens < fee)

	const play = () => {
		if (slot.insert(fee)) onstart?.()
	}
	const free = () => {
		slot.free()
		onstart?.()
	}
</script>

{#if slot.waiting}
	<div class="absolute inset-0 z-30 grid place-items-center p-3" data-coin-gate>
		<div class="absolute inset-0 bg-ink/75"></div>
		<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${tone}`}>
			<p class="font-pixel-label text-[0.5rem] text-(--tone)"><span class="animate-blink">Insert coin</span></p>
			<p class="mt-3 flex items-center justify-center gap-2 text-2xl leading-none text-phosphor">
				<Token size={18} class="fill-neon-yellow" /> Entry {fee}
			</p>
			<p class="mt-1 text-lg leading-tight text-neon-lime">{prize}</p>

			<button type="button" class="arc-btn tone-yellow mt-4 w-full" onclick={play} disabled={short}>
				Play · {fee} tokens
			</button>
			{#if short}
				<p class="mt-2 text-base leading-tight text-neon-red">You need {fee} tokens. Try free play or a cheaper game.</p>
			{/if}
			<button type="button" class="arc-btn arc-btn-ghost tone-violet mt-2 w-full" onclick={free}>Free play</button>
			<p class="mt-2 text-base leading-tight text-faint">Free play pays nothing.</p>
		</div>
	</div>
{/if}
