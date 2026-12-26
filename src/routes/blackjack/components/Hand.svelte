<script lang="ts">
	import { flip } from "svelte/animate"
	import type { Card, Result } from "../lib/util"
	import { handValue } from "../lib/util"
	import CardView from "./Card.svelte"
	import TokenStack from "./TokenStack.svelte"

	/**
	 * A hand on the felt: its cards fanned out, `--size` wide, with what they add up to on one side and the bet
	 * on the other. After a split, when the hands sit side by side, both go underneath.
	 */
	interface Props {
		title: string;
		cards: ReadonlyArray<Card>;
		hideHole?: boolean;
		roundId?: number;
		active?: boolean;
		/** One of several hands side by side. */
		split?: boolean;
		/** 0 for the player, 1 for the dealer: the opening deal alternates between them. */
		seat?: number;
		/** Tokens on this hand's spot, if any. */
		stake?: number;
		/** How it did, once the round is done. */
		result?: Result;
	}

	let { title, cards, hideHole = false, roundId = 0, active = false, split = false, seat = 0, stake = 0, result }: Props = $props();

	const TONE: Record<Result, string> = { won: "text-neon-lime", pushed: "text-neon-cyan", lost: "text-neon-red" }

	/** After a split each hand says how it did, in place of its number. */
	const verdict = $derived(split ? result : undefined)
	const hidden = $derived(hideHole && cards.length >= 2)
	const value = $derived(handValue(hidden ? cards.slice(0, 1) : cards))
	const note = $derived(hidden ? "" : value.busted ? "Bust" : value.soft ? "Soft" : "")
</script>

<div class="hand" class:split class:shake={value.busted} data-hand={title}>
	<div class="count flex min-w-0 flex-col">
		<span class={`font-pixel-label max-w-full truncate text-[0.5rem] ${active ? "text-neon-yellow" : verdict ? TONE[verdict] : "text-white/60"}`}>
			{#if active}<span class="animate-blink">▶&#xFE0E;</span>{/if}
			{verdict ?? title}
		</span>
		<span class={`font-pixel leading-none tabular-nums [font-size-adjust:none] ${split ? "text-base" : "mt-1.5 text-xl @min-[30rem]:text-3xl"} ${value.busted ? "text-neon-red" : cards.length ? "text-phosphor" : "text-white/25"}`} data-total>
			{value.total}{hidden ? "+?" : ""}
		</span>
		{#if !split}<span class={`font-pixel-label mt-1.5 h-3 text-[0.5rem] ${value.busted ? "text-neon-red" : "text-white/60"}`}>{note}</span>{/if}
	</div>

	<div class="cards [perspective:900px]" style={`--n:${Math.max(2, cards.length)}`}>
		{#each cards as c, i (roundId + "-" + i)}
			<div class="card" animate:flip={{ duration: 220 }}>
				<CardView card={c} faceDown={hideHole && i === 1} {roundId} delay={i < 2 ? (i * 2 + seat) * 170 : 0} />
			</div>
		{:else}
			<!-- Where the first two cards will go. -->
			<div class="card empty"></div>
			<div class="card empty"></div>
		{/each}
	</div>

	<div class="spot">
		<TokenStack amount={stake} {result} />
	</div>
</div>

<style>
	/* Its cards go by the room it has, `cqw` below. */
	.hand {
		container-type: inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, max-content) minmax(0, 1fr);
		align-items: center;
		column-gap: 0.75rem;
	}

	.count {
		align-items: flex-end;
	}

	.spot {
		align-self: end;
		display: flex;
		min-width: 0;
	}

	/* Each card lies over half of the one before it, and more once they would run out of room. */
	.cards {
		--card: var(--size);
		--room: calc(100cqw - 2 * 4rem);
		--step: min(0.5 * var(--card), (var(--room) - var(--card)) / (var(--n) - 1));
		display: flex;
		height: calc(1.4 * var(--card));
	}

	@container (width >= 30rem) {
		.cards {
			--room: calc(100cqw - 2 * 8rem);
		}
	}

	.card + .card {
		margin-left: calc(var(--step) - var(--card));
	}

	.empty {
		width: var(--card);
		border: 2px dashed rgb(255 255 255 / 0.22);
	}

	/* The part of the first card the second leaves showing. */
	.empty:first-child {
		width: var(--step);
		border-right: 0;
	}

	.empty + .empty {
		margin-left: 0;
	}

	.hand.split {
		grid-template-columns: repeat(2, minmax(0, max-content));
		justify-content: center;
		row-gap: 0.5rem;
	}

	.split .cards {
		--card: min(var(--size), 45cqw);
		--room: 100cqw;
		grid-column: 1 / -1;
		grid-row: 1;
		justify-content: center;
	}

	.shake {
		animation: shake 260ms ease-out 1;
	}

	@keyframes shake {
		20%,
		60% {
			transform: translateX(-4px);
		}
		40%,
		80% {
			transform: translateX(4px);
		}
	}
</style>
