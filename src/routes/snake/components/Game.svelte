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
</script>

<div>
	<div class="flex justify-between">
		<p class="font-medium bg-linear-to-b from-emerald-500 to-emerald-800 bg-clip-text text-transparent text-md font-impact">
			SCORE <span class="font-impact font-medium text-md text-center text-white">{score}</span>
		</p>
		<p class="font-medium bg-linear-to-b from-emerald-500 to-emerald-800 bg-clip-text text-transparent text-md font-impact">
			HI SCORE <span class="font-impact font-medium text-md text-center text-white">{highestScore}</span>
		</p>
	</div>

	<div class="w-full flex border-2 border-double rounded-xl">
		{#each board as row, y}
			<div>
				{#each row as square, x}
					<Square object={square} isHead={square === "S" && x === headX && y === headY} />
				{/each}
			</div>
		{/each}
	</div>
</div>
