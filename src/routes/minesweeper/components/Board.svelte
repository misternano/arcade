<script lang="ts">
	import type { Cell } from "../lib/util";
	import CellButton from "./CellButton.svelte";
	import Scene3D from "#lib/three/Scene3D.svelte";
	import type { MinesData } from "../lib/scene3d";


	interface Props {
		grid: Cell[][];
		status: "ready" | "playing" | "won" | "lost";
		onReveal: (r: number, c: number) => void;
		onFlag: (r: number, c: number) => void;
		onChord: (r: number, c: number) => void;
		onHover?: ((r: number, c: number) => void) | undefined;
		onLeave?: (() => void) | undefined;
		hovered?: { r: number; c: number } | null;
		/** The square last acted on, where reveals and blasts spread from. */
		origin?: readonly [number, number] | null;
	}

	let {
		grid,
		status,
		onReveal,
		onFlag,
		onChord,
		onHover = undefined,
		onLeave = undefined,
		hovered = null,
		origin = null
	}: Props = $props();

	let well = $state<HTMLDivElement>();
	let solid = $state(false);
	const sceneData: MinesData = $derived({ grid, status, hovered, origin });
	const loadScene = () => import("../lib/scene3d").then((m) => m.createMinesScene);
</script>

<div class="arc-panel tone-cyan max-w-full overflow-auto p-2 sm:p-3">
	<!-- Nothing here to select or preview: a held finger is a flag. -->
	<div
		bind:this={well}
		class="arc-well relative mx-auto grid w-fit gap-px bg-line/40 p-1 pt-6 select-none [-webkit-touch-callout:none]"
		style={`grid-template-columns: repeat(${grid[0]?.length ?? 0}, max-content);`}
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
					{solid}
				/>
			{/each}
		{/each}
		{#if well}
			<!-- Blocks, flags and mines over the squares; the room above the first row is for flags. -->
			<Scene3D load={loadScene} data={sceneData} anchor={well} class="absolute inset-0 z-10" onReady={(ok) => (solid = ok)} />
		{/if}
	</div>
</div>
