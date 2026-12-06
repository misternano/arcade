<script lang="ts">
	import { DIGITS, SIZE, cellKey, computeConflicts, generatePuzzleBoard, isBoardComplete, isDigit, solveBoard } from "./lib/util"
	import type { Board, Cell, Digit } from "./lib/util"
	import { Selector } from "./components";
	import { onMount, untrack } from "svelte";
	import { unlockAchievement } from "#lib/achievements.ts";
	import { debugFlag } from "#lib/debugFlag.svelte.ts";
	import { DebugPanel } from "../components";

	onMount(() => {
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem");
	})

	let board = $state<Board>(generatePuzzleBoard())
	let selectedRow = $state<number | null>(null)
	let selectedCol = $state<number | null>(null)
	let noteMode = $state(false)
	let hadConflict = $state(false)
	let clearedCell = $state(false)
	let startedAt = $state(Date.now())

	const clearSelection = () => {
		selectedRow = null
		selectedCol = null
	}

	const newGame = () => {
		clearSelection()
		board = generatePuzzleBoard()
		selectedRow = null
		selectedCol = null
		noteMode = false
		hadConflict = false
		clearedCell = false
		startedAt = Date.now()
	}

	const conflictSet: Set<string> = $derived(computeConflicts(board))

	/** Debug mode (localStorage `sudoku:debug` or `arcade:debug` = "1") pencils in a solution. */
	const debug = debugFlag("sudoku")
	/** A solution that keeps every value on the board, or failing that one from the givens alone. */
	const debugSolve = $derived.by(() => {
		if (!debug.on) return null
		const fromHere = solveBoard(board)
		if (fromHere) return { grid: fromHere, fromHere: true }
		const givens = solveBoard(board.map((row) => row.map((cell) => (cell.fixed ? cell : { ...cell, value: null }))))
		return givens ? { grid: givens, fromHere: false } : null
	})
	const filledCount = $derived(board.flat().filter((cell) => cell.value !== null).length)
	const wrongCount = $derived(
		debugSolve ? board.flat().filter((cell, i) => cell.value !== null && cell.value !== debugSolve.grid[Math.floor(i / SIZE)][i % SIZE]).length : 0
	)
	const hasWon = $derived(isBoardComplete(board) && conflictSet.size === 0)

	$effect.pre(() => {
		if (conflictSet.size > 0) hadConflict = true
	})

	$effect.pre(() => {
		if (!hasWon) return
		untrack(() => {
			unlockAchievement("win-sudoku")
			if (!hadConflict) unlockAchievement("sudoku-clean-board")
			if (!clearedCell) unlockAchievement("sudoku-no-eraser")
			if (Date.now() - startedAt <= 10 * 60 * 1000) unlockAchievement("sudoku-fast-logic")
		})
	})

	const selectCell = (r: number, c: number) => {
		if (board[r][c].fixed) return
		selectedRow = r
		selectedCol = c
	}

	const updateCell = (r: number, c: number, updater: (cell: Cell) => Cell) => {
		board = board.map((row, ri) =>
			row.map((cell, ci) => (ri === r && ci === c ? updater(cell) : cell))
		)
	}

	const handleDigitInput = (d: Digit) => {
		if (selectedRow === null || selectedCol === null) return
		const r = selectedRow
		const c = selectedCol
		const cell = board[r][c]
		if (cell.fixed) return

		if (noteMode) {
			unlockAchievement("sudoku-pencil-brain")
			const has = cell.notes.includes(d)
			const notes = has ? cell.notes.filter((n) => n !== d) : [...cell.notes, d].sort((a, b) => a - b)
			updateCell(r, c, (old) => ({ ...old, notes }))
		} else {
			const value = cell.value === d ? null : d
			const emptyBefore = board.flat().filter((item) => item.value === null).length
			if (value === null) clearedCell = true
			updateCell(r, c, (old) => ({ ...old, value, notes: [] }))
			if (value !== null) {
				unlockAchievement("sudoku-first-fill")
				if (emptyBefore === 1) unlockAchievement("sudoku-last-square")
			}
		}
	}

	const clearCell = () => {
		if (selectedRow === null || selectedCol === null) return
		const r = selectedRow
		const c = selectedCol
		const cell = board[r][c]
		if (cell.fixed) return
		if (cell.value !== null || cell.notes.length > 0) clearedCell = true
		updateCell(r, c, (old) => ({ ...old, value: null, notes: [] }))
	}

	const handleArrow = (key: string) => {
		if (selectedRow === null || selectedCol === null) {
			selectedRow = 0
			selectedCol = 0
			return
		}
		let r = selectedRow
		let c = selectedCol
		if (key === "ArrowUp") r = (r + SIZE - 1) % SIZE
		if (key === "ArrowDown") r = (r + 1) % SIZE
		if (key === "ArrowLeft") c = (c + SIZE - 1) % SIZE
		if (key === "ArrowRight") c = (c + 1) % SIZE
		selectedRow = r
		selectedCol = c
	}

	const handleKeydown = (e: KeyboardEvent) => {
		if (e.key === " ") {
			e.preventDefault()
			noteMode = !noteMode
			return
		}

		if (e.key === "Backspace" || e.key === "Delete") {
			e.preventDefault()
			clearCell()
			return
		}

		if (e.key.startsWith("Arrow")) {
			e.preventDefault()
			handleArrow(e.key)
			return
		}

		const num = parseInt(e.key, 10)
		if (isDigit(num)) {
			e.preventDefault()
			handleDigitInput(num)
		}
	}

	const handleNumberButtonClick = (d: number) => {
		if (isDigit(d)) handleDigitInput(d)
	}

	const isPeer = (r: number, c: number) =>
		selectedRow !== null &&
		selectedCol !== null &&
		(selectedRow === r ||
			selectedCol === c ||
			(Math.floor(selectedRow / 3) === Math.floor(r / 3) && Math.floor(selectedCol / 3) === Math.floor(c / 3)))

	const THREE = [0, 1, 2]
</script>

<svelte:window onkeydown={handleKeydown} />

{#if debug.on}
	<DebugPanel
		status={hasWon ? "won" : "playing"}
		rows={[
			["filled", `${filledCount} / ${SIZE * SIZE}`],
			["givens", board.flat().filter((cell) => cell.fixed).length],
			["conflicts", conflictSet.size],
			["solvable from here", debugSolve ? (debugSolve.fromHere ? "yes" : "no") : "?"],
			["off the solution", wrongCount],
			["selected", selectedRow === null || selectedCol === null ? "-" : `r${selectedRow + 1} c${selectedCol + 1}`]
		]}
		onReset={newGame}
	>
		<p class="pt-1 text-base text-faint">Small yellow digits are the solution; a red corner marks an entry off it.</p>
	</DebugPanel>
{/if}

<main class="min-h-screen px-5 pt-28 pb-16 md:pt-14">
	<header class="mx-auto mb-8 max-w-5xl text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Logic board</p>
		<h1 class="arc-title tone-violet mt-4 text-3xl sm:text-5xl">Sudoku</h1>
	</header>

	<div
		class="flex cursor-pointer flex-col items-center"
		role="button"
		tabindex="0"
		onclick={clearSelection}
		onkeydown={(e) => (e.key === "Escape" || e.key === "Enter") && clearSelection()}
	>
		<div class="arc-panel tone-violet relative p-2 sm:p-3">
			<div class="grid w-[min(86vw,33rem)] grid-cols-3 gap-[3px] bg-neon-violet p-[3px]">
				{#each THREE as br (br)}
					{#each THREE as bc (bc)}
						<div class="grid grid-cols-3 grid-rows-3 gap-px bg-line">
							{#each THREE as ir (ir)}
								{#each THREE as ic (ic)}
									{@const r = br * 3 + ir}
									{@const c = bc * 3 + ic}
									{@const cell = board[r][c]}
									{@const selected = selectedRow === r && selectedCol === c}
									{@const conflict = conflictSet.has(cellKey(r, c))}
									<button
										type="button"
										data-conflict={conflict || undefined}
										class={`cell relative grid aspect-square place-items-center leading-none outline-hidden transition-colors duration-75
											${conflict
												? "bg-neon-red/25 text-neon-red"
												: selected
													? "bg-neon-violet/35 text-phosphor"
													: isPeer(r, c)
														? "bg-panel-2"
														: "bg-ink"}
											${cell.fixed ? "font-pixel text-[0.8rem] text-phosphor sm:text-lg" : "text-3xl sm:text-4xl"}
											${!cell.fixed && !conflict && !selected ? "text-neon-cyan hover:bg-neon-violet/20 focus-visible:bg-neon-violet/20" : ""}`}
										onclick={(e) => {
											e.stopPropagation()
											selectCell(r, c)
										}}
										disabled={cell.fixed}
									>
										{#if selected}
											<span class="pointer-events-none absolute inset-0 border-2 border-neon-yellow" aria-hidden="true"></span>
										{/if}
										{#if debugSolve && !cell.fixed}
											{@const answer = debugSolve.grid[r][c]}
											{#if cell.value === null}
												<span class="font-pixel pointer-events-none absolute right-0.5 bottom-0.5 text-[0.45rem] text-neon-yellow/80" data-answer={answer}>{answer}</span>
											{:else if cell.value !== answer}
												<span class="pointer-events-none absolute top-0 right-0 size-0 border-t-8 border-l-8 border-t-neon-red border-l-transparent" data-wrong></span>
											{/if}
										{/if}
										{#if cell.value !== null}
											<span class="relative">{cell.value}</span>
										{:else if cell.notes.length > 0}
											<span class="absolute inset-0 grid grid-cols-3 grid-rows-3 p-0.5 text-[0.7rem] leading-none text-dim sm:text-base">
												{#each DIGITS as digit}
													<span class="grid place-items-center">{cell.notes.includes(digit) ? digit : ""}</span>
												{/each}
											</span>
										{/if}
									</button>
								{/each}
							{/each}
						</div>
					{/each}
				{/each}
			</div>

			{#if hasWon}
				<div class="absolute inset-0 z-20 grid place-items-center p-4">
					<div class="absolute inset-0 bg-ink/70"></div>
					<div class="arc-panel tone-lime animate-pop-in relative p-6 text-center">
						<h2 class="arc-title text-2xl text-(--tone) sm:text-3xl">Victory</h2>
						<p class="mt-2 text-2xl leading-none text-phosphor">Grid cleared. Big brain.</p>
						<button class="arc-btn tone-yellow mt-5" onclick={newGame}>Play Again</button>
					</div>
				</div>
			{/if}
		</div>
	</div>

	<Selector noteMode={noteMode} toggleNoteMode={() => noteMode = !noteMode} onNumberSelect={handleNumberButtonClick} />

	<p class="font-pixel-label mt-6 text-center text-[0.5rem] leading-loose text-faint">
		Arrows move · 1-9 fill · Space notes · Del erase
	</p>
</main>
