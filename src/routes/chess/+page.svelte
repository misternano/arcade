<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, Globe, RotateCcw, Users } from "@lucide/svelte"
	import {
		SIZE,
		kingSquare,
		legalMoves,
		newChess,
		other,
		play,
		type Cell,
		type ChessState,
		type End,
		type Kind,
		type Move,
		type Promotion,
		type Side,
		type Square
	} from "./lib/game"
	import type { CpuLevel } from "./lib/cpu"
	import { CHESS_COLORS } from "./lib/scene3d"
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

	const SETTINGS_KEY = STORAGE_KEYS.games.chess.settings
	const CPU_DELAY_MS = 500
	const SIDE_NAME = ["White", "Black"] as const
	const GLYPH: Record<Kind, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
	const VALUE: Record<Kind, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
	const START: Record<Kind, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 }
	const KINDS: Kind[] = ["q", "r", "b", "n", "p"]
	const END_LINE: Record<End, string> = {
		checkmate: "Checkmate.",
		stalemate: "Stalemate: no legal move, but no check.",
		resign: "Resigned.",
		fifty: "Fifty moves without a capture or a pawn move.",
		repetition: "The same position, three times.",
		material: "Not enough left to checkmate."
	}

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy"
	})

	let settings = $state<Settings>({ mode: "cpu", level: "easy" })
	let game = $state.raw<ChessState>(newChess())
	/** Against the CPU, the side you play this game; it swaps every game so you take turns with White. */
	let human = $state<Side>(0)
	let forfeited = $state<Side | null>(null)
	/** The moves so far, in notation. */
	let history = $state<string[]>([])

	// ---------- online ----------

	type OnlineView = { you: Side; state: ChessState; forfeit: Side | null }

	const KIND_SET = new Set<unknown>(["p", "n", "b", "r", "q", "k"])
	const ENDS = new Set<unknown>(["checkmate", "stalemate", "resign", "fifty", "repetition", "material"])
	const asSide = (v: unknown): Side | null => (v === 0 || v === 1 ? v : null)
	const isSquare = (v: unknown): v is Square => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0 && n < SIZE)
	const isCell = (v: unknown): v is Cell =>
		v === null || (isRecord(v) && typeof v.id === "number" && asSide(v.side) !== null && KIND_SET.has(v.kind) && typeof v.moved === "boolean")
	const isBoard = (v: unknown): v is Cell[][] => Array.isArray(v) && v.length === SIZE && v.every((row) => Array.isArray(row) && row.length === SIZE && row.every(isCell))
	const isMove = (v: unknown): v is Move => isRecord(v) && isSquare(v.from) && isSquare(v.to)

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asSide(m.you)
		const turn = asSide(m.turn)
		if (you === null || turn === null || !isBoard(m.board) || typeof m.moves !== "number" || typeof m.halfmove !== "number") return null
		const raw = isRecord(m.last) ? m.last : null
		const last =
			raw && asSide(raw.side) !== null && isMove(raw.move) && typeof raw.san === "string"
				? { side: raw.side as Side, move: raw.move, captured: KIND_SET.has(raw.captured) ? (raw.captured as Kind) : null, san: raw.san }
				: null
		const winner = m.winner === "draw" ? "draw" : asSide(m.winner)
		const end = ENDS.has(m.end) ? (m.end as End) : null
		const ep = isSquare(m.ep) ? m.ep : null
		return {
			you,
			forfeit: asSide(m.forfeit),
			state: { board: m.board, turn, ep, halfmove: m.halfmove, seen: {}, last, check: m.check === true, winner, end, moves: m.moves }
		}
	}

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		game = next.state
		forfeited = next.forfeit
		picked = null
		promoting = null
		if (next.state.moves === 0) history = []
		else if (previous && next.state.moves === previous.state.moves + 1 && next.state.last) history = [...history, next.state.last.san]
		if (!previous) return
		if (next.state.moves > previous.state.moves && next.state.last?.side === next.you) noteMove(next.state)
		if (next.forfeit !== null && previous.forfeit === null && next.forfeit !== next.you) recordResult(next.you)
		else if (next.state.winner !== null && previous.state.winner === null) recordResult(next.you)
	}

	const room = new GameRoom<OnlineView>("chess", parseView, onView)
	const online = $derived(settings.mode === "online")
	const me = $derived<Side>(online ? (room.view?.you ?? 0) : settings.mode === "cpu" ? human : game.turn)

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
	const toneOf = (s: Side) => (s === 0 ? "tone-yellow" : "tone-violet")

	// ---------- the CPU, in a worker ----------

	let worker = $state.raw<Worker | null>(null)
	let asked = 0
	let thinking: { id: number; started: number } | null = null

	onMount(() => {
		try {
			worker = new Worker(new URL("./lib/cpu.worker.ts", import.meta.url), { type: "module" })
			worker.onmessage = (e: MessageEvent<{ id: number; move: Move | null }>) => answer(e.data.id, e.data.move)
			worker.onerror = () => {
				worker?.terminate()
				worker = null
			}
		} catch {
			worker = null
		}
	})

	onDestroy(() => {
		worker?.terminate()
		room.leave()
	})

	const answer = (id: number, move: Move | null) => {
		if (!thinking || thinking.id !== id) return
		const wait = Math.max(0, CPU_DELAY_MS - (performance.now() - thinking.started))
		thinking = null
		const snapshot = game
		setTimeout(() => {
			if (game !== snapshot || !move) return
			commit(snapshot.turn, move.from, move.to, move.promo)
		}, wait)
	}

	$effect(() => {
		if (!cpuTurn || slot.waiting) return
		const id = ++asked
		const state = $state.snapshot(game) as ChessState
		thinking = { id, started: performance.now() }
		if (worker) worker.postMessage({ id, state, side: state.turn, level: settings.level })
		else {
			// No workers here: think on the page, after a beat so the last move gets drawn first.
			const level = settings.level
			setTimeout(() => import("./lib/cpu").then((m) => answer(id, m.cpuMove(state, state.turn, level))), 60)
		}
		return () => {
			if (thinking?.id === id) thinking = null
		}
	})

	// ---------- tokens ----------

	const slot = coinSlot("Chess")
	const stakes = $derived(ECONOMY.chess[settings.level])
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
		picked = null
		promoting = null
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
		history = []
		game = newChess()
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	// ---------- playing ----------

	const noteMove = (s: ChessState) => {
		const m = s.last?.move
		if (!m) return
		if (m.rook) unlockAchievement("chess-castle")
		if (m.takes) unlockAchievement("chess-en-passant")
		if (m.promo) unlockAchievement("chess-promote")
		if (m.promo === "n") unlockAchievement("chess-knight-promo")
	}

	const recordResult = (as: Side) => {
		const w = forfeited !== null ? other(forfeited) : game.winner
		if (settings.mode === "cpu") slot.settle(w === as ? stakes.prize : w === "draw" ? stakes.draw : 0)
		if (online && w === as && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (settings.mode === "local") {
			unlockAchievement("chess-hot-seat")
			return
		}
		if (w !== as) return
		unlockAchievement("win-chess")
		if (forfeited !== null) return
		if (settings.mode === "cpu" && settings.level === "hard") unlockAchievement("chess-hard")
		// Your own moves: White's come first, so it gets the odd one.
		if (Math.ceil((game.moves - as) / 2) <= 25) unlockAchievement("chess-blitz")
	}

	const commit = (side: Side, from: Square, to: Square, promo?: Promotion) => {
		const result = play(game, side, from, to, promo)
		if (!result.ok) return
		game = result.state
		history = [...history, result.state.last!.san]
		picked = null
		promoting = null
		if (side === me || settings.mode === "local") noteMove(game)
		if (game.winner !== null) recordResult(settings.mode === "local" ? 0 : human)
	}

	const myTurn = $derived(!over && !cpuTurn && (online ? room.full && game.turn === me : !(settings.mode === "cpu" && slot.waiting)))
	const legal = $derived(myTurn ? legalMoves(game, game.turn) : [])
	const keyOf = ([r, c]: Square) => `${r}:${c}`
	const movable = $derived(new Set(legal.map((m) => keyOf(m.from))))

	let picked = $state<Square | null>(null)
	/** A pawn reaching the last rank, waiting on the piece it becomes. */
	let promoting = $state<{ from: Square; to: Square } | null>(null)

	const targets = $derived.by(() => {
		if (!picked || promoting) return new Map<string, "move" | "take">()
		const from = keyOf(picked)
		return new Map(legal.filter((m) => keyOf(m.from) === from).map((m) => [keyOf(m.to), game.board[m.to[0]]![m.to[1]] || m.takes ? "take" : "move"] as const))
	})

	const send = (from: Square, to: Square, promo?: Promotion) => {
		if (online) {
			room.send({ type: "move", from, to, ...(promo ? { promo } : {}) })
			picked = null
			promoting = null
			return
		}
		if (settings.mode === "cpu") moved = true
		commit(game.turn, from, to, promo)
	}

	const onCell = (r: number, c: number) => {
		if (!myTurn || promoting) return
		const key = `${r}:${c}`
		if (picked && targets.has(key)) {
			const to: Square = [r, c]
			const promotes = legal.some((m) => keyOf(m.from) === keyOf(picked!) && keyOf(m.to) === key && m.promo)
			if (promotes) promoting = { from: picked, to }
			else send(picked, to)
			return
		}
		picked = movable.has(key) && !(picked && keyOf(picked) === key) ? [r, c] : null
	}

	const promote = (kind: Promotion) => {
		if (!promoting) return
		send(promoting.from, promoting.to, kind)
	}

	// ---------- the board ----------

	const loadScene = () => import("./lib/scene3d").then((m) => m.createChessScene)
	const flipped = $derived((online || settings.mode === "cpu") && me === 1)
	const checked = $derived(game.check && !forfeited ? kingSquare(game.board, game.turn) : null)

	const scene = $derived.by<PiecesData>(() => {
		const pieces: PieceSpec[] = []
		game.board.forEach((row, r) =>
			row.forEach((p, c) => {
				if (p) pieces.push({ id: String(p.id), kind: p.kind, side: p.side, cell: `${r}:${c}` })
			})
		)
		const at = (sq: Square | null) => (sq ? game.board[sq[0]]![sq[1]] : null)
		const king = at(checked)
		const glow = over && winner !== "draw" && winner !== null ? pieces.filter((p) => p.side === winner).map((p) => p.id) : []
		const lifted = at(promoting?.from ?? picked)
		return { pieces, over, glow, alert: king ? [String(king.id)] : [], selected: lifted ? String(lifted.id) : null }
	})

	const trail = $derived(new Set(game.last ? [keyOf(game.last.move.from), keyOf(game.last.move.to)] : []))
	const peer = $derived(
		online && room.peerCursor && !over ? { x: room.peerCursor.x, y: room.peerCursor.y, name: room.peerCursor.name, tag: SIDE_NAME[other(me)], tone: toneOf(other(me)) } : null
	)

	/** What each side has taken, from what's missing of the other's starting set, and who's ahead on material. */
	const taken = $derived.by(() => {
		const left: Record<Kind, number>[] = [
			{ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
			{ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }
		]
		for (const p of game.board.flat()) if (p) left[p.side]![p.kind]++
		const worth = left.map((l) => KINDS.reduce((n, k) => n + l[k] * VALUE[k], 0))
		return ([0, 1] as const).map((s) => {
			const foe = left[other(s)]!
			// A promoted pawn can leave a side with more of a piece than it started with.
			const kinds = KINDS.flatMap((k) => Array<Kind>(Math.max(0, START[k] - foe[k])).fill(k))
			return { kinds, lead: worth[s]! - worth[other(s)]! }
		})
	})

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You resigned" : `${nameOf(forfeited)} resigned`
		if (winner === "draw") return `Draw — ${END_LINE[game.end ?? "stalemate"].toLowerCase().replace(/\.$/, "")}`
		if (winner !== null) return settings.mode === "local" ? `Checkmate — ${SIDE_NAME[winner]} wins!` : winner === me ? "Checkmate — you win!" : `Checkmate — ${nameOf(winner)} wins`
		if (cpuTurn) return game.check ? "Check! CPU is thinking…" : "CPU is thinking…"
		if (promoting) return "Promote your pawn"
		const who = settings.mode === "local" ? `${SIDE_NAME[game.turn]} to move` : game.turn === me ? "Your move" : `${nameOf(game.turn)}'s move`
		return game.check ? `Check! ${who}` : who
	})

	const result = $derived.by(() => {
		if (winner === "draw") return { title: "Draw", tone: "tone-cyan", line: END_LINE[game.end ?? "stalemate"] }
		if (winner === null) return null
		const won = settings.mode === "local" || winner === me
		const title = settings.mode === "local" ? `${SIDE_NAME[winner]} wins` : won ? "You win" : `${nameOf(winner)} wins`
		const line =
			forfeited !== null
				? forfeited === me
					? "You resigned."
					: `${nameOf(forfeited)} resigned.`
				: won
					? `Checkmate in ${Math.ceil(game.moves / 2)}.`
					: "Checkmated. Run it back?"
		return { title, tone: toneOf(winner), line }
	})

	const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`

	const debug = debugFlag("chess")
	/** Sets up a quick mate in one for whoever is to move (rook to the back rank). */
	const debugMateInOne = () => {
		if (online) return
		const s = human
		const board: Cell[][] = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null))
		const home = s === 0 ? 7 : 0
		const far = s === 0 ? 0 : 7
		board[home]![4] = { id: 200, side: s, kind: "k", moved: true }
		board[home === 7 ? 6 : 1]![0] = { id: 201, side: s, kind: "r", moved: true }
		board[home]![7] = { id: 202, side: s, kind: "r", moved: true }
		board[far]![6] = { id: 203, side: other(s), kind: "k", moved: true }
		for (const c of [5, 6, 7]) board[far === 0 ? 1 : 6]![c] = { id: 210 + c, side: other(s), kind: "p", moved: false }
		board[home === 7 ? 6 : 1]![1] = { id: 204, side: s, kind: "p", moved: false }
		board[far === 0 ? 1 : 6]![1] = { id: 205, side: s, kind: "p", moved: true }
		game = { ...newChess(), board, turn: s }
		history = []
	}
</script>

{#if debug.on}
	<DebugPanel
		status={over ? `over · ${game.end ?? "resign"}` : `turn: ${SIDE_NAME[game.turn]}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["moves", game.moves],
			["50-move", game.halfmove],
			["you play", SIDE_NAME[me]],
			["cpu", worker ? "worker" : "page"],
			["room", online ? room.code || "-" : "-"]
		]}
		onReset={() => newGame()}
	>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugMateInOne}>Mate in one</button>
	</DebugPanel>
{/if}

<main class="@container min-h-screen overflow-x-clip px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-6 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Check & mate"}</p>
		<h1 class="arc-title tone-violet mt-4 text-3xl sm:text-5xl">Chess</h1>
	</header>

	{#snippet playerCard(s: Side)}
		{@const active = !over && game.turn === s && !(online && !room.full)}
		{@const t = taken[s]!}
		<div
			class={`arc-panel flex items-center gap-3 p-2.5 transition-opacity @versus:w-44 @versus:flex-col @versus:p-4 @versus:text-center ${toneOf(s)} ${over && winner !== s && winner !== "draw" ? "opacity-50" : ""}`}
			data-player={s}
		>
			<span
				class="grid size-8 shrink-0 place-items-center rounded-full border-2 border-black text-xl leading-none @versus:size-11 @versus:text-3xl"
				style={`background:${hex(CHESS_COLORS[s])};color:${hex(CHESS_COLORS[other(s)])};`}
				aria-hidden="true">♚</span
			>
			<div class="min-w-0 flex-1 @versus:w-full">
				<span class="font-pixel-label block text-[0.5rem] text-(--tone)">{SIDE_NAME[s]}</span>
				<span class="block truncate text-xl leading-tight text-phosphor">{cardName(s)}</span>
				<span class="block min-h-[1lh] truncate text-lg leading-tight text-dim @versus:whitespace-normal" data-taken={t.kinds.join("")} title="Pieces taken">
					{t.kinds.map((k) => GLYPH[k]).join("")}{t.lead > 0 ? ` +${t.lead}` : ""}
				</span>
			</div>
			<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"} @max-versus:hidden`} aria-hidden={!active}>▶ {active && game.check ? "Check" : "Turn"}</span>
		</div>
	{/snippet}

	<p class="mx-auto mb-4 grid h-[2lh] max-w-xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
		<span class="line-clamp-2">&gt; {status}</span>
	</p>

	<div class="mx-auto grid max-w-[34rem] items-center gap-3 @versus:max-w-5xl @versus:grid-cols-[1fr_auto_1fr] @versus:gap-6">
		<div class="@versus:order-1 @versus:justify-self-end">{@render playerCard(settings.mode === "local" ? 1 : other(me))}</div>
		<div class="justify-self-center @versus:order-2">
			<Board8
				theme="chess"
				labels
				{flipped}
				clickable={(r, c) => myTurn && !promoting && (movable.has(`${r}:${c}`) || targets.has(`${r}:${c}`))}
				{onCell}
				{targets}
				{trail}
				selected={promoting ? keyOf(promoting.to) : picked ? keyOf(picked) : null}
				danger={checked ? keyOf(checked) : null}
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
							class="relative text-[min(8vw,2.6rem)] leading-none"
							style={`color:${hex(CHESS_COLORS[p.side])};-webkit-text-stroke:1.5px ${p.side ? "#d8cdf5" : "#000"};`}
							data-piece={`${p.side}${p.kind}`}>{GLYPH[p.kind]}</span
						>
					{/if}
				{/snippet}

				{#if promoting}
					<div class="absolute inset-0 z-30 grid place-items-center p-4">
						<div class="absolute inset-0 bg-ink/55"></div>
						<div class={`arc-panel animate-pop-in relative p-4 text-center ${toneOf(game.turn)}`} role="dialog" aria-label="Promote to">
							<p class="font-pixel-label text-[0.55rem] text-(--tone)">Promote to</p>
							<div class="mt-3 flex gap-2">
								{#each ["q", "r", "b", "n"] as const as kind (kind)}
									<button
										type="button"
										class="arc-btn arc-btn-ghost size-14 p-0 text-4xl leading-none"
										style={`color:${hex(CHESS_COLORS[game.turn])};`}
										aria-label={{ q: "Queen", r: "Rook", b: "Bishop", n: "Knight" }[kind]}
										data-promo={kind}
										onclick={() => promote(kind)}>{GLYPH[kind]}</button
									>
								{/each}
							</div>
							<button type="button" class="mt-3 text-lg text-dim underline" onclick={() => (promoting = null)}>Cancel</button>
						</div>
					</div>
				{/if}
				{#if settings.mode === "cpu"}
					<CoinGate {slot} fee={stakes.fee} prize={`Win ${stakes.prize} · a draw pays ${stakes.draw}`} tone="tone-violet" />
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

	{#if history.length}
		<ol class="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-x-3 gap-y-1 text-lg leading-tight text-dim" aria-label="Moves">
			{#each { length: Math.ceil(history.length / 2) } as _, i (i)}
				<li class={i === Math.ceil(history.length / 2) - 1 ? "text-phosphor" : ""}>
					<span class="text-faint">{i + 1}.</span>
					{history[i * 2]}
					{history[i * 2 + 1] ?? ""}
				</li>
			{/each}
		</ol>
	{/if}

	<section class="arc-panel tone-violet mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online match is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
					{#each [["cpu", "vs CPU", Cpu], ["local", "2 Players", Users], ["online", "Online", Globe]] as const as [mode, label, Icon] (mode)}
						<button
							type="button"
							class={`arc-btn ${settings.mode === mode ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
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
								class={`arc-btn px-3 ${settings.level === level ? "tone-pink" : "arc-btn-ghost tone-pink"}`}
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
			<p>Every rule's in: castle by moving your king two squares, take en passant, and promote on the last rank. Stalemate, threefold repetition and the fifty-move rule are draws.</p>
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
