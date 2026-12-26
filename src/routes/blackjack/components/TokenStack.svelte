<script lang="ts">
	import type { Result } from "../lib/util"

	/**
	 * A bet as stacks of tokens on the felt, one stack per denomination, closer together where there is little
	 * room. Tokens drop onto their stack as they are added (a bigger bet, a double, winnings), and the whole
	 * pile is swept away when it is lost.
	 */
	interface Props {
		amount: number;
		/** How the round went for this pile: lost tokens are swept off, won tokens glow. */
		result?: Result;
	}

	let { amount, result }: Props = $props();

	const DENOMINATIONS = [
		{ value: 100000, color: "var(--color-neon-pink)" },
		{ value: 10000, color: "var(--color-neon-orange)" },
		{ value: 1000, color: "var(--color-neon-yellow)" },
		{ value: 500, color: "var(--color-neon-violet)" },
		{ value: 100, color: "var(--color-neon-cyan)" },
		{ value: 25, color: "var(--color-neon-lime)" },
		{ value: 5, color: "var(--color-neon-red)" },
		{ value: 1, color: "#ece8ff" }
	]
	const MAX_STACKS = 3
	const MAX_HEIGHT = 10

	/** The fewest tokens that make the amount, biggest first, as at most three stacks. */
	const stacks = $derived.by(() => {
		let left = Math.max(0, Math.floor(amount))
		const out: { value: number; color: string; count: number }[] = []
		for (const d of DENOMINATIONS) {
			const count = Math.floor(left / d.value)
			if (!count) continue
			left -= count * d.value
			out.push({ ...d, count: Math.min(count, MAX_HEIGHT) })
			if (out.length === MAX_STACKS) break
		}
		return out
	})
</script>

{#if amount > 0}
	<div class="pile flex min-w-0 items-end gap-1" class:lost={result === "lost"} class:won={result === "won"} aria-hidden="true">
		{#each stacks as stack (stack.value)}
			<div class="relative w-[34px] min-w-0 last:shrink-0" style={`height: ${18 + stack.count * 5}px`}>
				{#each { length: stack.count }, i (i)}
					<span class="token" style={`--c: ${stack.color}; bottom: ${i * 5}px; --i: ${i}`}></span>
				{/each}
			</div>
		{/each}
	</div>
{/if}

<style>
	.token {
		position: absolute;
		left: 0;
		width: 34px;
		height: 16px;
		border: 2px solid #000;
		border-radius: 50%;
		background: var(--c);
		box-shadow:
			0 4px 0 0 color-mix(in srgb, var(--c) 50%, #000),
			0 4px 0 2px #000;
		animation: drop 360ms cubic-bezier(0.3, 1.4, 0.5, 1) both;
		animation-delay: calc(var(--i) * 40ms);
	}

	/* The dashed inlay round the token's face. */
	.token::after {
		content: "";
		position: absolute;
		inset: 2px 5px;
		border: 2px dashed rgb(255 255 255 / 0.75);
		border-radius: 50%;
	}

	@keyframes drop {
		from {
			transform: translateY(-40px);
			opacity: 0;
		}
		50% {
			opacity: 1;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	.pile.won .token {
		filter: drop-shadow(0 0 4px var(--c));
	}

	/* Lost tokens are raked off towards the dealer. */
	.pile.lost {
		animation: rake 650ms ease-in 250ms both;
	}

	@keyframes rake {
		to {
			transform: translate(-40px, -120px) scale(0.6);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.token,
		.pile.lost {
			animation-duration: 1ms;
			animation-delay: 0ms;
		}
	}
</style>
