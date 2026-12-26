<script lang="ts">
	import { untrack } from "svelte"
	import { cubicOut } from "svelte/easing"
	import type { Card } from "../lib/util"
	import { PlayingCard } from "../../components"

	/** One card on the table, `--card` wide: dealt from the shoe, then turned over. */
	interface Props {
		card: Card;
		faceDown?: boolean;
		roundId?: number;
		/** Milliseconds to wait before this card leaves the shoe, so the opening deal goes round the table. */
		delay?: number;
	}

	let { card, faceDown = false, roundId = 0, delay = 0 }: Props = $props();

	const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
	const FLIGHT = 420

	/** Slides the card in face-down from the shoe, off the top right of the table, tumbling as it lands. */
	function deal(_node: Element, { delay }: { delay: number }) {
		if (still) return { duration: 0 }
		return {
			delay,
			duration: FLIGHT,
			easing: cubicOut,
			css: (t: number, u: number) =>
				`transform: translate3d(${u * 180}px, ${-u * 140}px, ${u * 120}px) rotateZ(${u * -38}deg) rotateX(${u * 50}deg); opacity: ${Math.min(1, t * 4)}`
		}
	}

	let revealed = $state(false)
	/** True for the half-second a flip takes, which lifts the card off the table as it turns. */
	let lifting = $state(false)
	let lastRoundId = untrack(() => roundId)
	let token = 0

	const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

	async function reveal(after: number) {
		const t = ++token
		if (after) await wait(after)
		if (t !== token) return
		revealed = true
		if (still) return
		lifting = true
		await wait(520)
		if (t === token) lifting = false
	}

	// The first look waits for the card to land before turning it over; a new round hides and re-flips;
	// the hole card turns over when the dealer plays.
	let first = true
	$effect(() => {
		const round = roundId
		const down = faceDown
		untrack(() => {
			if (first) {
				first = false
				if (!down) void reveal(still ? 0 : delay + FLIGHT - 60)
				return
			}
			if (round !== lastRoundId) {
				lastRoundId = round
				token++
				revealed = false
			}
			if (!down && !revealed) void reveal(0)
		})
	})
</script>

<div in:deal={{ delay: still ? 0 : delay }} class="cardWrap [perspective:700px]">
	<div class="cardLift relative h-full w-full [transform-style:preserve-3d]" class:lifting>
		<div class="cardInner relative h-full w-full [transform-style:preserve-3d]" class:revealed>
			<!-- The card's edge, seen side-on halfway through a flip. -->
			<div class="absolute inset-y-0 left-1/2 -ml-[3px] w-[6px] border-y-2 border-black bg-[#d8cfb4] [transform:rotateY(90deg)]"></div>

			<div class="absolute inset-0 [backface-visibility:hidden] [transform:translateZ(3px)]" aria-hidden={revealed}><PlayingCard card={null} /></div>
			<div class="absolute inset-0 [transform:rotateY(180deg)_translateZ(3px)] [backface-visibility:hidden]" aria-hidden={!revealed}><PlayingCard card={card.rank + card.suit} /></div>
		</div>
	</div>
</div>

<style>
	.cardWrap {
		width: 1em;
		height: 1.4em;
		font-size: var(--card);
		font-size-adjust: none;
		transform-style: preserve-3d;
	}

	.cardInner {
		transition: transform 480ms cubic-bezier(0.3, 0.7, 0.3, 1);
	}

	.cardInner.revealed {
		transform: rotateY(180deg);
	}

	/* Up off the felt, turn, and back down. */
	@keyframes lift {
		0% {
			transform: translateZ(0) translateY(0);
		}
		45% {
			transform: translateZ(70px) translateY(-10px) rotateZ(-4deg);
		}
		100% {
			transform: translateZ(0) translateY(0);
		}
	}

	.cardLift.lifting {
		animation: lift 500ms ease-in-out 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.cardInner {
			transition: none;
		}
	}
</style>
