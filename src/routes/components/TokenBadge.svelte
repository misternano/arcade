<script lang="ts">
	import { onMount } from "svelte"
	import { tokens, walletEvents } from "#lib/wallet.ts"
	import Token from "./Token.svelte"

	/** The player's token balance, with each change floating off it as a +/- tag. */
	interface Props {
		/** Just the number, for the collapsed sidebar. */
		compact?: boolean;
		class?: string;
	}

	let { compact = false, class: className = "" }: Props = $props()

	// The balance lives in localStorage, so the server cannot know it: show it once mounted.
	let mounted = $state(false)
	onMount(() => (mounted = true))

	const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.floor(n / 1000)}k` : String(n))
</script>

<div class={`relative ${className}`}>
	<div
		class={`arc-chip tone-yellow flex items-center gap-1.5 tabular-nums ${compact ? "justify-center px-1" : ""}`}
		data-tip={mounted && compact ? `${$tokens.toLocaleString()} tokens` : undefined}
		data-tokens={mounted ? $tokens : undefined}
	>
		<Token size={compact ? 11 : 12} class="shrink-0 fill-current" />
		<span>{mounted ? (compact ? short($tokens) : $tokens.toLocaleString()) : "…"}</span>
		<span class="sr-only">tokens</span>
	</div>

	{#each $walletEvents as event (event.id)}
		<span class={`tokenTag pointer-events-none absolute -top-1 right-0 z-10 whitespace-nowrap ${event.delta > 0 ? "pos" : "neg"}`} aria-hidden="true">
			{event.delta > 0 ? "+" : "−"}{Math.abs(event.delta)}{event.label === "Top-up" ? " top-up" : ""}
		</span>
	{/each}

</div>

<style>
	.tokenTag {
		font-family: var(--font-pixel);
		font-size: 0.55rem;
		line-height: 1;
		padding: 3px 5px;
		border: 2px solid #000;
		background: var(--color-ink);
		animation: float-off 1.7s ease-out both;
	}

	.tokenTag.pos {
		color: var(--color-neon-lime);
	}

	.tokenTag.neg {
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
		.tokenTag {
			animation-name: fade-off;
		}
	}
</style>
