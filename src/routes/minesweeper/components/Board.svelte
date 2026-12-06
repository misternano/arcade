<script lang="ts">
	import type { Cell } from "../lib/util";
	import CellButton from "./CellButton.svelte";


	interface Props {
		grid: Cell[][];
		status: "ready" | "playing" | "won" | "lost";
		onReveal: (r: number, c: number) => void;
		onFlag: (r: number, c: number) => void;
		onChord: (r: number, c: number) => void;
		onHover?: ((r: number, c: number) => void) | undefined;
		onLeave?: (() => void) | undefined;
	}

	let {
		grid,
		status,
		onReveal,
		onFlag,
		onChord,
		onHover = undefined,
		onLeave = undefined
	}: Props = $props();
</script>

<div class="overflow-auto max-w-full">
	<div
		class="grid gap-1 p-2 rounded-xl bg-white/5 border border-white/10 w-fit mx-auto"
		style={`grid-template-columns: repeat(${grid[0]?.length ?? 0}, minmax(0, 1fr));`}
	>
		{#each grid as row, r}
			{#each row as cell, c (cell.row * 1000 + cell.col)}
				<CellButton
					{cell}
					{status}
					onReveal={() => onReveal(r, c)}
					onFlag={() => onFlag(r, c)}
					onChord={() => onChord(r, c)}
					onHover={() => onHover?.(r, c)}
					onLeave={() => onLeave?.()}
				/>
			{/each}
		{/each}
	</div>
</div>
