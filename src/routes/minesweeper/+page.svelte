<script lang="ts">
	import { Board } from "./components";
	import { DIFFICULTIES, clampCustomDifficulty, elapsedSeconds, minesLeft, minesweeper, type DifficultyKey } from "./lib/util";
	import { onMount, untrack } from "svelte";
	import { Bomb, Clock, Frown, Laugh, RotateCcw, Smile } from "@lucide/svelte";
	import { debugFlag } from "#lib/debugFlag.svelte.ts";
	import { unlockAchievement } from "#lib/achievements.ts";
	import { coinSlot } from "#lib/coinSlot.svelte.ts";
	import { ECONOMY } from "#lib/economy.ts";
	import { clock } from "#lib/gameUtils.ts";
	import { Choice, CoinGate, DebugPanel, GameFrame, ResultCard, Stats } from "../components";

	onMount(() => {
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem;width:100%;");
	})

	// The game outlives the page: come back to a fresh board, not to where the last visit left off.
	untrack(() => $minesweeper.status !== "ready" && minesweeper.reset());

	// Each board costs an entry fee by difficulty and pays its prize for a clear. Custom boards are free play.
	const slot = coinSlot("Minesweeper");
	const stakesOf = (key: DifficultyKey) => (key === "custom" ? null : ECONOMY.minesweeper[key]);
	const level = $derived($minesweeper.difficulty.key);
	const stakes = $derived(stakesOf(level));
	const over = $derived($minesweeper.status === "won" || $minesweeper.status === "lost");

	let custom = $state({ rows: 16, cols: 16, mines: 40 });

	/** A fresh board. Leaving one part-way loses the fee; leaving an untouched one for other stakes gives it back. */
	const newGame = (key: DifficultyKey = level) => {
		const untouched = $minesweeper.status === "ready" && !$minesweeper.flags;
		const next = stakesOf(key);
		if (untouched) {
			if (key !== level) slot.cancel();
		} else if (over && key === level && next) slot.again(next.fee);
		else {
			slot.settle(0);
			slot.reset();
		}
		if (!next) slot.free();
		if (!untouched) gaveUp = !over;
		manualFlagsThisGame = 0;
		minesweeper.newGame(key, custom);
	};

	const applyCustom = () => {
		const { rows, cols, mines } = clampCustomDifficulty(custom.rows, custom.cols, custom.mines);
		custom = { rows, cols, mines };
		newGame("custom");
	};

	const LEVELS = [...Object.values(DIFFICULTIES).map((d) => ({ value: d.key, label: d.label })), { value: "custom" as const, label: "Custom" }];
	const SIZES = [
		{ key: "rows", label: "Rows", max: 40 },
		{ key: "cols", label: "Columns", max: 60 },
		{ key: "mines", label: "Mines", max: 2391 }
	] as const;

	/** Pays out and hands out the trophies, once a click has ended the game. */
	const finish = () => {
		const { status, difficulty, elapsedMs } = $minesweeper;
		if (status === "lost") slot.settle(0);
		if (status !== "won") return;
		slot.settle(stakes?.prize ?? 0);
		unlockAchievement("win-minesweeper");
		if (!gaveUp) unlockAchievement("minesweeper-perfect-sweep");
		if (manualFlagsThisGame === 0) unlockAchievement("minesweeper-no-flags");
		if (difficulty.key === "beginner" && elapsedMs <= 60_000) unlockAchievement("minesweeper-speed-sweep");
	};

	/** The square last clicked, for the 3D layer's cascades and blasts. */
	let origin = $state<readonly [number, number] | null>(null);

	const onReveal = (r: number, c: number) => {
		origin = [r, c];
		const cell = $minesweeper.grid[r]?.[c];
		const safeRemainingBefore = $minesweeper.difficulty.rows * $minesweeper.difficulty.cols - $minesweeper.difficulty.mines - $minesweeper.revealedSafe;
		const flagsBefore = $minesweeper.flags;
		if (cell && !cell.revealed && !cell.flagged && !cell.mine && cell.adj >= 3) unlockAchievement("minesweeper-brave-click");
		minesweeper.reveal(r, c);
		if (safeRemainingBefore === 1 && flagsBefore === $minesweeper.difficulty.mines - 1) unlockAchievement("minesweeper-one-left");
		finish();
	};
	const onFlag = (r: number, c: number) => {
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
		finish();
	};

	const debug = debugFlag("minesweeper");

	let hovered = $state<{ r: number; c: number } | null>(null);
	let manualFlagsThisGame = 0;
	/** The board before this one was left part-way. */
	let gaveUp = false;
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
</script>

{#if debug.on}
	<DebugPanel status={`status: ${$minesweeper.status}`} rows={[["cell", hoveredLabel]]} onReset={() => newGame()} />
{/if}

<GameFrame game="minesweeper" kicker="Flags & nerve" wide={$minesweeper.difficulty.cols > 20} moreRows={level === "custom" ? 1 : 0}>
	{#snippet top()}
		<Stats
			stats={[
				{ label: "Mines", value: $minesLeft, icon: Bomb },
				{ label: "Time", value: clock($elapsedSeconds), icon: Clock }
			]}
		>
			{@const Face = $minesweeper.status === "lost" ? Frown : $minesweeper.status === "won" ? Laugh : Smile}
			<button type="button" class="arc-btn tone-yellow size-13 p-0 sm:size-14" onclick={() => newGame()} aria-label="Restart" title="Restart">
				<Face size={26} strokeWidth={2.5} />
			</button>
		</Stats>
	{/snippet}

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

	{#snippet overlay()}
		{#if stakes}
			<CoinGate coin={slot} fee={stakes.fee} prize={`Win ${stakes.prize}`} tone="tone-cyan" />
		{/if}
		{#if over}
			{@const won = $minesweeper.status === "won"}
			<!-- Once the blast (or the wave of a win) has crossed the board. -->
			<ResultCard
				title={won ? "You win" : "Boom"}
				tone={won ? "tone-lime" : "tone-red"}
				line={won ? `in ${clock($elapsedSeconds)}` : undefined}
				coin={slot}
				fee={stakes?.fee}
				delay={1100}
				onagain={() => newGame()}
			/>
		{/if}
	{/snippet}

	{#snippet controls()}
		<div class="flex flex-wrap gap-2 sm:gap-3">
			<Choice label="Difficulty" options={LEVELS} value={level} onpick={newGame} class="grow basis-full sm:basis-auto" />
			{#if level === "custom"}
				<div class="arc-input flex h-10 grow items-center justify-center gap-1.5 px-2" role="group" aria-label="Board size">
					{#each SIZES as { key, label, max } (key)}
						{#if key === "cols"}<span class="text-faint" aria-hidden="true">×</span>{/if}
						{#if key === "mines"}<Bomb size={14} strokeWidth={2.5} class="ml-1 text-faint" />{/if}
						<input
							type="number"
							min={key === "mines" ? 1 : 5}
							{max}
							bind:value={custom[key]}
							onchange={applyCustom}
							class={`bg-transparent text-center tabular-nums outline-hidden ${key === "mines" ? "w-13" : "w-8"} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
							aria-label={label}
						/>
					{/each}
				</div>
			{/if}
			<button type="button" class="arc-btn tone-yellow h-10 grow py-0" onclick={() => newGame()}>
				<RotateCcw size={13} strokeWidth={2.5} /> New game
			</button>
		</div>
	{/snippet}

	{#snippet rules()}
		<p>Click to reveal, right-click (or hold, on a touch screen) to flag. A number says how many mines touch it; once they're all flagged, click it to open the rest.</p>
	{/snippet}
</GameFrame>
