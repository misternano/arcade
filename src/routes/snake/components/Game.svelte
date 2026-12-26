<script lang="ts" module>
	/** Named for the way the game counts: x is a cell's row, y its column. */
	export type Dir = "YD" | "YU" | "XL" | "XR";
	export type Cell = [x: number, y: number];
</script>

<script lang="ts">
	/**
	 * The board, seen straight from above. The snake is one joined-up ribbon in two greens, so its path
	 * stays easy to follow where it runs alongside itself.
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
	}

	let { score, highestScore, size, snake, dir, apple, crashed = false }: Props = $props();

	const FACING: Record<Dir, number> = { YD: 0, XR: 90, YU: 180, XL: 270 };

	/** Eight pixels a side: r red, w shine, d shade, s stem, g leaf. */
	const APPLE = ["....sg..", "...sgg..", ".rrsrrr.", "rwwrrrrd", "rwrrrrrd", "rrrrrrrd", ".rrrrrd.", "..rrdd.."];
	const INK: Record<string, string> = { r: "#ff4d5e", w: "#ffc2c8", d: "#b3202f", s: "#8a5a2e", g: "#8cff5a" };

	/** One step from `a` towards its neighbour `b`, which may be round the edge of the board. */
	const step = (a: number, b: number) => (b - a > 1 ? -1 : b - a < -1 ? 1 : b - a);

	const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

	/** A piece of the body: a block inset by `gap`, reaching the cell's edge wherever it joins its neighbours. */
	const piece = (i: number) => {
		const [x, y] = snake[i]!;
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

	// Striped by cell, not by place in the snake, so the stripes hold still as it slides over them.
	const pieces = $derived(snake.map(([x, y], i) => ({ d: piece(i), odd: (x + y) % 2 === 1 })));
	const light = $derived(pieces.filter((p) => !p.odd).map((p) => p.d).join(""));
	const dark = $derived(pieces.filter((p) => p.odd).map((p) => p.d).join(""));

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

	<div class="arc-well">
		<svg
			viewBox={`0 0 ${size} ${size}`}
			shape-rendering="crispEdges"
			class="board block size-[320px] min-[400px]:size-[340px] sm:size-[380px] md:size-[420px] md:@min-[34rem]:size-[500px]"
			style={`background-size: ${200 / size}% ${200 / size}%`}
			role="img"
			aria-label={`Snake, ${snake.length} long`}
			data-board
		>
			{#if apple}
				<g transform={`translate(${apple[1]} ${apple[0]}) scale(${1 / 8})`} data-apple={`${apple[0]},${apple[1]}`}>
					{#each APPLE as row, y (y)}
						{#each row as ink, x (x)}
							{#if INK[ink]}<rect {x} {y} width="1" height="1" fill={INK[ink]} />{/if}
						{/each}
					{/each}
				</g>
			{/if}

			{#if snake.length}
				<g class={crashed ? "crashed" : ""} data-snake={snake.length}>
					<path d={light + dark} fill="#1f5c10" transform="translate(0 0.07)" />
					<path d={light} fill="#8cff5a" />
					<path d={dark} fill="#5fd235" />
					<!-- Drawn facing right, then turned. -->
					<g transform={`translate(${snake[0]![1]} ${snake[0]![0]}) rotate(${FACING[dir]} 0.5 0.5)`} data-head={`${snake[0]![0]},${snake[0]![1]}`}>
						<rect x="1" y="0.44" width="0.22" height="0.12" fill="#ff4d5e" />
						<rect x="0.02" y="0.02" width="0.96" height="0.96" fill="#d6ffbf" />
						<rect x="0.52" y="0.14" width="0.26" height="0.26" fill="#0b0916" />
						<rect x="0.52" y="0.6" width="0.26" height="0.26" fill="#0b0916" />
						<rect x="0.66" y="0.14" width="0.12" height="0.12" fill="#fff" />
						<rect x="0.66" y="0.6" width="0.12" height="0.12" fill="#fff" />
					</g>
				</g>
			{/if}
		</svg>
	</div>
</div>

<style>
	/* A faint check, two cells to a tile, to line the snake up by. */
	.board {
		background-image: repeating-conic-gradient(rgb(59 51 115 / 0.3) 0 25%, transparent 0 50%);
	}

	/* Hit: the whole snake blinks before the game-over card comes up. */
	.crashed {
		animation: hit 150ms steps(1, end) 4;
	}

	@keyframes hit {
		50% {
			opacity: 0.15;
		}
	}
</style>
