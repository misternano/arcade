<script lang="ts">
	import { X, Circle } from "@lucide/svelte";
	import { Move } from "../lib/util";

	interface Props {
		move: Move;
	}

	let { move }: Props = $props();
</script>

{#if move === Move.X}
	<X class="arc-glow size-16 text-neon-pink sm:size-20" strokeWidth={2.75} />
{:else}
	<Circle class="arc-glow size-14 text-neon-cyan sm:size-16" strokeWidth={2.75} />
{/if}

<span class="hidden">
	{#if move === Move.X}
		X
	{:else}
		O
	{/if}
</span>
