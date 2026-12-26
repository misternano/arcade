<script lang="ts" module>
	/** Named for the way the game counts: x is a cell's row, y its column. */
	export type Dir = "YD" | "YU" | "XL" | "XR";
	export type Cell = [x: number, y: number];
</script>

<script lang="ts">
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { Motion, SnakeData } from "../lib/scene3d"

	/**
	 * The board. The snake lives in 3D (lib/scene3d.ts); until that is ready, or without WebGL, it is drawn
	 * flat, as one joined-up ribbon.
	 */
	interface Props {
		score: number;
		highestScore: number;
		/** Cells along each side. */
		size: number;
		/** Head first. */
		snake: ReadonlyArray<Cell>;
		/** Which way the head faces. */
		dir: Dir;
		apple: Cell | null;
		crashed?: boolean;
		/** Kept up to date by the game's loop, every frame. */
		motion: Readonly<Motion>;
	}

	let { score, highestScore, size, snake, dir, apple, crashed = false, motion }: Props = $props();

	let well = $state<HTMLDivElement>()
	let solid = $state(false)
	const sceneData: SnakeData = $derived({
		body: snake.map(([x, y]) => [y, x] as const),
		apple: apple && [apple[1], apple[0]],
		crashed,
		size,
		motion
	})
	const loadScene = () => import("../lib/scene3d").then((m) => m.createSnakeScene)

	const FACING: Record<Dir, number> = { YD: 0, XR: 90, YU: 180, XL: 270 };

	/** Eight pixels a side: r red, w shine, d shade, s stem, g leaf. */
	const APPLE = ["....sg..", "...sgg..", ".rrsrrr.", "rwwrrrrd", "rwrrrrrd", "rrrrrrrd", ".rrrrrd.", "..rrdd.."];
	const INK: Record<string, string> = { r: "#ff4d5e", w: "#ffc2c8", d: "#b3202f", s: "#8a5a2e", g: "#8cff5a" };

	/** One step from `a` towards its neighbour `b`, which may be round the edge of the board. */
	const step = (a: number, b: number) => (b - a > 1 ? -1 : b - a < -1 ? 1 : b - a);

	const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

	/** A piece of the body: a block inset by `gap`, reaching the cell's edge wherever it joins its neighbours. */
	const piece = ([x, y]: Cell, i: number) => {
		const gap = i && i === snake.length - 1 ? 0.27 : 0.11;
		const wide = 1 - gap * 2;
		let d = rect(y + gap, x + gap, wide, wide);
		for (const next of [snake[i - 1], snake[i + 1]]) {
			if (!next) continue;
			const down = step(x, next[0]);
			const across = step(y, next[1]);
			// From the middle of the block, so there is no seam where the two meet.
			if (across) d += rect(y + (across > 0 ? 0.5 : 0), x + gap, 0.5, wide);
			else d += rect(y + gap, x + (down > 0 ? 0.5 : 0), wide, 0.5);
		}
		return d;
	};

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

	<div
		bind:this={well}
		class="arc-well relative aspect-[1.233/1] w-[320px] min-[400px]:w-[340px] sm:w-[420px] md:w-[460px] md:@min-[34rem]:w-[580px]"
		role="img"
		aria-label={`Snake, ${snake.length} long`}
		data-board
		data-snake={snake.length}
		data-head={snake[0]?.join()}
		data-dir={dir}
		data-apple={apple?.join()}
		data-crashed={crashed || undefined}
	>
		{#if !solid}
			<svg viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" class="absolute inset-0 size-full">
				<pattern id="snake-check" width="2" height="2" patternUnits="userSpaceOnUse">
					<rect width="2" height="2" fill="#130f2a" />
					<path d="M0 0h1v1H0zM1 1h1v1H1z" fill="#1f1943" />
				</pattern>
				<rect width={size} height={size} fill="url(#snake-check)" />
				{#if apple}
					<g transform={`translate(${apple[1]} ${apple[0]}) scale(${1 / 8})`}>
						{#each APPLE as row, y (y)}
							{#each row as ink, x (x)}
								{#if INK[ink]}<rect {x} {y} width="1" height="1" fill={INK[ink]} />{/if}
							{/each}
						{/each}
					</g>
				{/if}
				{#if snake.length}
					<path d={snake.map(piece).join("")} fill="#5fd235" />
					<!-- Drawn facing right, then turned. -->
					<g transform={`translate(${snake[0]![1]} ${snake[0]![0]}) rotate(${FACING[dir]} 0.5 0.5)`}>
						<rect x="0.02" y="0.02" width="0.96" height="0.96" fill={crashed ? "#ff4d5e" : "#d6ffbf"} />
						<rect x="0.52" y="0.14" width="0.26" height="0.26" fill="#0b0916" />
						<rect x="0.52" y="0.6" width="0.26" height="0.26" fill="#0b0916" />
					</g>
				{/if}
			</svg>
		{/if}
		{#if well}
			<!-- Reaches past the board for the wreckage of a crash. -->
			<Scene3D load={loadScene} data={sceneData} anchor={well} options={{ ground: false }} class="absolute z-10" style="inset: -44px -14px 0;" onReady={(ok) => (solid = ok)} />
		{/if}
	</div>
</div>
