<script lang="ts">
	import { cardLabel, isRed, rankOf, suitOf, SUIT_SYMBOL, type Card } from "#lib/cards.ts"

	/**
	 * A playing card, `--card` wide: its face, or its back when there is no card to show. Everything on it is
	 * sized in em, one em being the card's width.
	 */
	interface Props {
		card: Card | null
		/** Turns over from its back as it appears. */
		flip?: boolean
		class?: string
	}

	let { card, flip = false, class: className = "" }: Props = $props()
</script>

{#snippet corner(rank: string, suit: string, far: boolean)}
	<span class="corner" class:far aria-hidden="true">
		<span class="rank font-pixel">{rank}</span>
		<span class="small">{suit}</span>
	</span>
{/snippet}

<div
	class={`card relative shrink-0 border-2 border-black select-none
		${card ? `bg-[#f4efe1] shadow-[3px_3px_0_#000,inset_-3px_-3px_0_rgb(0_0_0/0.12)] ${isRed(card) ? "text-[#e0234e]" : "text-ink"}` : "bg-neon-orange p-1 shadow-[3px_3px_0_#000]"}
		${flip ? "flip" : ""} ${className}`}
	role="img"
	aria-label={card ? cardLabel(card) : "Face-down card"}
	data-card={card ?? "back"}
>
	{#if card}
		{@const rank = rankOf(card)}
		{@const suit = SUIT_SYMBOL[suitOf(card)]}
		{@render corner(rank, suit, false)}
		<span class="absolute inset-0 grid place-items-center" aria-hidden="true"><span class="big">{suit}</span></span>
		{@render corner(rank, suit, true)}
	{:else}
		<div class="h-full w-full border-2 border-ink/60 bg-[repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)] bg-[length:8px_8px] opacity-80"></div>
	{/if}
</div>

<style>
	.card {
		width: 1em;
		height: 1.4em;
		font-size: var(--card);
		font-size-adjust: none;
	}

	.corner {
		position: absolute;
		top: 0.07em;
		left: 0.07em;
		display: grid;
		justify-items: center;
	}

	.corner.far {
		inset: auto 0.07em 0.07em auto;
		rotate: 180deg;
	}

	.rank {
		font-size: 0.17em;
		line-height: 1;
		letter-spacing: -0.12em;
	}

	.small {
		font-size: 0.26em;
		line-height: 0.95;
	}

	.big {
		font-size: 0.68em;
		line-height: 1;
	}

	/* Its edge, then its face. */
	.flip {
		animation: flip 380ms cubic-bezier(0.3, 0.7, 0.3, 1) both;
	}

	@keyframes flip {
		from {
			transform: perspective(600px) rotateY(-90deg) translateY(-6px);
			filter: brightness(0.6);
		}
		to {
			transform: perspective(600px) rotateY(0) translateY(0);
			filter: brightness(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.flip {
			animation: none;
		}
	}
</style>
