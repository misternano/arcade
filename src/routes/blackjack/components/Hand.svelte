<script lang="ts">
	import type { Card, HandValue } from "../lib/util"
	import { handValue } from "../lib/util"
	import CardView from "./Card.svelte"



	interface Props {
		title: string;
		cards: ReadonlyArray<Card>;
		hideHole?: boolean;
		roundId?: number;
		active?: boolean;
		shake?: boolean;
		sparkle?: boolean;
		value?: HandValue | null;
		shownValue?: HandValue | null;
	}

	let {
		title,
		cards,
		hideHole = false,
		roundId = 0,
		active = false,
		shake = false,
		sparkle = false,
		value = null,
		shownValue = null
	}: Props = $props();

	let computedValue = $derived(value ?? handValue(cards))

	let computedShownValue =
		$derived(shownValue ??
		(hideHole && cards.length >= 2 ? handValue([cards[0] as Card]) : computedValue))
</script>

<div
	class={`arc-panel p-4 ${active ? "tone-yellow" : ""}`}
	class:bustShake={shake}
>
	<div class="mb-3 flex items-center justify-between gap-3">
		<div class={`font-pixel-label text-[0.55rem] ${active ? "text-neon-yellow" : "text-phosphor"}`}>
			{#if active}<span class="animate-blink">▶</span>{/if}
			{title}
		</div>

		<div class={`arc-chip tabular-nums ${computedValue.busted && !(hideHole && cards.length >= 2) ? "tone-red" : "tone-orange"}`}>
			{#if hideHole && cards.length >= 2}
				{computedShownValue.total} + ?
			{:else}
				{computedValue.total}{computedValue.soft ? " soft" : ""}{computedValue.busted ? " bust" : ""}
			{/if}
		</div>
	</div>

	<div class="arc-well relative flex min-h-24 flex-wrap gap-2 p-2 sm:min-h-28">
		{#if sparkle}
			<span class="spark s1"></span>
			<span class="spark s2"></span>
			<span class="spark s3"></span>
		{/if}

		{#each cards as c, i (roundId + "-" + i)}
			<CardView card={c} faceDown={hideHole && i === 1} roundId={roundId} />
		{/each}
	</div>
</div>

<style>
	@keyframes shake {
		0% { transform: translateX(0); }
		20% { transform: translateX(-4px); }
		40% { transform: translateX(4px); }
		60% { transform: translateX(-3px); }
		80% { transform: translateX(3px); }
		100% { transform: translateX(0); }
	}
	.bustShake { animation: shake 260ms ease-out 1; }

	.spark {
		position: absolute;
		top: 0.2rem;
		left: 0.6rem;
		width: 0.35rem;
		height: 0.35rem;
		background: var(--color-neon-yellow);
		opacity: 0;
		pointer-events: none;
	}
	@keyframes spark {
		0% { transform: translate(0, 0) scale(0.6); opacity: 0; }
		25% { opacity: 0.9; }
		100% { transform: translate(2.2rem, -1.4rem) scale(0.2); opacity: 0; }
	}
	.s1 { animation: spark 520ms ease-out 1; }
	.s2 { left: 1.4rem; animation: spark 560ms ease-out 1; }
	.s3 { left: 2.2rem; animation: spark 600ms ease-out 1; }
</style>
