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
	class="cardWrap w-14 h-20 sm:w-16 sm:h-24 [perspective:900px]"
	class:canHoverFlip={revealed}
>
	<div
		class="cardInner relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d]"
		class:[transform:rotateY(180deg)]={revealed}
	>
		<div
			class="absolute inset-0 rounded-lg border border-white/10 bg-white/10 backdrop-blur-sm flex items-center justify-center [backface-visibility:hidden]"
		>
			<div class="w-10 h-14 rounded-md bg-white/15"></div>
		</div>

		<div
			class="absolute inset-0 rounded-lg border border-white/10 bg-white/5 backdrop-blur-sm flex items-center justify-center font-semibold text-lg [transform:rotateY(180deg)] [backface-visibility:hidden]"
		>
			<span class="select-none">{formatCard(card)}</span>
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
