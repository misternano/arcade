<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, Globe, RotateCcw, Users } from "@lucide/svelte"
	import { SIZE, legalMoves, newCheckers, other, pieceCount, play, type Cell, type CheckersState, type Move, type Side, type Square } from "./lib/game"
	import { cpuMove, type CpuLevel } from "./lib/cpu"
	import { CHECKER_COLORS } from "./lib/scene3d"
	import type { PieceSpec, PiecesData } from "#lib/three/pieces.ts"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Board8, Token, CoinGate, DebugPanel, HowToPlay, RoomPanel } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"

	type Mode = "cpu" | "local" | "online"
	type Settings = { mode: Mode; level: CpuLevel }

	const SETTINGS_KEY = STORAGE_KEYS.games.checkers.settings
	const CPU_DELAY_MS = 600
	const SIDE_NAME = ["Red", "White"] as const

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy"
	})

	let settings = $state<Settings>({ mode: "cpu", level: "easy" })
	let game = $state.raw<CheckersState>(newCheckers())
	/** Against the CPU, the side you play this game; it swaps every game so you take turns going first. */
	let human = $state<Side>(0)
	let forfeited = $state<Side | null>(null)

	// ---------- online ----------

	type OnlineView = { you: Side; state: CheckersState; forfeit: Side | null }

	const asSide = (v: unknown): Side | null => (v === 0 || v === 1 ? v : null)
	const isSquare = (v: unknown): v is Square => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n))
	const isCell = (v: unknown): v is Cell =>
		v === null || (isRecord(v) && typeof v.id === "number" && asSide(v.side) !== null && typeof v.king === "boolean")
	const isBoard = (v: unknown): v is Cell[][] => Array.isArray(v) && v.length === SIZE && v.every((row) => Array.isArray(row) && row.length === SIZE && row.every(isCell))

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asSide(m.you)
		const turn = asSide(m.turn)
		if (you === null || turn === null || !isBoard(m.board) || typeof m.moves !== "number" || typeof m.quiet !== "number") return null
		const raw = isRecord(m.last) ? m.last : null
		const last =
			raw && asSide(raw.side) !== null && Array.isArray(raw.path) && raw.path.every(isSquare) && Array.isArray(raw.captures) && raw.captures.every(isSquare)
				? { side: raw.side as Side, path: raw.path as Square[], captures: raw.captures as Square[], crowned: raw.crowned === true }
				: null
		const winner = m.winner === "draw" ? "draw" : asSide(m.winner)
		return { you, forfeit: asSide(m.forfeit), state: { board: m.board, turn, last, winner, quiet: m.quiet, moves: m.moves } }
	}

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		game = next.state
		forfeited = next.forfeit
		picked = []
		if (!previous) return
		if (next.state.moves > previous.state.moves && next.state.last?.side === next.you) noteMove(next.state)
		if (next.forfeit !== null && previous.forfeit === null && next.forfeit !== next.you) recordResult(next.you)
		else if (next.state.winner !== null && previous.state.winner === null) recordResult(next.you)
	}

	const room = new GameRoom<OnlineView>("checkers", parseView, onView)
	const online = $derived(settings.mode === "online")
	const me = $derived<Side>(online ? (room.view?.you ?? 0) : settings.mode === "cpu" ? human : game.turn)

	onDestroy(() => room.leave())

	const over = $derived(game.winner !== null || forfeited !== null)
	const winner = $derived<Side | "draw" | null>(forfeited !== null ? other(forfeited) : game.winner)
	const cpuTurn = $derived(settings.mode === "cpu" && game.turn !== human && !over)
	const inMatch = $derived(online && room.full && !over && game.moves > 0)

	const nameOf = (s: Side) => {
		if (settings.mode === "cpu") return s === human ? "You" : "CPU"
		if (online) return s === me ? "You" : (room.opponent?.name ?? "Waiting…")
		return SIDE_NAME[s]
	}
	/** The name on a side's card: the player's own, once they have set one. */
	const cardName = (s: Side) => (settings.mode !== "local" && s === me && $playerName) || nameOf(s)
	const toneOf = (s: Side) => (s === 0 ? "tone-pink" : "tone-yellow")

	// ---------- tokens ----------

	const slot = coinSlot("Checkers")
	const stakes = $derived(ECONOMY.checkers[settings.level])
	let moved = false
	let onlineBonus = $state(0)

	const leaveCpuGame = (change?: Partial<Settings>) => {
		if (settings.mode !== "cpu") return
		const stakesChange = Boolean(change && ((change.mode && change.mode !== "cpu") || (change.level && change.level !== settings.level)))
		if (stakesChange) {
			if (slot.paid && !moved) slot.cancel()
			else {
				slot.settle(0)
				slot.reset()
			}
		} else if (over) slot.again(stakes.fee)
		else if (moved) {
			slot.settle(0)
			slot.reset()
		}
	}

	const newGame = (change?: Partial<Settings>, alternate = false) => {
		leaveCpuGame(change)
		moved = false
		onlineBonus = 0
		picked = []
		if (change) {
			if (change.mode && change.mode !== "online") room.leave()
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		if (online && room.code) {
			room.send({ type: "reset" })
			return
		}
		if (alternate && settings.mode === "cpu") human = other(human)
		else if (!alternate) human = 0
		forfeited = null
		game = newCheckers()
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	// ---------- playing ----------

	const noteMove = (s: CheckersState) => {
		const last = s.last
		if (!last) return
		if (last.crowned) unlockAchievement("checkers-crown")
		if (last.captures.length >= 2) unlockAchievement("checkers-double")
		if (last.captures.length >= 3) unlockAchievement("checkers-triple")
	}

	const recordResult = (as: Side) => {
		const w = forfeited !== null ? other(forfeited) : game.winner
		if (settings.mode === "cpu") slot.settle(w === as ? stakes.prize : w === "draw" ? stakes.draw : 0)
		if (online && w === as && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (settings.mode === "local") {
			unlockAchievement("checkers-hot-seat")
			return
		}
		if (w !== as) return
		unlockAchievement("win-checkers")
		if (forfeited !== null) return
		if (settings.mode === "cpu" && settings.level === "hard") unlockAchievement("checkers-hard")
		if (pieceCount(game.board, as) === 12) unlockAchievement("checkers-flawless")
	}

	const commit = (side: Side, path: readonly Square[]) => {
		const result = play(game, side, path)
		if (!result.ok) return
		game = result.state
		picked = []
		if (side === me || settings.mode === "local") noteMove(game)
		if (game.winner !== null) recordResult(settings.mode === "local" ? 0 : human)
	}

	const myTurn = $derived(!over && !cpuTurn && (online ? room.full && game.turn === me : !(settings.mode === "cpu" && slot.waiting)))
	const legal = $derived(myTurn ? legalMoves(game.board, game.turn) : [])
	const mustJump = $derived(legal.length > 0 && legal[0]!.captures.length > 0)

	/** The squares picked so far: the piece, then each landing of a jump still being chosen. */
	let picked = $state<Square[]>([])
	const keyOf = ([r, c]: Square) => `${r}:${c}`
	const startsWith = (m: Move, prefix: readonly Square[]) => prefix.every((sq, i) => m.path[i] && keyOf(m.path[i]!) === keyOf(sq))
	const candidates = $derived(picked.length ? legal.filter((m) => startsWith(m, picked)) : [])
	const movable = $derived(new Set(legal.map((m) => keyOf(m.path[0]!))))

	const targets = $derived(
		new Map(candidates.flatMap((m) => (m.path[picked.length] ? [[keyOf(m.path[picked.length]!), m.captures.length ? "take" : "move"] as const] : [])))
	)

	const onCell = (r: number, c: number) => {
		if (!myTurn) return
		const key = `${r}:${c}`
		// Mid-jump, only the next landing counts.
		if (picked.length > 1 && !targets.has(key)) return
		if (targets.has(key)) {
			const path = [...picked, [r, c] as Square]
			const left = legal.filter((m) => startsWith(m, path))
			const done = left.find((m) => m.path.length === path.length)
			if (done && left.length === 1) {
				if (online) {
					room.send({ type: "move", path: done.path })
					picked = path
				} else {
					if (settings.mode === "cpu") moved = true
					commit(game.turn, done.path)
				}
			} else picked = path
			return
		}
		// Pick a piece (or another one); clicking the picked piece again puts it down.
		picked = movable.has(key) && !(picked[0] && keyOf(picked[0]) === key) ? [[r, c]] : []
	}

	$effect(() => {
		if (!cpuTurn || slot.waiting) return
		const snapshot = game
		const level = settings.level
		const side = snapshot.turn
		const id = setTimeout(() => {
			if (game !== snapshot) return
			const m = cpuMove(snapshot.board, side, level)
			if (m) commit(side, m.path)
		}, CPU_DELAY_MS)
		return () => clearTimeout(id)
	})

	// ---------- the board ----------

	const loadScene = () => import("./lib/scene3d").then((m) => m.createCheckersScene)
	const flipped = $derived((online || settings.mode === "cpu") && me === 1)

	const scene = $derived.by<PiecesData>(() => {
		const pieces: PieceSpec[] = []
		const last = game.last
		const end = last ? keyOf(last.path.at(-1)!) : null
		game.board.forEach((row, r) =>
			row.forEach((p, c) => {
				if (!p) return
				const cell = `${r}:${c}`
				const via = cell === end && last!.path.length > 2 ? last!.path.slice(1, -1).map(keyOf) : undefined
				pieces.push({ id: String(p.id), kind: p.king ? "king" : "man", side: p.side, cell, via })
			})
		)
		const picker = picked[0] ? game.board[picked[0][0]]![picked[0][1]] : null
		const glow =
			over && winner !== "draw" && winner !== null
				? pieces.filter((p) => p.side === winner).map((p) => p.id)
				: !picked.length && myTurn
					? [...movable].map((k) => {
							const [r, c] = k.split(":").map(Number)
							return String(game.board[r!]![c!]!.id)
						})
					: []
		return { pieces, over, glow, selected: picker ? String(picker.id) : null }
	})

	const trail = $derived(new Set(game.last ? game.last.path.map(keyOf) : []))
	const peer = $derived(
		online && room.peerCursor && !over ? { x: room.peerCursor.x, y: room.peerCursor.y, name: room.peerCursor.name, tag: SIDE_NAME[other(me)], tone: toneOf(other(me)) } : null
	)

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You forfeited" : `${nameOf(forfeited)} forfeited`
		if (winner === "draw") return "Forty moves each with nothing taken — a draw"
		if (winner !== null) return settings.mode === "local" ? `${SIDE_NAME[winner]} wins!` : winner === me ? "No moves left for them — you win!" : `${nameOf(winner)} wins`
		if (cpuTurn) return "CPU is thinking…"
		const who = settings.mode === "local" ? `${SIDE_NAME[game.turn]} to move` : game.turn === me ? "Your move" : `${nameOf(game.turn)}'s move`
		if (!myTurn) return who
		if (picked.length > 1) return "Keep jumping!"
		return mustJump ? `${who} — you must jump` : who
	})

	const result = $derived.by(() => {
		if (winner === "draw") return { title: "Draw", tone: "tone-cyan", line: "Nobody could break through." }
		if (winner === null) return null
		const won = settings.mode === "local" || winner === me
		const title = settings.mode === "local" ? `${SIDE_NAME[winner]} wins` : won ? "You win" : `${nameOf(winner)} wins`
		const line =
			forfeited !== null ? (forfeited === me ? "You forfeited." : `${nameOf(forfeited)} forfeited.`) : won ? "Board cleared. King me!" : "Out of moves. Try again?"
		return { title, tone: toneOf(winner), line }
	})

	const debug = debugFlag("checkers")
	/** Thins the board to a few pieces each, kings included, to try the endgame. */
	const debugEndgame = () => {
		if (online) return
		const board: Cell[][] = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null))
		board[5]![2] = { id: 100, side: 0, king: false }
		board[2]![1] = { id: 101, side: 0, king: true }
		board[4]![3] = { id: 102, side: 1, king: false }
		board[2]![3] = { id: 103, side: 1, king: false }
		board[0]![5] = { id: 104, side: 1, king: true }
		game = { ...game, board, turn: human, winner: null, last: null }
	}
</script>

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `turn: ${SIDE_NAME[game.turn]}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["pieces", `${pieceCount(game.board, 0)}–${pieceCount(game.board, 1)}`],
			["quiet", game.quiet],
			["you play", SIDE_NAME[me]],
			["room", online ? room.code || "-" : "-"]
		]}
		onReset={() => newGame()}
	>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugEndgame}>Endgame</button>
	</DebugPanel>
{/if}

<main class="@container min-h-screen overflow-x-clip px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-6 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Jump & crown"}</p>
		<h1 class="arc-title tone-pink mt-4 text-3xl sm:text-5xl">Checkers</h1>
	</header>

	{#snippet playerCard(s: Side)}
		{@const active = !over && game.turn === s && !(online && !room.full)}
		{@const left = pieceCount(game.board, s)}
		<div class={`arc-panel flex items-center gap-3 p-2.5 transition-opacity @versus:w-44 @versus:flex-col @versus:p-4 @versus:text-center ${toneOf(s)} ${over && winner !== s && winner !== "draw" ? "opacity-50" : ""}`} data-player={s}>
			<span class="block size-8 shrink-0 rounded-full border-2 border-black shadow-[inset_0_-3px_0_rgb(0_0_0/0.3)] @versus:size-11" style={`background:#${CHECKER_COLORS[s].toString(16).padStart(6, "0")};`} aria-hidden="true"></span>
			<div class="min-w-0 flex-1 @versus:w-full">
				<span class="font-pixel-label block text-[0.5rem] text-(--tone)">{SIDE_NAME[s]}</span>
				<span class="block truncate text-xl leading-tight text-phosphor">{cardName(s)}</span>
			</div>
			<span class="font-pixel text-xl text-phosphor tabular-nums @versus:text-3xl" data-count={left} title="Pieces left">{left}</span>
			<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"} @max-versus:hidden`} aria-hidden={!active}>▶ Turn</span>
		</div>
	{/snippet}

	<p class="mx-auto mb-4 grid h-[2lh] max-w-xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
		<span class="line-clamp-2">&gt; {status}</span>
	</p>

	<div class="mx-auto grid max-w-[34rem] items-center gap-3 @versus:max-w-5xl @versus:grid-cols-[1fr_auto_1fr] @versus:gap-6">
		<div class="@versus:order-1 @versus:justify-self-end">{@render playerCard(settings.mode === "local" ? 1 : other(me))}</div>
		<div class="justify-self-center @versus:order-2">
			<Board8
				theme="checkers"
				{flipped}
				clickable={(r, c) => myTurn && (movable.has(`${r}:${c}`) || targets.has(`${r}:${c}`))}
				{onCell}
				{targets}
				{trail}
				selected={picked.length ? keyOf(picked.at(-1)!) : null}
				load={loadScene}
				{scene}
				{peer}
				onAim={(x, y) => online && !over && room.aim(x, y)}
				onUnaim={() => room.unaim()}
			>
				{#snippet piece(key)}
					{@const [r, c] = key.split(":").map(Number)}
					{@const p = game.board[r!]![c!]}
					{#if p}
						<span
							class="grid size-[78%] place-items-center rounded-full border-2 border-black text-ink shadow-[0_3px_0_#000]"
							style={`background:#${CHECKER_COLORS[p.side].toString(16).padStart(6, "0")};`}
							data-piece={p.side}>{p.king ? "♛" : ""}</span
						>
					{/if}
				{/snippet}

				{#if settings.mode === "cpu"}
					<CoinGate {slot} fee={stakes.fee} prize={`Win ${stakes.prize} · a draw pays ${stakes.draw}`} tone="tone-pink" />
				{/if}
				{#if result}
					<div class="result absolute inset-0 z-30 grid place-items-center p-4">
						<div class="absolute inset-0 bg-ink/55"></div>
						<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${result.tone}`}>
							<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">{result.title}</h2>
							<p class="mt-3 text-2xl leading-tight text-dim">{result.line}</p>
							{#if (settings.mode === "cpu" && slot.paid) || onlineBonus}
								{@const got = settings.mode === "cpu" ? (slot.won ?? 0) : onlineBonus}
								<p class={`mt-3 flex items-center justify-center gap-1.5 text-xl leading-none ${got ? "text-neon-lime" : "text-neon-red"}`}>
									<Token size={14} class="fill-current" /> {got ? `+${got} tokens` : `−${stakes.fee} tokens`}
								</p>
							{/if}
							<button type="button" class="arc-btn tone-yellow mt-5" onclick={() => newGame(undefined, true)}>
								Play Again{settings.mode === "cpu" && slot.paid ? ` · ${stakes.fee}` : ""}
							</button>
						</div>
					</div>
				{/if}
			</Board8>
		</div>
		<div class="@versus:order-3 @versus:justify-self-start">{@render playerCard(settings.mode === "local" ? 0 : me)}</div>
	</div>

	<section class="arc-panel tone-pink mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online match is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
					{#each [["cpu", "vs CPU", Cpu], ["local", "2 Players", Users], ["online", "Online", Globe]] as const as [mode, label, Icon] (mode)}
						<button
							type="button"
							class={`arc-btn ${settings.mode === mode ? "tone-pink" : "arc-btn-ghost tone-pink"}`}
							aria-pressed={settings.mode === mode}
							onclick={() => settings.mode !== mode && newGame({ mode })}
						>
							<Icon size={14} strokeWidth={2.5} />
							{label}
						</button>
					{/each}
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
				<button type="button" class="arc-btn tone-cyan" onclick={() => newGame()} disabled={online && !room.code}>
					<RotateCcw size={14} strokeWidth={2.5} /> New game
				</button>
			</div>
		</fieldset>
		{#if online}
			<RoomPanel {room} {inMatch} onCreated={() => room.send({ type: "reset" })} />
		{/if}
		<HowToPlay>
			<p>Move diagonally forward; jump to take. If you can take, you must — and keep jumping while you can. Reach the far row to be crowned: kings move both ways. Run out of moves and you lose.</p>
		</HowToPlay>
	</section>
</main>

<style>
	.result {
		animation: resultIn 0s linear 900ms both;
	}

	@keyframes resultIn {
		from {
			visibility: hidden;
		}
		to {
			visibility: visible;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.result {
			animation: none;
		}
	}
</style>
