<script lang="ts" module>
	import type { Component } from "svelte"

	export type Option<V extends string | number> = Readonly<{
		value: V
		label: string
		icon?: Component<{ size?: number; strokeWidth?: number; class?: string }>
	}>
</script>

<script lang="ts" generics="V extends string | number">
	/** Pick one of a few: buttons joined into a strip, the chosen one lit, in the colour of the game around it. */
	interface Props {
		/** What is being chosen, for screen readers. */
		label: string
		options: ReadonlyArray<Option<V>>
		value: V
		onpick: (value: V) => void
		class?: string
	}

	let { label, options, value, onpick, class: className = "" }: Props = $props()
</script>

<div class={`flex h-10 min-w-0 border-2 border-(--tone) bg-panel-2 shadow-[4px_4px_0_0_#000] ${className}`} role="group" aria-label={label}>
	{#each options as option, i (option.value)}
		{@const Icon = option.icon}
		<button
			type="button"
			class={`font-pixel-label flex min-w-0 flex-auto items-center justify-center gap-2 px-2 text-[0.5625rem] whitespace-nowrap text-(--tone) disabled:cursor-not-allowed disabled:brightness-50 sm:px-2.5
				${i ? "border-l-2 border-(--tone)/50" : ""}
				aria-pressed:bg-(--tone) aria-pressed:text-ink aria-pressed:shadow-[inset_-3px_-3px_0_0_rgb(0_0_0/0.25),inset_3px_3px_0_0_rgb(255_255_255/0.35)]
				not-aria-pressed:enabled:hover:bg-(--tone)/20`}
			aria-pressed={option.value === value}
			onclick={() => option.value !== value && onpick(option.value)}
		>
			{#if Icon}<Icon size={13} strokeWidth={2.5} class="shrink-0 max-[400px]:hidden" />{/if}
			{option.label}
		</button>
	{/each}
</div>
