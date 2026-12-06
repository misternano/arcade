<script lang="ts">
	import { onMount } from "svelte"
	import { BROKE_BELOW, chips, claimRefill, REFILL_TO, walletEvents } from "#lib/wallet.ts"
	import Chip from "./Chip.svelte"

	/** The player's chip balance, with each change floating off it as a +/- tag. */
	interface Props {
		/** Just the number, for the collapsed sidebar. */
		compact?: boolean;
		class?: string;
	}

	let { compact = false, class: className = "" }: Props = $props()

	// The balance lives in localStorage, so the server cannot know it: show it once mounted.
	let mounted = $state(false)
	onMount(() => (mounted = true))

	const broke = $derived(mounted && $chips < BROKE_BELOW)
	const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.floor(n / 1000)}k` : String(n))
</script>

<div class={`relative ${className}`}>
	<div
		class={`arc-chip tone-yellow flex items-center gap-1.5 tabular-nums ${compact ? "justify-center px-1" : ""}`}
		title={mounted ? `${$chips} chips` : "Chips"}
		data-chips={mounted ? $chips : undefined}
	>
		<Chip size={compact ? 11 : 12} class="shrink-0 fill-current" />
		<span>{mounted ? (compact ? short($chips) : $chips.toLocaleString()) : "…"}</span>
		{#if !compact}<span class="sr-only">chips</span>{/if}
	</div>

	{#each $walletEvents as event (event.id)}
		<span class={`chipTag pointer-events-none absolute -top-1 right-0 z-10 ${event.delta > 0 ? "pos" : "neg"}`} aria-hidden="true">
			{event.delta > 0 ? "+" : "−"}{Math.abs(event.delta)}
		</span>
	{/each}

	{#if broke && !compact}
		<button type="button" class="arc-btn tone-lime mt-2 w-full px-2 py-1.5 text-[0.5rem]" onclick={claimRefill}>
			Broke? Free {REFILL_TO}
		</button>
	{/if}
</div>

<style>
	.chipTag {
		font-family: var(--font-pixel);
		font-size: 0.55rem;
		line-height: 1;
		padding: 3px 5px;
		border: 2px solid #000;
		background: var(--color-ink);
		animation: float-off 1.7s ease-out both;
	}

	.chipTag.pos {
		color: var(--color-neon-lime);
	}

	.chipTag.neg {
		color: var(--color-neon-red);
	}

	@keyframes float-off {
		0% {
			transform: translateY(6px) scale(0.9);
			opacity: 0;
		}
		15% {
			transform: translateY(-8px) scale(1.1);
			opacity: 1;
		}
		75% {
			opacity: 1;
		}
		100% {
			transform: translateY(-26px);
			opacity: 0;
		}
	}

	@keyframes fade-off {
		0%,
		75% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.chipTag {
			animation-name: fade-off;
		}
	}
</style>
