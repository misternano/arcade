<script lang="ts">
	import { Board, GameHeader } from "./components";
	import { minesweeper } from "./lib/util";
	import { onDestroy, onMount, untrack } from "svelte";
	import { watchDebugFlag, type StopWatchingDebug } from "#lib/debug.ts";
	import { unlockAchievement } from "#lib/achievements.ts";
	import { coinSlot } from "#lib/coinSlot.svelte.ts";
	import { ECONOMY } from "#lib/economy.ts";
	import { Token, CoinGate, HowToPlay } from "../components";

	onMount(() => {
		stopDebug = watchDebugFlag("minesweeper", (next) => {
			if (next !== debug) debug = next;
		});
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem;width:100%;");
	})

	/** The result card waits a moment so the board's blast (or win wave) can play first. */
	let resultShown = $state(false);
	$effect(() => {
		const done = $minesweeper.status === "won" || $minesweeper.status === "lost";
		if (!done) {
			resultShown = false;
			return;
		}
		const quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const id = setTimeout(() => (resultShown = true), quick ? 0 : 1100);
		return () => clearTimeout(id);
	});

	// Each board costs an entry fee by difficulty and pays its prize for a clear. Custom boards are free
	// play. Changing difficulty before the first click refunds the fee; a fresh board after that (new
	// game, new difficulty) forfeits the round and asks for another coin.
	const slot = coinSlot("Minesweeper");
	const stakes = $derived(
		$minesweeper.difficulty.key === "custom" ? null : ECONOMY.minesweeper[$minesweeper.difficulty.key]
	);
	let played = false;
	/** Set by "play again", so the next fresh board takes another coin straight away. */
	let pendingAgain = false;
	let lastKey = untrack(() => $minesweeper.difficulty.key);
	$effect.pre(() => {
		const key = $minesweeper.difficulty.key;
		untrack(() => {
			if (key !== lastKey) {
				const from = lastKey;
				lastKey = key;
				if (slot.paid && !played) slot.cancel();
				else if (from === "custom") slot.reset();
			}
			if (key === "custom" && slot.waiting) slot.free();
		});
	});

	/** A fresh board: settle whatever was left of the last one and set the slot for the next. */
	const freshBoard = () => {
		slot.settle(0);
		if (!stakes) slot.free();
		else if (pendingAgain) slot.again(stakes.fee);
		else slot.reset();
		pendingAgain = false;
		played = false;
	};

	const playAgain = () => {
		pendingAgain = true;
		reset();
	};

	/** The square last clicked, for the 3D layer's cascades and blasts. */
	let origin = $state<readonly [number, number] | null>(null);

	const onReveal = (r: number, c: number) => {
		played = true;
		origin = [r, c];
		const cell = $minesweeper.grid[r]?.[c];
		const safeRemainingBefore = $minesweeper.difficulty.rows * $minesweeper.difficulty.cols - $minesweeper.difficulty.mines - $minesweeper.revealedSafe;
		const flagsBefore = $minesweeper.flags;
		if (cell && !cell.revealed && !cell.flagged && !cell.mine && cell.adj >= 3) unlockAchievement("minesweeper-brave-click");
		minesweeper.reveal(r, c);
		if (safeRemainingBefore === 1 && flagsBefore === $minesweeper.difficulty.mines - 1) unlockAchievement("minesweeper-one-left");
	};
	const onFlag = (r: number, c: number) => {
		played = true;
		origin = [r, c];
		const cell = $minesweeper.grid[r]?.[c];
		minesweeper.flag(r, c);
		if (cell && !cell.revealed && !cell.flagged) {
			manualFlagsThisGame++;
			unlockAchievement("minesweeper-first-flag");
		}
	};
	const onChord = (r: number, c: number) => {
		origin = [r, c];
		minesweeper.chord(r, c);
	};

	const reset = () => {
		resetThisGame = true;
		manualFlagsThisGame = 0;
		minesweeper.reset();
	};

	// Handling debug menu
	let debug = $state(false)
	let stopDebug: StopWatchingDebug | null = null

	let hovered = $state<{ r: number; c: number } | null>(null);
	let manualFlagsThisGame = 0;
	let resetThisGame = false;
	let lastStatus = untrack(() => $minesweeper.status);
	const onHover = (r: number, c: number) => (hovered = { r, c });
	const onLeave = () => (hovered = null)

	let hoveredCell =
		$derived(hovered && $minesweeper.grid[hovered.r] && $minesweeper.grid[hovered.r][hovered.c]
			? $minesweeper.grid[hovered.r][hovered.c]
			: null);

	let hoveredLabel = $derived((() => {
		if (!hoveredCell) return "-";
		if (hoveredCell.mine) return "bomb";
		if (hoveredCell.adj > 0) return `empty (${hoveredCell.adj})`;
		return "empty";
	})());

	// Track round boundaries, then score a win once the board reports it.
	$effect.pre(() => {
		const game = $minesweeper;
		untrack(() => {
			if (lastStatus !== game.status) {
				if (game.status === "ready") {
					manualFlagsThisGame = 0;
					resetThisGame = false;
					freshBoard();
				}
				lastStatus = game.status;
			}

			if (game.status === "lost") slot.settle(0);
			if (game.status === "won") {
				slot.settle(stakes?.prize ?? 0);
				unlockAchievement("win-minesweeper");
				if (manualFlagsThisGame === 0) unlockAchievement("minesweeper-no-flags");
				if (!resetThisGame) unlockAchievement("minesweeper-perfect-sweep");
				if (game.difficulty.key === "beginner" && game.elapsedMs <= 60_000) unlockAchievement("minesweeper-speed-sweep");
			}
		});
	});

	onDestroy(() => {
		stopDebug?.();
	});
</script>

{#if debug}
	<div class="arc-panel tone-yellow fixed top-20 right-4 z-40 w-60 space-y-1 p-3 text-lg leading-tight">
		<div class="flex justify-between">
			<span class="font-pixel-label text-[0.5rem] text-neon-yellow">Debug</span>
			<span>status: {$minesweeper.status}</span>
		</div>
		<div class="flex justify-between"><span class="text-dim">cell</span><span>{hoveredLabel}</span></div>
		<button type="button" onclick={playAgain} class="arc-btn tone-yellow mt-2 w-full">Reset</button>
	</div>
{/if}

<main class="@container min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Flags &amp; nerve</p>
		<h1 class="arc-title tone-cyan mt-4 text-2xl min-[400px]:text-3xl @xl:text-5xl">Minesweeper</h1>
	</header>

	<div class="mx-auto flex w-fit max-w-full flex-col items-center gap-5">
		<GameHeader />

		<div class="relative max-w-full">
			<Board
				grid={$minesweeper.grid}
				status={$minesweeper.status}
				{onReveal}
				{onFlag}
				{onChord}
				{onHover}
				{onLeave}
				{hovered}
				{origin}
			/>

			{#if stakes}
				<CoinGate {slot} fee={stakes.fee} prize={`Clear it to win ${stakes.prize}`} tone="tone-cyan" />
			{/if}

			{#if resultShown && ($minesweeper.status === "won" || $minesweeper.status === "lost")}
				<div class="absolute inset-0 z-20 grid place-items-center p-4">
					<div class="absolute inset-0 bg-ink/70"></div>
					<div class={`arc-panel animate-pop-in relative w-full max-w-sm p-6 text-center ${$minesweeper.status === "won" ? "tone-lime" : "tone-red"}`}>
						<h2 class="arc-title text-2xl text-(--tone) sm:text-3xl">
							{$minesweeper.status === "won" ? "You win" : "Boom"}
						</h2>
						<p class="mt-3 text-2xl leading-none text-phosphor">
							{$minesweeper.status === "won" ? "Clean sweep. No guesses needed." : "That one was armed."}
						</p>
						{#if slot.paid}
							<p class="mt-3 flex items-center justify-center gap-1.5 text-xl leading-none {slot.won ? 'text-neon-lime' : 'text-neon-red'}">
								<Token size={14} class="fill-current" /> {slot.won ? `+${slot.won} tokens` : `−${stakes?.fee ?? 0} tokens`}
							</p>
						{/if}
						<button type="button" onclick={playAgain} class="arc-btn tone-yellow mt-5">
							Play again{slot.paid && stakes ? ` · ${stakes.fee}` : ""}
						</button>
					</div>
				</div>
			{/if}
		</div>
	</div>

	<!-- Outside the column above, which is only as wide as the board. -->
	<HowToPlay class="mt-5">
		<p>Click to reveal, right-click (or hold, on a touch screen) to flag. A number says how many mines touch it; once they're all flagged, click it to open the rest.</p>
	</HowToPlay>
</main>
