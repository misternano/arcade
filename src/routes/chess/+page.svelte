<script lang="ts">
	import { onDestroy, onMount } from "svelte"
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
	import { Board8, CoinGate, DebugPanel, GameFrame, OPPONENTS, Players, ResultCard, VersusOptions } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"

	type Mode = "cpu" | "local" | "online"
	type Settings = { mode: Mode; level: CpuLevel }

	const SETTINGS_KEY = STORAGE_KEYS.games.chess.settings
	const CPU_DELAY_MS = 500
	const SIDE_NAME = ["White", "Black"] as const
	/** \uFE0E keeps phones from drawing the pawn as an emoji. */
	const GLYPH: Record<Kind, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟\uFE0E" }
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

	const seats = $derived(
		(settings.mode === "local" ? ([0, 1] as const) : [me, other(me)]).map((s) => ({
			id: s,
			name: cardName(s),
			tag: SIDE_NAME[s],
			tone: toneOf(s),
			active: !over && game.turn === s && !(online && !room.full),
			out: over && winner !== s && winner !== "draw"
		}))
	)

	/** The move list, kept scrolled to the latest move. */
	let moveList = $state<HTMLOListElement>()
	$effect(() => {
		void history.length
		if (moveList) moveList.scrollLeft = moveList.scrollWidth
	})

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You resigned" : `${nameOf(forfeited)} resigned`
		if (winner === "draw") return "It's a draw"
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

<GameFrame game="chess" kicker={online && room.code ? `Room ${room.code}` : "Check & mate"} moreRows={online ? 2 : 1}>
	{#snippet top()}
		<Players {seats} {status}>
			{#snippet emblem(seat)}
				<span
					class="grid size-7 place-items-center rounded-full border-2 border-black text-lg leading-none"
					style={`background:${hex(CHESS_COLORS[seat.id])};color:${hex(CHESS_COLORS[other(seat.id)])};`}>♚</span
				>
			{/snippet}
			{#snippet note(seat)}
				{@const t = taken[seat.id]!}
				{#if t.kinds.length}
					<span class="flex min-w-0 gap-1 font-crt text-base leading-none tracking-normal text-dim" data-taken={t.kinds.join("")} title="Pieces taken">
						<span class="truncate pr-0.5 tracking-[-3px] @min-[30rem]:tracking-[-1px]">{t.kinds.map((k) => GLYPH[k]).join("")}</span>
						{#if t.lead > 0}<span>+{t.lead}</span>{/if}
					</span>
				{:else}
					<span>{seat.tag}</span>
				{/if}
			{/snippet}
		</Players>
	{/snippet}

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
					class="relative text-[length:calc(var(--board)*0.08)] leading-none"
					style={`color:${hex(CHESS_COLORS[p.side])};-webkit-text-stroke:3px ${p.side ? "#d8cdf5" : "#000"};paint-order:stroke;`}
					data-piece={`${p.side}${p.kind}`}>{GLYPH[p.kind]}</span
				>
			{/if}
		{/snippet}
	</Board8>

	{#snippet overlay()}
		{#if promoting}
			<div class="absolute inset-0 z-30 grid place-items-center p-3">
				<div class="absolute inset-0 bg-ink/60"></div>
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
			<CoinGate coin={slot} fee={stakes.fee} prize={`Win ${stakes.prize} · draw ${stakes.draw}`} tone="tone-violet" />
		{/if}
		{#if result}
			<ResultCard {...result} coin={slot} fee={stakes.fee} bonus={onlineBonus} onagain={() => newGame(undefined, true)} />
		{/if}
	{/snippet}

	{#snippet controls()}
		<ol
			bind:this={moveList}
			class="flex h-10 items-center gap-4 overflow-x-auto [scrollbar-width:none] border-2 border-line bg-panel-2 px-3 text-lg leading-none whitespace-nowrap text-dim"
			aria-label="Moves"
		>
			{#each { length: Math.max(1, Math.ceil(history.length / 2)) }, i (i)}
				<li class={i === Math.ceil(history.length / 2) - 1 ? "text-phosphor" : ""}>
					<span class="text-faint">{i + 1}.</span>
					{history[i * 2] ?? ""}
					{history[i * 2 + 1] ?? ""}
				</li>
			{/each}
		</ol>
		<VersusOptions
			mode={settings.mode}
			modes={Object.values(OPPONENTS)}
			onmode={(mode) => newGame({ mode })}
			level={settings.level}
			onlevel={(level) => newGame({ level })}
			onnew={() => newGame()}
			{room}
			{inMatch}
			oncreated={() => room.send({ type: "reset" })}
		/>
	{/snippet}

	{#snippet rules()}
		<p>Every rule's in: castle by moving your king two squares, take en passant, and promote on the last rank. Stalemate, threefold repetition and the fifty-move rule are draws.</p>
	{/snippet}
</GameFrame>
