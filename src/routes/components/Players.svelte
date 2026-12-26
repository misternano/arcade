<script lang="ts" module>
	/** One player on the score bar. */
	export type Seat<Id extends string | number = string | number> = Readonly<{
		id: Id
		name: string
		/** The small line over the name: their side or their seat. */
		tag: string
		/** Their colour, a tone-* class. */
		tone: string
		/** It is their move. */
		active?: boolean
		/** Dimmed, once they have lost. */
		out?: boolean
		score?: number
	}>
</script>

<script lang="ts" generics="Id extends string | number">
	import type { Snippet } from "svelte"

	/**
	 * The score bar of a game against someone: a plate for each player, you on the left, with what is going on
	 * between them (or underneath, where the panel is narrow or with more than two at the table).
	 */
	interface Props {
		seats: ReadonlyArray<Seat<Id>>
		status: string
		/** A player's piece. */
		emblem?: Snippet<[Seat<Id>]>
		/** In place of the small line over the name. */
		note?: Snippet<[Seat<Id>]>
	}

	let { seats, status, emblem, note }: Props = $props()

	const duel = $derived(seats.length === 2)
</script>

{#snippet plate(seat: Seat<Id>, right: boolean)}
	<div
		class={`plate h-13 min-w-0 border-2 px-2 transition-opacity sm:h-14 ${seat.tone} ${right ? "right" : ""}
			${seat.active ? "border-(--tone) bg-(--tone)/15" : "border-line bg-panel-2"} ${seat.out ? "opacity-45" : ""}`}
		data-player={seat.id}
	>
		{#if emblem}<span class="grid size-7 place-items-center [grid-area:emblem]" aria-hidden="true">{@render emblem(seat)}</span>{/if}
		<div class={`font-pixel-label flex min-w-0 items-center gap-1.5 text-[0.5rem] text-(--tone) [grid-area:tag] ${right ? "flex-row-reverse" : ""}`}>
			{#if note}{@render note(seat)}{:else}<span class="truncate">{seat.tag}</span>{/if}
			{#if seat.active}<span class="animate-blink" aria-hidden="true">{right ? "◀\uFE0E" : "▶\uFE0E"}</span><span class="sr-only">to move</span>{/if}
		</div>
		<span class="-mb-1 truncate pb-1 text-lg leading-none text-phosphor [grid-area:name] @min-[30rem]:text-xl">{seat.name}</span>
		{#if seat.score !== undefined}
			<span class="font-pixel text-sm leading-none text-phosphor tabular-nums [grid-area:score] @min-[30rem]:text-xl" data-count={seat.score}>{seat.score}</span>
		{/if}
	</div>
{/snippet}

<div class={`grid grid-cols-2 gap-2 sm:gap-3 ${duel ? "@min-[44rem]:grid-cols-3" : "@min-[44rem]:grid-cols-[repeat(var(--seats),minmax(0,1fr))]"}`} style={`--seats:${seats.length}`}>
	{#each seats as seat, i (seat.id)}
		{@render plate(seat, duel && i === 1)}
	{/each}
	<p class={`col-span-full grid min-h-[1lh] place-items-center text-center text-xl leading-tight text-phosphor ${duel ? "@min-[44rem]:col-span-1 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1" : ""}`} aria-live="polite" data-status>
		<span class="line-clamp-2">&gt; {status}</span>
	</p>
</div>

<style>
	/* The score stands beside the name, or over the end of it where there is little room, so names keep theirs. */
	.plate {
		display: grid;
		grid-template: "emblem tag score" "emblem name name" / auto minmax(0, 1fr) auto;
		align-content: center;
		align-items: center;
		column-gap: 0.375rem;
	}

	.right {
		grid-template-areas: "score tag emblem" "name name emblem";
		text-align: right;
	}

	@container (width >= 30rem) {
		.plate {
			grid-template-areas: "emblem tag score" "emblem name score";
		}

		.right {
			grid-template-areas: "score tag emblem" "score name emblem";
		}
	}
</style>
