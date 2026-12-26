<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, Globe, RotateCcw, Users } from "@lucide/svelte"
	import { SIZE, legalMoves, newReversi, other, play, type Cell, type ReversiState, type Side, type Square } from "./lib/game"
	import { cpuMove, type CpuLevel } from "./lib/cpu"
	import { DISC_COLORS } from "./lib/scene3d"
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

	const SETTINGS_KEY = STORAGE_KEYS.games.reversi.settings
	const CPU_DELAY_MS = 650
	const SIDE_NAME = ["Dark", "Light"] as const

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy"
	})

	let settings = $state<Settings>({ mode: "cpu", level: "easy" })
	let game = $state.raw<ReversiState>(newReversi())
	/** Against the CPU, the side you play this game; it swaps every game so you take turns going first. */
	let human = $state<Side>(0)
	/** Online, who gave the game up. */
	let forfeited = $state<Side | null>(null)

	// ---------- online ----------

	type OnlineView = { you: Side; state: ReversiState; forfeit: Side | null }

	const asSide = (v: unknown): Side | null => (v === 0 || v === 1 ? v : null)
	const isSquare = (v: unknown): v is Square => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n))
	const isBoard = (v: unknown): v is Cell[][] =>
		Array.isArray(v) && v.length === SIZE && v.every((row) => Array.isArray(row) && row.length === SIZE && row.every((x) => x === null || x === 0 || x === 1))

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asSide(m.you)
		const turn = asSide(m.turn)
		if (you === null || turn === null || !isBoard(m.board) || typeof m.moves !== "number") return null
		const raw = isRecord(m.last) ? m.last : null
		const last =
			raw && asSide(raw.side) !== null && (raw.at === null || isSquare(raw.at)) && Array.isArray(raw.flipped) && raw.flipped.every(isSquare)
				? { side: raw.side as Side, at: raw.at as Square | null, flipped: raw.flipped as Square[] }
				: null
		const counts: [number, number] = [0, 0]
		for (const row of m.board) for (const x of row) if (x !== null) counts[x]++
		const winner = m.winner === "draw" ? "draw" : asSide(m.winner)
		return { you, forfeit: asSide(m.forfeit), state: { board: m.board, turn, last, counts, winner, moves: m.moves } }
	}

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		game = next.state
		forfeited = next.forfeit
		if (!previous) return
		if (next.forfeit !== null && previous.forfeit === null && next.forfeit !== next.you) recordResult(next.you)
		else if (next.state.winner !== null && previous.state.winner === null) recordResult(next.you)
		else if (next.state.last?.side === next.you && next.state.moves > previous.state.moves) noteMove(next.state)
	}

	const room = new GameRoom<OnlineView>("reversi", parseView, onView)
	const online = $derived(settings.mode === "online")
	/** The side this screen plays: the room's online, your side against the CPU, and whoever's turn it is on one screen. */
	const me = $derived<Side>(online ? (room.view?.you ?? 0) : settings.mode === "cpu" ? human : game.turn)

	onDestroy(() => room.leave())

	const over = $derived(game.winner !== null || forfeited !== null)
	const winner = $derived<Side | "draw" | null>(forfeited !== null ? other(forfeited) : game.winner)
	const cpuTurn = $derived(settings.mode === "cpu" && game.turn !== human && !over)
	/** An online game both players are in and someone has moved in: its options stay shut until it ends. */
	const inMatch = $derived(online && room.full && !over && game.moves > 0)

	const nameOf = (s: Side) => {
		if (settings.mode === "cpu") return s === human ? "You" : "CPU"
		if (online) return s === me ? "You" : (room.opponent?.name ?? "Waiting…")
		return SIDE_NAME[s]
	}
	/** The name on a side's card: the player's own, once they have set one. */
	const cardName = (s: Side) => (settings.mode !== "local" && s === me && $playerName) || nameOf(s)
	const toneOf = (s: Side) => (s === 0 ? "tone-violet" : "tone-yellow")

	// ---------- tokens ----------

	// Against the CPU: an entry fee by level, a prize for winning (part back for a draw). Two players on one
	// screen play free; beating someone online pays a flat bonus.
	const slot = coinSlot("Reversi")
	const stakes = $derived(ECONOMY.reversi[settings.level])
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
		if (change) {
			if (change.mode && change.mode !== "online") room.leave()
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		// Online, the room deals new games (swapping who goes first) and both players see them.
		if (online && room.code) {
			room.send({ type: "reset" })
			return
		}
		if (alternate && settings.mode === "cpu") human = other(human)
		else if (!alternate) human = 0
		forfeited = null
		game = newReversi()
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	// ---------- playing ----------

	/** Trophies for a move by this screen's player. */
	const noteMove = (s: ReversiState) => {
		if ((s.last?.flipped.length ?? 0) >= 8) unlockAchievement("reversi-avalanche")
	}

	/** Scores a finished game for `as`, this screen's side. */
	const recordResult = (as: Side) => {
		const w = forfeited !== null ? other(forfeited) : game.winner
		if (settings.mode === "cpu") slot.settle(w === as ? stakes.prize : w === "draw" ? stakes.draw : 0)
		if (online && w === as && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (settings.mode === "local") {
			unlockAchievement("reversi-hot-seat")
			return
		}
		if (w !== as) return
		unlockAchievement("win-reversi")
		if (forfeited !== null) return
		if (settings.mode === "cpu" && settings.level === "hard") unlockAchievement("reversi-hard")
		if (!game.counts[other(as)]) unlockAchievement("reversi-wipeout")
		const corners = [game.board[0]![0], game.board[0]![SIZE - 1], game.board[SIZE - 1]![0], game.board[SIZE - 1]![SIZE - 1]]
		if (corners.every((x) => x === as)) unlockAchievement("reversi-corners")
	}

	const commit = (side: Side, r: number, c: number) => {
		const result = play(game, side, r, c)
		if (!result.ok) return
		game = result.state
		if (side === me || settings.mode === "local") noteMove(game)
		if (game.winner !== null) recordResult(settings.mode === "local" ? 0 : human)
	}

	const myTurn = $derived(
		!over && !cpuTurn && (online ? room.full && game.turn === me : !(settings.mode === "cpu" && slot.waiting))
	)
	const options = $derived(myTurn ? legalMoves(game.board, game.turn) : [])
	const optionKeys = $derived(new Set(options.map(([r, c]) => `${r}:${c}`)))

	const onCell = (r: number, c: number) => {
		if (!myTurn || !optionKeys.has(`${r}:${c}`)) return
		if (online) {
			room.send({ type: "move", r, c })
			return
		}
		if (settings.mode === "cpu") moved = true
		commit(game.turn, r, c)
	}

	$effect(() => {
		if (!cpuTurn || slot.waiting) return
		const snapshot = game
		const level = settings.level
		const side = snapshot.turn
		const id = setTimeout(() => {
			if (game !== snapshot) return
			const m = cpuMove(snapshot.board, side, level)
			if (m) commit(side, m[0], m[1])
		}, CPU_DELAY_MS)
		return () => clearTimeout(id)
	})

	// ---------- the board ----------

	const loadScene = () => import("./lib/scene3d").then((m) => m.createReversiScene)

	/** The flips ripple out from the new disc, the nearest first. */
	const scene = $derived.by<PiecesData>(() => {
		const at = game.last?.at
		const delays = new Map(
			at ? game.last!.flipped.map(([r, c]) => [`${r}:${c}`, 0.12 + Math.max(Math.abs(r - at[0]), Math.abs(c - at[1])) * 0.08] as const) : []
		)
		const pieces: PieceSpec[] = []
		game.board.forEach((row, r) =>
			row.forEach((x, c) => {
				if (x !== null) pieces.push({ id: `${r}:${c}`, kind: "disc", side: x, cell: `${r}:${c}`, delay: delays.get(`${r}:${c}`) })
			})
		)
		const glow = over && winner !== "draw" && winner !== null ? pieces.filter((p) => p.side === winner).map((p) => p.id) : []
		return { pieces, over, glow }
	})

	const targets = $derived(new Map(options.map(([r, c]) => [`${r}:${c}`, "move" as const])))
	const trail = $derived(new Set(game.last?.at ? [`${game.last.at[0]}:${game.last.at[1]}`] : []))
	const peer = $derived(
		online && room.peerCursor && !over ? { x: room.peerCursor.x, y: room.peerCursor.y, name: room.peerCursor.name, tag: SIDE_NAME[other(me)], tone: toneOf(other(me)) } : null
	)

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You forfeited" : `${nameOf(forfeited)} forfeited`
		if (winner === "draw") return `${game.counts[0]}–${game.counts[1]} — a draw`
		if (winner !== null) return settings.mode === "local" ? `${SIDE_NAME[winner]} wins ${game.counts[winner]}–${game.counts[other(winner)]}` : winner === me ? `You win ${game.counts[me]}–${game.counts[other(me)]}!` : `${nameOf(winner)} wins`
		const passed = game.last && game.last.side === game.turn && game.moves > 0 ? `${nameOf(other(game.turn))} ${settings.mode === "cpu" && other(game.turn) === human ? "have" : "has"} no move · ` : ""
		if (cpuTurn) return `${passed}CPU is thinking…`
		if (settings.mode === "local") return `${passed}${SIDE_NAME[game.turn]} to play`
		return game.turn === me ? `${passed}Your move` : `${passed}${nameOf(game.turn)}'s move`
	})

	const result = $derived.by(() => {
		if (winner === "draw") return { title: "Draw", tone: "tone-cyan", line: "Even board. Again?" }
		if (winner === null) return null
		const won = settings.mode === "local" || winner === me
		const title = settings.mode === "local" ? `${SIDE_NAME[winner]} wins` : won ? "You win" : `${nameOf(winner)} wins`
		const line =
			forfeited !== null
				? forfeited === me
					? "You forfeited."
					: `${nameOf(forfeited)} forfeited.`
				: `${game.counts[winner]} discs to ${game.counts[other(winner)]}.`
		return { title, tone: toneOf(winner), line }
	})

	const debug = debugFlag("reversi")
	/** Fills the board up to the last few squares, for testing the end. */
	const debugNearEnd = () => {
		if (online) return
		let s = game
		for (let i = 0; i < 60 && s.winner === null; i++) {
			const m = cpuMove(s.board, s.turn, "easy")
			if (!m) break
			const r = play(s, s.turn, m[0], m[1])
			if (!r.ok || r.state.winner !== null || legalMoves(r.state.board, r.state.turn).length + r.state.counts[0] + r.state.counts[1] > 62) break
			s = r.state
		}
		game = s
	}
</script>

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `turn: ${SIDE_NAME[game.turn]}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["discs", `${game.counts[0]}–${game.counts[1]}`],
			["you play", SIDE_NAME[me]],
			["room", online ? room.code || "-" : "-"]
		]}
		onReset={() => newGame()}
	>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugNearEnd}>Skip to the end</button>
	</DebugPanel>
{/if}

<main class="@container min-h-screen overflow-x-clip px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-6 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Trap & flip"}</p>
		<h1 class="arc-title tone-lime mt-4 text-3xl sm:text-5xl">Reversi</h1>
	</header>

	{#snippet playerCard(s: Side)}
		{@const active = !over && game.turn === s && !(online && !room.full)}
		<div class={`arc-panel flex items-center gap-3 p-2.5 transition-opacity @versus:w-44 @versus:flex-col @versus:p-4 @versus:text-center ${toneOf(s)} ${over && winner !== s && winner !== "draw" ? "opacity-50" : ""}`} data-player={s}>
			<span class="block size-8 shrink-0 rounded-full border-2 border-black @versus:size-11" style={`background:#${DISC_COLORS[s].toString(16).padStart(6, "0")};`} aria-hidden="true"></span>
			<div class="min-w-0 flex-1 @versus:w-full">
				<span class="font-pixel-label block text-[0.5rem] text-(--tone)">{SIDE_NAME[s]}</span>
				<span class="block truncate text-xl leading-tight text-phosphor">{cardName(s)}</span>
			</div>
			<span class="font-pixel text-xl text-phosphor tabular-nums @versus:text-3xl" data-count={game.counts[s]}>{game.counts[s]}</span>
			<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"} @max-versus:hidden`} aria-hidden={!active}>▶ Turn</span>
		</div>
	{/snippet}

	<p class="mx-auto mb-4 grid h-[2lh] max-w-xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
		<span class="line-clamp-2">&gt; {status}</span>
	</p>

	<div class="mx-auto grid max-w-[34rem] items-center gap-3 @versus:max-w-5xl @versus:grid-cols-[1fr_auto_1fr] @versus:gap-6">
		<div class="@versus:order-1 @versus:justify-self-end">{@render playerCard(settings.mode === "local" ? 0 : other(me))}</div>
		<div class="justify-self-center @versus:order-2">
			<Board8
				theme="felt"
				clickable={(r, c) => optionKeys.has(`${r}:${c}`)}
				{onCell}
				{targets}
				{trail}
				load={loadScene}
				{scene}
				{peer}
				onAim={(x, y) => online && !over && room.aim(x, y)}
				onUnaim={() => room.unaim()}
			>
				{#snippet piece(key)}
					{@const [r, c] = key.split(":").map(Number)}
					{@const x = game.board[r!]![c!]}
					{#if x !== null && x !== undefined}
						<span class="block size-[78%] rounded-full border-2 border-black shadow-[0_2px_0_#000]" style={`background:#${DISC_COLORS[x].toString(16).padStart(6, "0")};`} data-disc={x}></span>
					{/if}
				{/snippet}

				{#if settings.mode === "cpu"}
					<CoinGate {slot} fee={stakes.fee} prize={`Win ${stakes.prize} · a draw pays ${stakes.draw}`} tone="tone-lime" />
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
		<div class="@versus:order-3 @versus:justify-self-start">{@render playerCard(settings.mode === "local" ? 1 : me)}</div>
	</div>

	<section class="arc-panel tone-lime mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online match is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
					{#each [["cpu", "vs CPU", Cpu], ["local", "2 Players", Users], ["online", "Online", Globe]] as const as [mode, label, Icon] (mode)}
						<button
							type="button"
							class={`arc-btn ${settings.mode === mode ? "tone-lime" : "arc-btn-ghost tone-lime"}`}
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
			<p>Place a disc to trap a line of theirs between two of yours — every trapped disc flips. No move? You pass. Most discs at the end wins.</p>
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
