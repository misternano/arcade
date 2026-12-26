<script lang="ts">
	import type { Component } from "svelte"

	/** A switch among a game's controls: lit while it is on, like the chosen button of a Choice. */
	interface Props {
		label: string
		on: boolean
		ontoggle: () => void
		icon?: Component<{ size?: number; strokeWidth?: number; class?: string }>
		title?: string
		disabled?: boolean
		class?: string
	}

	let { label, on, ontoggle, icon: Icon, title, disabled = false, class: className = "" }: Props = $props()
</script>

<button
	type="button"
	class={`font-pixel-label flex h-10 min-w-0 items-center justify-center gap-2 border-2 border-(--tone) bg-panel-2 px-3 text-[0.5625rem] whitespace-nowrap text-(--tone) shadow-[4px_4px_0_0_#000]
		disabled:cursor-not-allowed disabled:brightness-50 aria-pressed:bg-(--tone) aria-pressed:text-ink
		aria-pressed:shadow-[inset_-3px_-3px_0_0_rgb(0_0_0/0.25),inset_3px_3px_0_0_rgb(255_255_255/0.35),4px_4px_0_0_#000]
		not-aria-pressed:enabled:hover:bg-(--tone)/20 ${className}`}
	aria-pressed={on}
	{title}
	{disabled}
	onclick={ontoggle}
>
	{#if Icon}<Icon size={13} strokeWidth={2.5} class="shrink-0" />{/if}
	{label}
</button>
