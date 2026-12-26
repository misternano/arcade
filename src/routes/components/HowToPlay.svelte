<script lang="ts">
	import type { Snippet } from "svelte"

	/** A game's rules and keys, folded away until the player asks for them. */
	interface Props {
		children: Snippet
		class?: string
	}

	let { children, class: className = "" }: Props = $props()
</script>

<details class={`group w-full text-center ${className}`} data-how-to-play>
	<summary
		class="font-pixel-label mx-auto flex w-fit cursor-pointer list-none items-center gap-2 px-2 py-1 text-[0.5rem] text-dim select-none hover:text-phosphor [&::-webkit-details-marker]:hidden"
	>
		<span class="transition-transform group-open:rotate-90" aria-hidden="true">▶&#xFE0E;</span>
		How to play
	</summary>
	<div class="mx-auto mt-2 max-w-xl space-y-1.5 text-lg leading-tight text-dim">{@render children()}</div>
</details>
