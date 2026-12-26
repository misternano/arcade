<script lang="ts" module>
	import type { Component } from "svelte"

	/** One number on the score bar. */
	export type Stat = Readonly<{
		label: string
		value: string | number
		/** The label's colour, a tone-* class; the game's own by default. */
		tone?: string
		icon?: Component<{ size?: number }>
		/** Left out where the panel is narrow. */
		wide?: boolean
	}>
</script>

<script lang="ts">
	import type { Snippet } from "svelte"

	/** The score bar of a game played alone: plates like those in Players, each with a number on it. */
	interface Props {
		stats: ReadonlyArray<Stat>
		/** What is going on, between two numbers (or underneath, where the panel is narrow). */
		status?: string
		/** A control to put between two numbers. */
		children?: Snippet
	}

	let { stats, status, children }: Props = $props()

	const pair = $derived(status !== undefined || children !== undefined)
	const last = $derived(stats.length - 1)
</script>

<div
	class={`grid items-center gap-2 sm:gap-3 ${children ? "grid-cols-[1fr_auto_1fr]" : pair ? "grid-cols-2 @min-[44rem]:grid-cols-3" : "grid-cols-[repeat(var(--few),minmax(0,1fr))] @min-[44rem]:grid-cols-[repeat(var(--all),minmax(0,1fr))]"}`}
	style={`--few:${stats.filter((s) => !s.wide).length};--all:${stats.length}`}
>
	{#each stats as stat, i (stat.label)}
		{@const Icon = stat.icon}
		{#if i && i === last}{@render children?.()}{/if}
		<div
			class={`h-13 min-w-0 items-center gap-2.5 border-2 border-line bg-panel-2 px-2 sm:h-14 sm:px-2.5 ${stat.tone ?? ""} ${stat.wide ? "hidden @min-[44rem]:flex" : "flex"}
				${!i ? "" : i === last ? "flex-row-reverse text-right" : "text-center"}`}
			data-stat={stat.label}
		>
			{#if Icon}
				<span class={`shrink-0 place-items-center fill-current text-(--tone) ${stats.length > 4 ? "-mr-1 size-5" : "size-8"} ${stats.length > 2 ? "hidden @min-[44rem]:grid" : "grid"}`} aria-hidden="true">
					<Icon size={stats.length > 4 ? 18 : 22} />
				</span>
			{/if}
			<div class="@container min-w-0 flex-1">
				<p class="font-pixel-label truncate text-[0.5rem] text-(--tone)">{stat.label}</p>
				<!-- Each letter is a little over half as wide as it is tall: a long number is set small enough to fit. -->
				<p class="-mb-1 h-7 leading-7 whitespace-nowrap text-phosphor tabular-nums" style={`font-size:min(1.5rem, calc(100cqw / ${String(stat.value).length * 0.58}))`}>{stat.value}</p>
			</div>
		</div>
	{/each}
	{#if status !== undefined}
		<p class="col-span-full grid min-h-[1lh] place-items-center text-center text-xl leading-tight text-phosphor @min-[44rem]:col-span-1 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1" aria-live="polite" data-status>
			<span class="line-clamp-2">&gt; {status}</span>
		</p>
	{/if}
</div>
