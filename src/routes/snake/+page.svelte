<script lang="ts">
	import { Game } from "./components";
	import { Token, CoinGate, HowToPlay } from "../components";
	import { coinSlot } from "#lib/coinSlot.svelte.ts";
	import { ECONOMY } from "#lib/economy.ts";
	import { onDestroy, onMount } from "svelte";
	import { readNumberStorage, STORAGE_KEYS, writeNumberStorage } from "#lib/storage.ts";
	import { watchDebugFlag, type StopWatchingDebug } from "#lib/debug.ts";
	import { unlockAchievement, unlockSnakeScoreAchievements } from "#lib/achievements.ts";

	onMount(() => {
		stopDebug = watchDebugFlag("snake", (next) => {
			if (next !== debug) debug = next;
		});
		try {
			drawSnake();
			play();
			highestScore = loadHighestScore();
			console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem");
		} catch (_) {
			console.error("[Error mounting snake:hiScore] ",_)
		}
	});

	const State = { Playing: 0, End: 1, Paused: 2 } as const;
	type State = (typeof State)[keyof typeof State];

	type Dir = "YD" | "YU" | "XL" | "XR";

	// The board waits, paused, behind the coin slot until a run is paid for or started free.
	let gameState = $state<State>(State.Paused);
	const slot = coinSlot("Snake");
	const FEE = ECONOMY.snake.fee;
	const squareCount = 20;

	let board = $state(new Array(squareCount).fill(null).map(() => new Array(squareCount).fill(null)));
	let snake = $state<Array<[number, number]>>([[5, 5]]);

	let curDir = $state<Dir>("YD");
	/** Turns waiting for the next steps, oldest first, so two quick presses both count. */
	let turns = $state<Dir[]>([]);
	const queuedDir = $derived(turns[0] ?? null);
	const MAX_TURNS = 3;

	let apple: [number, number] | null = null;
	let highestScore = $state(0);
	let score = $state<number>(0);
	let playTimer: ReturnType<typeof setTimeout> | null = null;
	let destroyed = false;
	let pausedThisRun = false;

	const loadHighestScore = () => {
		return readNumberStorage(STORAGE_KEYS.games.snake.hiScore, 0, { min: 0 });
	};

	const saveHighestScore = () => {
		writeNumberStorage(STORAGE_KEYS.games.snake.hiScore, highestScore);
	};

	const isOpposite = (a: Dir, b: Dir) =>
		(a === "YU" && b === "YD") ||
		(a === "YD" && b === "YU") ||
		(a === "XL" && b === "XR") ||
		(a === "XR" && b === "XL");

	const requestDir = (next: Dir) => {
		if (gameState !== State.Playing) return;
		// Each turn is checked against the one before it, so up-then-left reverses in two steps.
		const last = turns.at(-1) ?? curDir;
		if (next === last || isOpposite(next, last) || turns.length >= MAX_TURNS) return;
		turns = [...turns, next];
	};

	const drawSnake = () => {
		board = new Array(squareCount).fill(null).map(() => new Array(squareCount).fill(null));

		snake.forEach(([x, y]) => {
			board[y][x] = "S";
		});

		if (apple) board[apple[1]][apple[0]] = "A";
	};

	const getAppleCoordinates: () => [number, number] = () => {
		const x = Math.round(Math.random() * 100) % squareCount;
		const y = Math.round(Math.random() * 100) % squareCount;
		const coordinates: [number, number] = [x, y];

		if (snake.find(([sx, sy]) => sx === coordinates[0] && sy === coordinates[1])) return getAppleCoordinates();
		return coordinates;
	};

	const play = () => {
		if (destroyed) return;

		if (gameState === State.Playing) {
			if (turns.length) {
				curDir = turns[0];
				turns = turns.slice(1);
			}

			let prevHead: [number, number] = [snake[0][0], snake[0][1]];

			switch (curDir) {
				case "YD":
					snake[0][1] = snake[0][1] + 1;
					if (snake[0][1] >= squareCount) snake[0][1] = 0;
					break;
				case "YU":
					snake[0][1] = snake[0][1] - 1;
					if (snake[0][1] < 0) snake[0][1] = squareCount - 1;
					break;
				case "XR":
					snake[0][0] = snake[0][0] + 1;
					if (snake[0][0] >= squareCount) snake[0][0] = 0;
					break;
				case "XL":
					snake[0][0] = snake[0][0] - 1;
					if (snake[0][0] < 0) snake[0][0] = squareCount - 1;
					break;
			}

			if (snake.slice(1).find(([x, y]) => x === snake[0][0] && y === snake[0][1])) {
				if (score === 1) unlockAchievement("snake-tiny-appetite");
				saveHighestScore();
				gameState = State.End;
				slot.settle(score * ECONOMY.snake.perApple);
				return;
			}

			for (let i = 1; i < snake.length; i++) {
				const temp = snake[i];
				snake[i] = prevHead;
				prevHead = temp;
			}

			if (!apple || (apple[0] === snake[0][0] && apple[1] === snake[0][1])) {
				if (apple) {
					snake.push(prevHead);
					score++;
					unlockSnakeScoreAchievements(score);
					if (score >= 30 && !pausedThisRun) unlockAchievement("snake-no-brakes");
				}
				apple = getAppleCoordinates();
			}

			if (
				snake.length >= 5 &&
				snake.slice(1).some(([x, y]) => Math.abs(x - snake[0][0]) + Math.abs(y - snake[0][1]) === 1)
			) {
				unlockAchievement("snake-close-call");
			}

			if (score > highestScore) highestScore = score;

			drawSnake();
		}

		playTimer = setTimeout(play, 150);
	};

	const togglePause = () => {
		if (slot.waiting) return;
		if (gameState === State.Playing) {
			pausedThisRun = true;
			gameState = State.Paused;
		}
		else if (gameState === State.Paused) gameState = State.Playing;
		else {
			apple = getAppleCoordinates();
			board = new Array(squareCount).fill(null).map(() => new Array(squareCount).fill(null));
			snake = [[5, 5]];
			curDir = "YD";
			turns = [];

			highestScore = loadHighestScore();
			score = 0;
			pausedThisRun = false;
			// Another coin (or another free run) and straight back in; the gate shows if the tokens ran out.
			slot.again(FEE);
			gameState = slot.waiting ? State.Paused : State.Playing;
			drawSnake();
			play();
		}
	};

	const onKeyDown = (e: KeyboardEvent) => {
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const handledKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "a", "d", "w", "s", " "]);
		if (!handledKeys.has(key) || e.metaKey || e.ctrlKey || e.altKey) return;
		e.preventDefault();
		if (e.repeat) return;

		if (gameState === State.Playing) {
			switch (key) {
				case "ArrowLeft":
				case "a":
					requestDir("YU");
					break;
				case "ArrowRight":
				case "d":
					requestDir("YD");
					break;
				case "ArrowUp":
				case "w":
					requestDir("XL");
					break;
				case "ArrowDown":
				case "s":
					requestDir("XR");
					break;
			}
		}

		if (e.code === "Space") togglePause();
	};

	/** The game-over card waits a moment so the crash can play out on the board. */
	let endShown = $state(false)
	$effect(() => {
		if (gameState !== State.End) {
			endShown = false
			return
		}
		const quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches
		const id = setTimeout(() => (endShown = true), quick ? 0 : 900)
		return () => clearTimeout(id)
	})

	// Handling debug menu
	let debug = $state(false)
	let stopDebug: StopWatchingDebug | null = null

	onDestroy(() => {
		destroyed = true;
		if (playTimer != null) clearTimeout(playTimer);
		stopDebug?.();
	});

	// Swipes steer by the board as it looks on screen. The board is stored sideways (a row of `board` is a
	// screen column), the same as the arrow keys above: left/right move along Y, up/down along X. A turn
	// fires as soon as the finger has moved far enough, and the next turn measures from there, so one
	// continuous stroke can steer round a corner without lifting.
	const SWIPE_STEP = 18;
	let swipeFrom: { id: number; x: number; y: number } | null = null;

	const onPointerDown = (e: PointerEvent) => {
		if (e.pointerType === "mouse") return;
		swipeFrom = { id: e.pointerId, x: e.clientX, y: e.clientY };
	};

	const onPointerMove = (e: PointerEvent) => {
		if (!swipeFrom || e.pointerId !== swipeFrom.id) return;
		const dx = e.clientX - swipeFrom.x;
		const dy = e.clientY - swipeFrom.y;
		if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_STEP) return;
		if (Math.abs(dx) > Math.abs(dy)) requestDir(dx > 0 ? "YD" : "YU");
		else requestDir(dy > 0 ? "XR" : "XL");
		swipeFrom = { id: e.pointerId, x: e.clientX, y: e.clientY };
	};

	const onPointerEnd = (e: PointerEvent) => {
		if (swipeFrom?.id === e.pointerId) swipeFrom = null;
	};
</script>

<svelte:window onkeydown={onKeyDown} />

{#if debug}
	<div class="arc-panel tone-yellow fixed top-20 right-4 z-40 w-60 space-y-1 p-3 text-lg leading-tight">
		<div class="flex justify-between">
			<span class="font-pixel-label text-[0.5rem] text-neon-yellow">Debug</span>
			<span>state: {gameState}</span>
		</div>
		<div class="flex justify-between"><span class="text-dim">direction</span><span>{curDir}</span></div>
		<div class="flex justify-between"><span class="text-dim">queued dir</span><span>{queuedDir}</span></div>
		<button type="button" onclick={togglePause} class="arc-btn tone-yellow mt-2 w-full">Reset</button>
	</div>
{/if}

<main
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerEnd}
	onpointercancel={onPointerEnd}
	class="flex min-h-screen touch-none flex-col items-center px-2 pt-28 pb-16 sm:px-5 md:pt-14"
>
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Score chase</p>
		<h1 class="arc-title tone-lime mt-4 text-3xl sm:text-5xl">Snake</h1>
	</header>

	<div class="relative">
		<Game highestScore={highestScore} score={score} board={board} headX={snake[0][0]} headY={snake[0][1]} {snake} crashed={gameState === State.End} />
		<CoinGate {slot} fee={FEE} prize={`${ECONOMY.snake.perApple} tokens per apple`} tone="tone-lime" onstart={() => (gameState = State.Playing)} />
		{#if (gameState === State.Paused && !slot.waiting) || (gameState === State.End && endShown)}
			<div class="absolute inset-0 z-20 grid place-items-center p-4">
				<div class="absolute inset-0 bg-ink/70"></div>
				<div class={`arc-panel animate-pop-in relative w-full max-w-sm p-6 text-center ${gameState === State.Paused ? "tone-lime" : "tone-red"}`}>
					<h2 class="arc-title text-2xl text-(--tone) sm:text-3xl">
						{gameState === State.Paused ? "PAUSED" : "Game over"}
					</h2>
					{#if gameState === State.End}
						<p class="font-pixel-label mt-4 text-[0.55rem] text-neon-yellow">Hi score {highestScore}</p>
						{#if slot.paid}
							<p class="mt-3 flex items-center justify-center gap-1.5 text-xl leading-none text-neon-lime">
								<Token size={14} class="fill-current" /> +{slot.won ?? 0} tokens
							</p>
						{:else}
							<p class="mt-3 text-lg leading-none text-faint">Free play · no tokens</p>
						{/if}
					{/if}
					<button type="button" onclick={togglePause} class="arc-btn tone-yellow mt-5">
						{gameState === State.Paused ? "Resume" : slot.paid ? `Play Again · ${FEE}` : "Play Again"}
					</button>
				</div>
			</div>
		{/if}
	</div>

	<button
		onclick={togglePause}
		class={`${gameState === State.Paused ? "invisible" : ""} arc-btn arc-btn-ghost tone-lime mt-8`}
	>
		Pause
	</button>
	<HowToPlay class="mt-6">
		<p>Eat apples to grow. Go off one edge and you come back on the other; run into yourself and it's over.</p>
		<p>Arrows, WASD or swipe to steer. Space pauses.</p>
	</HowToPlay>
</main>
