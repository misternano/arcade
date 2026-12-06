<script lang="ts">
	import Square from "./Square.svelte"
	interface Props {
		score: number;
		highestScore: number;
		board: Array<Array<"S" | "A" | null>>;
		headX: number;
		headY: number;
	}

	let {
		score,
		highestScore,
		board,
		headX,
		headY
	}: Props = $props();

	const pad = (n: number) => String(n).padStart(4, "0")
</script>

<div class="arc-panel tone-lime p-1.5 sm:p-3">
	<div class="mb-2.5 flex justify-between gap-6 px-0.5">
		<p class="font-pixel text-[0.625rem] text-neon-lime">
			SCORE <span class="arc-glow text-phosphor tabular-nums">{pad(score)}</span>
		</p>
		<p class="font-pixel text-[0.625rem] text-neon-yellow">
			HI <span class="arc-glow text-phosphor tabular-nums">{pad(highestScore)}</span>
		</p>
	</div>

	<div class="arc-well flex w-full">
		{#each board as row, y}
			<div>
				{#each row as square, x}
					<Square object={square} isHead={square === "S" && x === headX && y === headY} />
				{/each}
			</div>
		{/each}
	</div>
</div>
