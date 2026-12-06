<script lang="ts">
	import { untrack } from "svelte"
	import { cubicOut } from "svelte/easing"
	import type { Card } from "../lib/util"
	import { formatCard } from "../lib/util"

	interface Props {
		card: Card;
		faceDown?: boolean;
		roundId?: number;
		/** Milliseconds to wait before this card leaves the shoe, so the opening deal goes round the table. */
		delay?: number;
	}

	let { card, faceDown = false, roundId = 0, delay = 0 }: Props = $props();

	const [rank, suit] = $derived(formatCard(card).split(" "))
	const red = $derived(card.suit === "H" || card.suit === "D")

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

<div in:deal={{ delay: still ? 0 : delay }} class="cardWrap h-20 w-14 [perspective:700px] sm:h-24 sm:w-16" class:canHoverFlip={revealed && !lifting}>
	<div class="cardLift relative h-full w-full [transform-style:preserve-3d]" class:lifting>
		<div class="cardInner relative h-full w-full [transform-style:preserve-3d]" class:revealed>
			<!-- The card's edge, seen side-on halfway through a flip. -->
			<div class="absolute inset-y-0 left-1/2 -ml-[3px] w-[6px] border-y-2 border-black bg-[#d8cfb4] [transform:rotateY(90deg)]"></div>

			<div
				class="absolute inset-0 grid place-items-center border-2 border-black bg-neon-orange p-1 shadow-[3px_3px_0_#000] [backface-visibility:hidden] [transform:translateZ(3px)]"
			>
				<div class="h-full w-full border-2 border-ink/60 bg-[repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)] bg-[length:8px_8px] opacity-80"></div>
			</div>

			<div
				class={`absolute inset-0 border-2 border-black bg-[#f4efe1] shadow-[3px_3px_0_#000,inset_-3px_-3px_0_rgb(0_0_0/0.12)] select-none [transform:rotateY(180deg)_translateZ(3px)] [backface-visibility:hidden]
					${red ? "text-[#e0234e]" : "text-ink"}`}
			>
				<span class="absolute top-1 left-1 font-pixel text-[0.6rem] leading-none sm:text-xs">{rank}</span>
				<span class="absolute inset-0 grid place-items-center text-4xl leading-none sm:text-5xl">{suit}</span>
				<span class="absolute right-1 bottom-1 rotate-180 font-pixel text-[0.6rem] leading-none sm:text-xs">{rank}</span>
				<span class="hidden">{formatCard(card)}</span>
			</div>
		</div>
	</div>
</div>

<style>
	.cardWrap {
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

	.cardWrap.canHoverFlip:hover .cardInner {
		transform: rotateY(180deg) rotateX(8deg) rotateZ(-3deg) translateZ(8px);
	}

	@media (prefers-reduced-motion: reduce) {
		.cardInner {
			transition: none;
		}
	}
</style>
