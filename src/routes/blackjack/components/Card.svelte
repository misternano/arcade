<script lang="ts">
	import { tick, untrack } from "svelte"
	import { fly } from "svelte/transition"
	import type { Card } from "../lib/util"
	import { formatCard } from "../lib/util"

	interface Props {
		card: Card;
		faceDown?: boolean;
		roundId?: number;
	}

	let { card, faceDown = false, roundId = 0 }: Props = $props();

	const [rank, suit] = $derived(formatCard(card).split(" "))
	const red = $derived(card.suit === "H" || card.suit === "D")

	let revealed = $state(false)
	let lastRoundId = untrack(() => roundId)
	let revealToken = 0

	async function revealSoon() {
		const t = ++revealToken
		revealed = false
		await tick()
		if (t !== revealToken) return
		revealed = true
	}

	// New round: hide and re-flip. Face-up and not yet revealed (including first mount): flip in.
	$effect(() => {
		const round = roundId
		const down = faceDown
		const shown = revealed
		untrack(() => {
			if (round !== lastRoundId) {
				lastRoundId = round
				revealToken++
				revealed = false
				if (!down) void revealSoon()
				return
			}
			if (!down && !shown) void revealSoon()
		})
	})
</script>

<div
	in:fly={{ y: -8, x: -6, opacity: 0, duration: 180 }}
	class="cardWrap h-20 w-14 [perspective:900px] sm:h-24 sm:w-16"
	class:canHoverFlip={revealed}
>
	<div
		class="cardInner relative h-full w-full transition-transform duration-500 [transform-style:preserve-3d]"
		class:[transform:rotateY(180deg)]={revealed}
	>
		<div
			class="absolute inset-0 grid place-items-center border-2 border-black bg-neon-orange p-1 shadow-[3px_3px_0_#000] [backface-visibility:hidden]"
		>
			<div class="h-full w-full border-2 border-ink/60 bg-[repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)] bg-[length:8px_8px] opacity-80"></div>
		</div>

		<div
			class={`absolute inset-0 border-2 border-black bg-[#f4efe1] shadow-[3px_3px_0_#000,inset_-3px_-3px_0_rgb(0_0_0/0.12)] select-none [transform:rotateY(180deg)] [backface-visibility:hidden]
				${red ? "text-[#e0234e]" : "text-ink"}`}
		>
			<span class="absolute top-1 left-1 font-pixel text-[0.6rem] leading-none sm:text-xs">{rank}</span>
			<span class="absolute inset-0 grid place-items-center text-4xl leading-none sm:text-5xl">{suit}</span>
			<span class="absolute right-1 bottom-1 rotate-180 font-pixel text-[0.6rem] leading-none sm:text-xs">{rank}</span>
			<span class="hidden">{formatCard(card)}</span>
		</div>
	</div>
</div>

<style>
	.cardWrap {
		transform-style: preserve-3d;
	}

	.cardWrap.canHoverFlip:hover .cardInner {
		transform: rotateY(180deg) rotateX(4deg) rotateZ(-2deg);
	}
</style>
