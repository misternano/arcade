<script lang="ts">
	import { DISTANCE, type Horse } from "../lib/race"

	/** The whole race at a glance: a lane for each horse, and how far along it has come from start to finish. */
	interface Props {
		horses: ReadonlyArray<Horse>
		/** How far each horse has run, by horse id. */
		spots: ReadonlyArray<number>
		/** The finishing order so far, by horse id. */
		home: ReadonlyArray<number>
	}

	let { horses, spots, home }: Props = $props()

	const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`
	/** The share of the course covered, 0 to 1. */
	const along = (id: number) => Math.min(1, (spots[id] ?? 0) / DISTANCE)
</script>

<!-- The standings tell a screen reader the same thing. -->
<div class="map border-2 border-t-0 border-black bg-ink py-1.5 sm:py-2" aria-hidden="true" data-lane-map>
	<div class="font-pixel-label mb-1 flex justify-between text-[0.45rem] leading-none">
		<span class="text-neon-cyan">Start</span>
		<span class="text-neon-yellow">Finish</span>
	</div>
	<div class="course relative">
		{#each horses as horse, i (horse.id)}
			{@const place = home.indexOf(horse.id)}
			<div class="lane relative h-4 sm:h-[1.125rem]" data-lane={horse.id} data-along={along(horse.id).toFixed(3)}>
				<span class="trail absolute top-[calc(50%-1px)] left-0 h-0.5 w-full opacity-50" style:background={hex(horse.silk)} style:transform={`scaleX(${along(horse.id)})`}></span>
				<!-- Its front edge is the horse's nose. -->
				<span
					class="font-pixel absolute top-1/2 right-full grid size-3.5 place-items-center border border-black text-[0.45rem] leading-none text-ink sm:size-4"
					style:background={hex(horse.silk)}
					style:transform={`translate(${along(horse.id) * 100}cqw, -50%)`}>{i + 1}</span
				>
				{#if place >= 0}
					<span class={`font-pixel absolute top-1/2 left-full ml-3.5 -translate-y-1/2 text-[0.5rem] leading-none ${place < 3 ? "text-neon-yellow" : "text-faint"}`} data-place={place + 1}>{place + 1}</span>
				{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	/* Room behind the start for the horses in the gate, and past the finish for their places. */
	.map {
		padding-inline: 1.5rem 2rem;
	}
	.course {
		--rule: color-mix(in srgb, var(--color-line) 60%, transparent);
		container-type: inline-size;
		/* A mark every 50, like the poles beside the track. */
		background: repeating-linear-gradient(to right, transparent 0 calc(100% / 6 - 1px), var(--rule) calc(100% / 6 - 1px) calc(100% / 6));
	}
	.lane + .lane {
		box-shadow: 0 -1px var(--rule);
	}
	.trail {
		transform-origin: left;
	}
	.course::before,
	.course::after {
		content: "";
		position: absolute;
		inset-block: -2px;
		width: 2px;
		right: 100%;
		background: var(--color-neon-cyan);
	}
	.course::after {
		right: auto;
		left: 100%;
		width: 8px;
		background: repeating-conic-gradient(#0b0a1a 0 25%, #f4efe1 0 50%) 0 0 / 8px 8px;
	}
</style>
