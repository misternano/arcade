<script lang="ts">
	import { minesweeper, minesLeft, elapsedSeconds, DIFFICULTIES, clampCustomDifficulty, type DifficultyKey } from "../lib/util";
	import { onDestroy } from "svelte";
	import { Bomb, Clock, Frown, Laugh, Smile } from "@lucide/svelte";

	let customRows = $state(16);
	let customCols = $state(16);
	let customMines = $state(40);

	let selectedDifficulty = $state<DifficultyKey>("beginner");

	let customApplyTimer: number | null = null;

	const startPreset = (key: DifficultyKey) => {
		if (key === "custom") {
			const d = clampCustomDifficulty(customRows, customCols, customMines);
			customRows = d.rows;
			customCols = d.cols;
			customMines = d.mines;
			minesweeper.newGame("custom", { rows: customRows, cols: customCols, mines: customMines });
			return;
		}
		minesweeper.newGame(key);
	};

	const onDifficultyChange = (e: Event) => {
		const key = (e.currentTarget as HTMLSelectElement).value as DifficultyKey;
		selectedDifficulty = key;
		startPreset(key);
	};

	const scheduleApplyCustom = () => {
		if (selectedDifficulty !== "custom") return;

		if (customApplyTimer != null) clearTimeout(customApplyTimer);
		customApplyTimer = window.setTimeout(() => {
			startPreset("custom");
		}, 250);
	};

	onDestroy(() => {
		if (customApplyTimer != null) clearTimeout(customApplyTimer);
	});

	const formatTime = (secs: number) => {
		const m = Math.floor(secs / 60);
		const s = secs % 60;
		return `${m}:${s.toString().padStart(2, "0")}`;
	};
</script>

<div class="arc-panel tone-cyan flex w-full flex-col gap-3 p-3">
	<div class="flex items-center justify-between gap-3">
		<div class="flex items-center gap-1.5 border-2 border-black bg-ink px-2 py-1.5 font-pixel text-xs text-neon-red shadow-[inset_2px_2px_0_rgb(0_0_0/0.6)]" title="Mines left">
			<Bomb size={14} strokeWidth={2.5} />
			<span class="sr-only">Mines: </span>
			<span class="arc-glow tabular-nums">{String(Math.max(0, $minesLeft)).padStart(3, "0")}</span>
		</div>

		<button
			type="button"
			class="arc-btn tone-yellow size-10 p-0"
			onclick={() => startPreset(selectedDifficulty)}
			aria-label="New game"
			title="New game"
		>
			{#if $minesweeper.status === "lost"}
				<Frown size={20} strokeWidth={2.5} />
			{:else if $minesweeper.status === "won"}
				<Laugh size={20} strokeWidth={2.5} />
			{:else}
				<Smile size={20} strokeWidth={2.5} />
			{/if}
		</button>

		<div class="flex items-center gap-1.5 border-2 border-black bg-ink px-2 py-1.5 font-pixel text-xs text-neon-red shadow-[inset_2px_2px_0_rgb(0_0_0/0.6)]" title="Time">
			<Clock size={14} strokeWidth={2.5} />
			<span class="sr-only">Time:</span>
			<span class="arc-glow tabular-nums">{formatTime($elapsedSeconds)}</span>
		</div>
	</div>

	<div class="flex flex-wrap items-center justify-center gap-2">
		<select class="arc-input px-2 py-0.5 text-xl" bind:value={selectedDifficulty} onchange={onDifficultyChange} aria-label="Difficulty">
			<option value="beginner">{DIFFICULTIES.beginner.label}</option>
			<option value="intermediate">{DIFFICULTIES.intermediate.label}</option>
			<option value="expert">{DIFFICULTIES.expert.label}</option>
			<option value="custom">Custom</option>
		</select>

		{#if selectedDifficulty === "custom"}
			<div class="arc-input flex items-center gap-1.5 px-2 py-0.5 text-xl">
				<input class="w-12 bg-transparent tabular-nums outline-hidden" type="number" min="5" max="40" aria-label="Rows" bind:value={customRows} oninput={scheduleApplyCustom} />
				<span class="text-faint">×</span>
				<input class="w-12 bg-transparent tabular-nums outline-hidden" type="number" min="5" max="60" aria-label="Columns" bind:value={customCols} oninput={scheduleApplyCustom} />
				<span class="text-faint">•</span>
				<input class="w-14 bg-transparent tabular-nums outline-hidden" type="number" min="1" aria-label="Mines" bind:value={customMines} oninput={scheduleApplyCustom} />
			</div>
			<button type="button" onclick={() => startPreset("custom")} class="arc-btn px-3 py-2">Apply</button>
		{/if}
	</div>
</div>
