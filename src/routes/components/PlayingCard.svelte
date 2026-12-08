<script lang="ts">
	import { isRed, rankOf, suitOf, SUIT_SYMBOL, type Card } from "#lib/cards.ts"

	/**
	 * One playing card, face up or face down, in the arcade's chunky style. A face-up card flips over as it
	 * appears (pass `flip={false}` to show it straight away). Sizes: sm for hands of many cards, md the
	 * default, lg for a card in the spotlight.
	 */
	interface Props {
		/** The card, or null for a card seen from the back. */
		card: Card | null
		size?: "sm" | "md" | "lg"
		flip?: boolean
		/** Milliseconds before the flip starts. */
		delay?: number
		class?: string
	}

	let { card, size = "md", flip = true, delay = 0, class: className = "" }: Props = $props()

	const box = $derived(
		size === "sm" ? "h-[4.25rem] w-12 sm:h-20 sm:w-14" : size === "lg" ? "h-28 w-20 sm:h-36 sm:w-26" : "h-20 w-14 sm:h-24 sm:w-17"
	)
	const pip = $derived(size === "sm" ? "text-2xl sm:text-3xl" : size === "lg" ? "text-5xl sm:text-6xl" : "text-4xl sm:text-5xl")
	const corner = $derived(size === "lg" ? "text-xs sm:text-sm" : "text-[0.6rem] sm:text-xs")
</script>

<div class={`relative shrink-0 [perspective:600px] ${box} ${className}`} data-card={card ?? "back"}>
	{#if card}
		<div class={`face absolute inset-0 border-2 border-black bg-[#f4efe1] shadow-[3px_3px_0_#000,inset_-3px_-3px_0_rgb(0_0_0/0.12)] select-none ${isRed(card) ? "text-[#e0234e]" : "text-ink"} ${flip ? "flipIn" : ""}`} style={`animation-delay:${delay}ms;`}>
			<span class={`absolute top-1 left-1 font-pixel leading-none ${corner}`}>{rankOf(card)}</span>
			<span class={`absolute inset-0 grid place-items-center leading-none ${pip}`}>{SUIT_SYMBOL[suitOf(card)]}</span>
			<span class={`absolute right-1 bottom-1 rotate-180 font-pixel leading-none ${corner}`}>{rankOf(card)}</span>
		</div>
	{:else}
		<div class="absolute inset-0 grid place-items-center border-2 border-black bg-neon-orange p-1 shadow-[3px_3px_0_#000]">
			<div class="h-full w-full border-2 border-ink/60 bg-[repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)] bg-[length:8px_8px] opacity-80"></div>
		</div>
	{/if}
</div>

<style>
	/* Turns over from its back: the card's edge, then its face. */
	.flipIn {
		animation: flipIn 380ms cubic-bezier(0.3, 0.7, 0.3, 1) both;
		transform-origin: center;
	}

	@keyframes flipIn {
		0% {
			transform: rotateY(-90deg) translateY(-6px);
			filter: brightness(0.6);
		}
		100% {
			transform: rotateY(0) translateY(0);
			filter: brightness(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.flipIn {
			animation: none;
		}
	}
</style>
