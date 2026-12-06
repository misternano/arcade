<script lang="ts">
	import { onMount } from "svelte"
	import { Cpu, RotateCcw, Users } from "@lucide/svelte"
	import {
		BOARD_SIZES,
		cpuMove,
		drawLine,
		isOver,
		lineKey,
		lineOwner,
		newBoard,
		scores,
		type Board,
		type BoardSize,
		type CpuLevel,
		type Line,
		type Player
	} from "./lib/game"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"

	type Mode = "cpu" | "local"
	type Settings = { mode: Mode; level: CpuLevel; size: BoardSize }

	const SETTINGS_KEY = STORAGE_KEYS.games.dotsboxes.settings
	const DEFAULTS: Settings = { mode: "cpu", level: "easy", size: 4 }
	const CPU: Player = 1
	const CPU_DELAY_MS = 420

	const other = (p: Player): Player => (p === 0 ? 1 : 0)

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" ? "local" : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy",
		size: BOARD_SIZES.find((s) => s === raw?.size) ?? DEFAULTS.size
	})

	let settings = $state<Settings>({ ...DEFAULTS })
	let board = $state.raw<Board>(newBoard(DEFAULTS.size))
	let turn = $state<Player>(0)
	let starter: Player = 0
	let lastKey = $state<string | null>(null)
	let lastClosed = $state(0)
	/** Boxes closed by the player whose turn it is, across their consecutive moves. */
	let turnBoxes = 0

	const over = $derived(isOver(board))
	const score = $derived(scores(board))
	const cpuTurn = $derived(settings.mode === "cpu" && turn === CPU && !over)
	const isHuman = (p: Player) => settings.mode === "local" || p !== CPU

	const nameOf = (p: Player) => (settings.mode === "cpu" ? (p === 0 ? "You" : "CPU") : `Player ${p + 1}`)
	const tagOf = (p: Player) => (settings.mode === "cpu" ? (p === 0 ? "1P" : "CPU") : p === 0 ? "1P" : "2P")
	const toneOf = (p: Player | null) => (p === 0 ? "tone-pink" : p === 1 ? "tone-cyan" : "")

	const newGame = (change?: Partial<Settings>, alternate = false) => {
		if (change) {
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		starter = alternate ? other(starter) : 0
		board = newBoard(settings.size)
		turn = starter
		lastKey = null
		lastClosed = 0
		turnBoxes = 0
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	const recordResult = (final: Board) => {
		const [mine, theirs] = scores(final)
		if (mine === theirs) unlockAchievement("dotsboxes-even-split")
		if (settings.mode === "local") {
			unlockAchievement("dotsboxes-hot-seat")
			return
		}
		if (mine <= theirs) return
		unlockAchievement("win-dotsboxes")
		if (settings.level !== "hard") return
		if (mine - theirs >= 5) unlockAchievement("dotsboxes-landslide")
		if (final.size === 5) unlockAchievement("dotsboxes-big-board")
	}

	const commit = (line: Line, player: Player) => {
		const { board: next, completed } = drawLine(board, line, player)
		board = next
		lastKey = lineKey(line)
		lastClosed = completed.length

		if (completed.length) {
			// Closing a box earns another move.
			turnBoxes += completed.length
			if (isHuman(player)) {
				if (completed.length === 2) unlockAchievement("dotsboxes-double")
				if (turnBoxes >= 4) unlockAchievement("dotsboxes-chain")
			}
		} else {
			turnBoxes = 0
			turn = other(player)
		}

		if (isOver(next)) recordResult(next)
	}

	const onLine = (line: Line) => {
		if (over || cpuTurn || lineOwner(board, line) !== null) return
		commit(line, turn)
	}

	// The CPU plays one line per tick; each move changes `board`, which schedules its next one if it scored.
	$effect(() => {
		if (!cpuTurn) return
		const snapshot = board
		const level = settings.level
		const id = setTimeout(() => {
			if (board !== snapshot) return
			const line = cpuMove(snapshot, CPU, level)
			if (line) commit(line, CPU)
		}, CPU_DELAY_MS)
		return () => clearTimeout(id)
	})

	const status = $derived.by(() => {
		if (over) return "Game over"
		if (cpuTurn) return "CPU is thinking…"
		const who = settings.mode === "cpu" ? "Your" : `${nameOf(turn)}'s`
		return lastClosed ? `Box! ${who} move again` : `${who} move`
	})

	const result = $derived.by(() => {
		const [a, b] = score
		if (a === b) return { title: "Tie game", tone: "tone-violet", line: "Dead even. Run it back?" }
		const winner: Player = a > b ? 0 : 1
		const title = settings.mode === "cpu" ? (winner === 0 ? "You win" : "CPU wins") : `${nameOf(winner)} wins`
		const line = settings.mode === "cpu" && winner === CPU ? "Boxed out. Try again?" : "Every box counts."
		return { title, tone: toneOf(winner), line }
	})

	// Board geometry: dots sit on even rows/cols of a (2n + 1)² grid, lines and boxes on the rest.
	const span = $derived(Array.from({ length: board.size * 2 + 1 }, (_, i) => i))
	const track = $derived(`repeat(${board.size}, var(--dot) var(--cell)) var(--dot)`)
</script>

<main class="min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Lines &amp; chains</p>
		<h1 class="arc-title tone-red mt-4 text-2xl min-[400px]:text-3xl sm:text-5xl">Dots &amp; Boxes</h1>
	</header>

	{#snippet playerCard(p: Player)}
		{@const active = !over && turn === p}
		<div class={`arc-panel flex flex-col items-center gap-1 p-3 text-center transition-opacity lg:w-44 lg:p-4 ${active || over ? toneOf(p) : ""} ${over && score[p] < score[other(p)] ? "opacity-50" : ""}`}>
			<span class={`font-pixel-label text-[0.55rem] ${p === 0 ? "text-neon-pink" : "text-neon-cyan"}`}>{tagOf(p)}</span>
			<span class={`arc-glow font-pixel text-3xl tabular-nums lg:text-5xl ${p === 0 ? "text-neon-pink" : "text-neon-cyan"}`}>{score[p]}</span>
			<span class="w-full truncate text-xl leading-tight text-phosphor">{nameOf(p)}</span>
			<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"}`} aria-hidden={!active}>▶ Turn</span>
		</div>
	{/snippet}

	<div class="mx-auto grid max-w-5xl grid-cols-2 items-center gap-4 lg:grid-cols-[1fr_auto_1fr] lg:gap-8">
		<div class="lg:justify-self-end">{@render playerCard(0)}</div>

		<div class="col-span-2 row-start-2 flex flex-col items-center gap-3 lg:col-span-1 lg:col-start-2 lg:row-start-1">
			<p class="min-h-7 text-2xl leading-none text-phosphor" aria-live="polite">&gt; {status}</p>

			<div class="arc-panel tone-red relative p-3 sm:p-5">
				<div
					class="grid [--dot:10px] sm:[--dot:12px]"
					style={`--cell:min(4.75rem, calc((min(86vw, 34rem) - ${board.size + 1} * var(--dot)) / ${board.size})); grid-template-columns:${track}; grid-template-rows:${track};`}
				>
					{#each span as gr (gr)}
						{#each span as gc (gc)}
							{#if gr % 2 === 0 && gc % 2 === 0}
								<span class="z-20 bg-phosphor shadow-[0_0_6px_rgb(238_234_255/0.6)]" aria-hidden="true"></span>
							{:else if gr % 2 === 1 && gc % 2 === 1}
								{@const owner = board.boxes[(gr - 1) / 2][(gc - 1) / 2]}
								<span class={`grid place-items-center ${owner === null ? "" : `animate-pop-in bg-(--tone)/20 ${toneOf(owner)}`}`}>
									{#if owner !== null}
										<span class="arc-glow font-pixel text-[0.5rem] text-(--tone) sm:text-[0.625rem]">{tagOf(owner)}</span>
									{/if}
								</span>
							{:else}
								{@const line: Line = gr % 2 === 0
									? { kind: "h", r: gr / 2, c: (gc - 1) / 2 }
									: { kind: "v", r: (gr - 1) / 2, c: gc / 2 }}
								{@const owner = lineOwner(board, line)}
								{@const locked = owner !== null || over || cpuTurn}
								<button
									type="button"
									data-line={lineKey(line)}
									class={`group relative z-10 grid place-items-center ${line.kind === "h" ? "-my-2.5" : "-mx-2.5"}
										${owner === null ? toneOf(turn) : toneOf(owner)} ${locked ? "cursor-default" : ""}`}
									onclick={() => onLine(line)}
									disabled={locked}
									aria-label={`${line.kind === "h" ? "Horizontal" : "Vertical"} line, row ${line.r + 1}, column ${line.c + 1}${owner === null ? "" : `, drawn by ${nameOf(owner)}`}`}
								>
									<span
										class={`pointer-events-none block ${line.kind === "h" ? "h-(--dot) w-full" : "h-full w-(--dot)"}
											${owner !== null
												? `bg-(--tone) shadow-[0_0_8px_var(--tone)] ${lastKey === lineKey(line) ? "animate-flicker brightness-125" : ""}`
												: locked
													? "bg-line/25"
													: "bg-line/25 group-hover:bg-(--tone)/60 group-focus-visible:bg-(--tone)/60"}`}
									></span>
								</button>
							{/if}
						{/each}
					{/each}
				</div>

				{#if over}
					<div class="absolute inset-0 z-30 grid place-items-center p-4">
						<div class="absolute inset-0 bg-ink/70"></div>
						<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${result.tone}`}>
							<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">{result.title}</h2>
							<p class="font-pixel mt-3 text-sm text-phosphor tabular-nums">
								<span class="text-neon-pink">{score[0]}</span> – <span class="text-neon-cyan">{score[1]}</span>
							</p>
							<p class="mt-2 text-2xl leading-none text-dim">{result.line}</p>
							<button type="button" class="arc-btn tone-yellow mt-5" onclick={() => newGame(undefined, true)}>Play Again</button>
						</div>
					</div>
				{/if}
			</div>
		</div>

		<div class="lg:justify-self-start">{@render playerCard(1)}</div>
	</div>

	<section class="arc-panel tone-red mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<div class="flex flex-wrap items-center justify-center gap-3">
			<div class="flex gap-2" role="group" aria-label="Opponent">
				<button
					type="button"
					class={`arc-btn ${settings.mode === "cpu" ? "tone-red" : "arc-btn-ghost tone-red"}`}
					aria-pressed={settings.mode === "cpu"}
					onclick={() => settings.mode !== "cpu" && newGame({ mode: "cpu" })}
				>
					<Cpu size={14} strokeWidth={2.5} /> vs CPU
				</button>
				<button
					type="button"
					class={`arc-btn ${settings.mode === "local" ? "tone-red" : "arc-btn-ghost tone-red"}`}
					aria-pressed={settings.mode === "local"}
					onclick={() => settings.mode !== "local" && newGame({ mode: "local" })}
				>
					<Users size={14} strokeWidth={2.5} /> 2 Players
				</button>
			</div>

			{#if settings.mode === "cpu"}
				<div class="flex gap-2" role="group" aria-label="CPU level">
					{#each ["easy", "hard"] as const as level (level)}
						<button
							type="button"
							class={`arc-btn px-3 ${settings.level === level ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
							aria-pressed={settings.level === level}
							onclick={() => settings.level !== level && newGame({ level })}
						>
							{level}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<div class="flex flex-wrap items-center justify-center gap-3">
			<div class="flex gap-2" role="group" aria-label="Board size">
				{#each BOARD_SIZES as size (size)}
					<button
						type="button"
						class={`arc-btn px-3 ${settings.size === size ? "tone-cyan" : "arc-btn-ghost tone-cyan"}`}
						aria-pressed={settings.size === size}
						onclick={() => settings.size !== size && newGame({ size })}
					>
						{size}×{size}
					</button>
				{/each}
			</div>
			<button type="button" class="arc-btn tone-yellow" onclick={() => newGame()}>
				<RotateCcw size={14} strokeWidth={2.5} /> New game
			</button>
		</div>
	</section>

	<p class="font-pixel-label mx-auto mt-6 max-w-xl text-center text-[0.5rem] leading-loose text-faint">
		Take turns drawing lines · close a box to claim it and move again · most boxes wins
	</p>
</main>
