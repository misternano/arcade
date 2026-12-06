<script lang="ts">
	import Square from "./Square.svelte"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { SnakeData } from "../lib/scene3d"
	interface Props {
		score: number;
		highestScore: number;
		board: Array<Array<"S" | "A" | null>>;
		headX: number;
		headY: number;
		/** The snake, head first, as [x, y] in the game's own coordinates. */
		snake?: ReadonlyArray<readonly [number, number]>;
		crashed?: boolean;
		tickMs?: number;
	}

	let {
		score,
		highestScore,
		board,
		headX,
		headY,
		snake = [],
		crashed = false,
		tickMs = 150
	}: Props = $props();

	// The board draws column by column (board[y] is a column), so a cell [x, y] sits at column y, row x.
	let well = $state<HTMLDivElement>()
	let solid = $state(false)
	const findApple = (): readonly [number, number] | null => {
		for (let y = 0; y < board.length; y++) {
			const x = board[y]!.indexOf("A")
			if (x >= 0) return [y, x]
		}
		return null
	}
	const sceneData: SnakeData = $derived({
		body: snake.map(([x, y]) => [y, x] as const),
		apple: findApple(),
		crashed,
		size: board.length,
		tickMs
	})
	const loadScene = () => import("../lib/scene3d").then((m) => m.createSnakeScene)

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

	<div bind:this={well} class="arc-well relative flex w-full">
		{#each board as row, y}
			<div>
				{#each row as square, x}
					<Square object={square} isHead={square === "S" && x === headX && y === headY} {solid} id={`${y}-${x}`} />
				{/each}
			</div>
		{/each}
		{#if well}
			<!-- The snake and apple in 3D; reaches above the board for their height and flying wreckage. -->
			<Scene3D load={loadScene} data={sceneData} anchor={well} class="absolute z-10" style="inset: -40px -20px 0 0;" onReady={(ok) => (solid = ok)} />
		{/if}
	</div>
</div>
