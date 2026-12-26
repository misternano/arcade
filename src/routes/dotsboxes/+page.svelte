<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, Globe, RotateCcw, Users } from "@lucide/svelte"
	import {
		BOARD_SIZES,
		cpuMove,
		drawLine,
		isOver,
		lineKey,
		lineOutlook,
		lineOwner,
		newBoard,
		openLines,
		scores,
		sidesDrawn,
		type Board,
		type BoardSize,
		type CpuLevel,
		type Line,
		type LineOutlook,
		type Player
	} from "./lib/game"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord, pointerWithin } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Token, CoinGate, DebugPanel, HowToPlay, PeerCursor, RoomPanel } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { DotsData } from "./lib/scene3d"

	type Mode = "cpu" | "local" | "online"
	type Settings = { mode: Mode; level: CpuLevel; size: BoardSize }

	const SETTINGS_KEY = STORAGE_KEYS.games.dotsboxes.settings
	const DEFAULTS: Settings = { mode: "cpu", level: "easy", size: 4 }
	const CPU: Player = 1
	const CPU_DELAY_MS = 420

	const other = (p: Player): Player => (p === 0 ? 1 : 0)

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy",
		size: BOARD_SIZES.find((s) => s === raw?.size) ?? DEFAULTS.size
	})

	let settings = $state<Settings>({ ...DEFAULTS })
	let board = $state.raw<Board>(newBoard(DEFAULTS.size))
	let turn = $state<Player>(0)
	let starter: Player = 0
	let lastKey = $state<string | null>(null)
	let lastClosed = $state(0)
	/** Online, the player who gave the round up, if one did. */
	let forfeited = $state<Player | null>(null)
	/** Boxes closed by the player whose turn it is, across their consecutive moves. */
	let turnBoxes = 0

	// ---------- online ----------

	type LastMove = Line & { player: Player; closed: number }
	type OnlineView = Board & { you: Player; turn: Player; last: LastMove | null; over: boolean; forfeit: Player | null }

	const asPlayer = (v: unknown): Player | null => (v === 0 || v === 1 ? v : null)
	const isOwnerGrid = (v: unknown): v is (Player | null)[][] =>
		Array.isArray(v) && v.every((row) => Array.isArray(row) && row.every((x) => x === null || x === 0 || x === 1))

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asPlayer(m.you)
		const turn = asPlayer(m.turn)
		if (you === null || turn === null || typeof m.size !== "number") return null
		if (!isOwnerGrid(m.h) || !isOwnerGrid(m.v) || !isOwnerGrid(m.boxes)) return null
		const raw = isRecord(m.last) ? m.last : null
		const lastPlayer = asPlayer(raw?.player)
		const last: LastMove | null =
			raw && lastPlayer !== null && (raw.kind === "h" || raw.kind === "v")
				? { kind: raw.kind, r: Number(raw.r), c: Number(raw.c), player: lastPlayer, closed: Number(raw.closed) || 0 }
				: null
		return { size: m.size, h: m.h, v: m.v, boxes: m.boxes, you, turn, last, over: m.over === true, forfeit: asPlayer(m.forfeit) }
	}

	const drawnCount = (b: Board) => [...b.h, ...b.v].flat().filter((x) => x !== null).length

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		board = { size: next.size, h: next.h, v: next.v, boxes: next.boxes }
		turn = next.turn
		lastKey = next.last ? lineKey(next.last) : null
		lastClosed = next.last?.closed ?? 0
		forfeited = next.forfeit

		// A forfeit ends the round without a line: the player still in it wins.
		if (next.forfeit !== null && previous && previous.forfeit === null) {
			turnBoxes = 0
			if (next.forfeit !== next.you) recordForfeitWin()
			return
		}

		// Score achievements once per move: a state with exactly one more line than the last one seen.
		const fresh = previous && drawnCount(next) === drawnCount(previous) + 1
		if (!fresh || !next.last) {
			turnBoxes = 0
			return
		}
		if (next.last.player !== next.you) turnBoxes = 0
		else if (next.last.closed) {
			turnBoxes += next.last.closed
			if (next.last.closed === 2) unlockAchievement("dotsboxes-double")
			if (turnBoxes >= 4) unlockAchievement("dotsboxes-chain")
		} else turnBoxes = 0
		if (next.over) recordResult(board, next.you)
	}

	const room = new GameRoom<OnlineView>("dotsboxes", parseView, onView)
	const online = $derived(settings.mode === "online")
	/** Which player this screen plays: the room's seat online, otherwise player 1. */
	const me = $derived<Player>(online ? (room.view?.you ?? 0) : 0)
	const onlineLocked = $derived(online && (!room.view || !room.full || turn !== me))

	onDestroy(() => room.leave())

	// Online, each player sees where the other is pointing on the board.
	const onGridPointer = (e: PointerEvent) => {
		if (!online || over || !gridEl) return
		const at = pointerWithin(e, gridEl)
		if (at) room.aim(at.x, at.y)
	}
	const opponent = $derived<Player>(me === 0 ? 1 : 0)

	const over = $derived(isOver(board) || forfeited !== null)
	/** An online round both players are in and someone has moved in: its options stay shut until it ends. */
	const inMatch = $derived(online && room.full && !over && drawnCount(board) > 0)
	const score = $derived(scores(board))
	const cpuTurn = $derived(settings.mode === "cpu" && turn === CPU && !over)
	const isHuman = (p: Player) => settings.mode === "local" || p !== CPU

	const nameOf = (p: Player) =>
		settings.mode === "cpu"
			? p === 0 ? "You" : "CPU"
			: online
				? p === me ? "You" : (room.opponent?.name ?? "Waiting…")
				: `Player ${p + 1}`
	/** The name on a side's card: the player's own, once they have set one. */
	const cardName = (p: Player) => (settings.mode !== "local" && p === me && $playerName) || nameOf(p)
	const tagOf = (p: Player) => (settings.mode === "cpu" ? (p === 0 ? "1P" : "CPU") : p === 0 ? "1P" : "2P")
	const toneOf = (p: Player | null) => (p === 0 ? "tone-pink" : p === 1 ? "tone-cyan" : "")

	// Tokens: a game against the CPU takes an entry fee by level and pays out for a win (a tie hands the
	// fee back). Two players on one screen play free; beating someone online pays a flat bonus.
	const slot = coinSlot("Dots & Boxes")
	const stakes = $derived(ECONOMY.dotsboxes[settings.level])
	/** True once the human has drawn a line this game; before that, changing mode or level refunds the fee. */
	let moved = false
	let onlineBonus = $state(0)

	/** Settles the coin slot before a new board: see `newGame`. */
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
			// Walking away mid-game loses the stake.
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
		// Online, the room deals new rounds (alternating who starts) and both players see them.
		if (settings.mode === "online" && room.code) {
			room.send({ type: "reset", size: settings.size })
			return
		}
		starter = alternate ? other(starter) : 0
		board = newBoard(settings.size)
		turn = starter
		lastKey = null
		lastClosed = 0
		turnBoxes = 0
		forfeited = null
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	const recordResult = (final: Board, as: Player = 0) => {
		const counts = scores(final)
		const mine = counts[as]
		const theirs = counts[other(as)]
		if (settings.mode === "cpu") slot.settle(mine > theirs ? stakes.prize : mine === theirs ? (stakes.draw ?? 0) : 0)
		if (settings.mode === "online" && mine > theirs && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (mine === theirs) unlockAchievement("dotsboxes-even-split")
		if (settings.mode === "local") {
			unlockAchievement("dotsboxes-hot-seat")
			return
		}
		if (mine <= theirs) return
		unlockAchievement("win-dotsboxes")
		if (settings.mode === "online" || settings.level !== "hard") return
		if (mine - theirs >= 5) unlockAchievement("dotsboxes-landslide")
		if (final.size === 5) unlockAchievement("dotsboxes-big-board")
	}

	const recordForfeitWin = () => {
		if (!onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		unlockAchievement("win-dotsboxes")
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
		if (online) {
			if (!onlineLocked) room.send({ type: "move", kind: line.kind, r: line.r, c: line.c })
			return
		}
		if (settings.mode === "cpu") moved = true
		commit(line, turn)
	}

	// The CPU plays one line per tick; each move changes `board`, which schedules its next one if it scored.
	$effect(() => {
		if (!cpuTurn || slot.waiting) return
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
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You forfeited" : `${nameOf(forfeited)} forfeited`
		if (over) return "Game over"
		if (cpuTurn) return "CPU is thinking…"
		const who = settings.mode === "cpu" || (online && turn === me) ? "Your" : `${nameOf(turn)}'s`
		return lastClosed ? `Box! ${who} move again` : `${who} move`
	})

	const result = $derived.by(() => {
		if (forfeited !== null) {
			const winner = other(forfeited)
			const won = winner === me
			return {
				title: won ? "You win" : `${nameOf(winner)} wins`,
				tone: toneOf(winner),
				line: won ? `${nameOf(forfeited)} forfeited.` : "You forfeited."
			}
		}
		const [a, b] = score
		if (a === b) return { title: "Tie game", tone: "tone-violet", line: "Dead even. Run it back?" }
		const winner: Player = a > b ? 0 : 1
		const title =
			settings.mode === "cpu" ? (winner === 0 ? "You win" : "CPU wins") : online && winner === me ? "You win" : `${nameOf(winner)} wins`
		const lost = (settings.mode === "cpu" && winner === CPU) || (online && winner !== me)
		const line = lost ? "Boxed out. Try again?" : "Every box counts."
		return { title, tone: toneOf(winner), line }
	})

	/** The board size in play: the room's online, otherwise the saved setting. */
	const shownSize = $derived(online && room.view ? board.size : settings.size)

	// Board geometry: dots sit on even rows/cols of a (2n + 1)² grid, lines and boxes on the rest.
	const span = $derived(Array.from({ length: board.size * 2 + 1 }, (_, i) => i))

	/** Debug mode (localStorage `dotsboxes:debug` or `arcade:debug` = "1") shows what each open line would do. */
	const debug = debugFlag("dotsboxes")
	const debugLines = $derived(
		debug.on && !over ? new Map(openLines(board).map((l) => [lineKey(l), lineOutlook(board, l, turn)] as const)) : new Map<string, LineOutlook>()
	)
	const debugCount = (kind: LineOutlook["kind"]) => [...debugLines.values()].filter((o) => o.kind === kind).length
	const cheapestGift = $derived(
		Math.min(...[...debugLines.values()].filter((o) => o.kind === "gives").map((o) => o.boxes))
	)
	const debugTint: Record<LineOutlook["kind"], string> = {
		scores: "bg-neon-lime/70",
		safe: "bg-neon-violet/45",
		gives: "bg-neon-red/55"
	}
	// The 3D layer: pegs, bars and blocks over the board once three.js is running.
	let gridEl = $state<HTMLDivElement>()
	let solid = $state(false)
	const sceneData: DotsData = $derived({
		board,
		lastKey,
		over,
		winner: forfeited !== null ? other(forfeited) : over && score[0] !== score[1] ? (score[0] > score[1] ? 0 : 1) : null
	})
	const loadScene = () => import("./lib/scene3d").then((m) => m.createDotsScene)

	const track = $derived(`repeat(${board.size}, var(--dot) var(--cell)) var(--dot)`)
</script>

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `turn: ${nameOf(turn)}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["size", `${board.size} × ${board.size}`],
			["score", `${score[0]} – ${score[1]}`],
			["open lines", debugLines.size],
			["scoring", debugCount("scores")],
			["safe", debugCount("safe")],
			["cheapest give", Number.isFinite(cheapestGift) ? `${cheapestGift} box${cheapestGift === 1 ? "" : "es"}` : "-"],
			["room", online ? `${room.code || "-"} · you P${me + 1}` : "-"]
		]}
		onReset={() => newGame()}
	>
		<p class="pt-1 text-base text-faint">Lines: green scores · violet safe · red gives boxes away. Numbers are sides drawn.</p>
	</DebugPanel>
{/if}

<main class="@container min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Lines & chains"}</p>
		<h1 class="arc-title tone-red mt-4 text-2xl min-[400px]:text-3xl sm:text-5xl">Dots &amp; Boxes</h1>
	</header>

	{#snippet playerCard(p: Player)}
		{@const active = !over && turn === p && !(online && !room.full)}
		<div class={`arc-panel flex flex-col items-center gap-1 p-3 text-center transition-opacity @versus:w-44 @versus:p-4 ${active || over ? toneOf(p) : ""} ${over && score[p] < score[other(p)] ? "opacity-50" : ""}`}>
			<span class={`font-pixel-label text-[0.55rem] ${p === 0 ? "text-neon-pink" : "text-neon-cyan"}`}>{tagOf(p)}</span>
			<span class={`arc-glow font-pixel text-3xl tabular-nums @versus:text-5xl ${p === 0 ? "text-neon-pink" : "text-neon-cyan"}`}>{score[p]}</span>
			<span class="w-full truncate text-xl leading-tight text-phosphor">{cardName(p)}</span>
			<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"}`} aria-hidden={!active}>▶ Turn</span>
		</div>
	{/snippet}

	<div class="mx-auto grid max-w-[37rem] grid-cols-2 items-center gap-4 [--room:calc(100cqw-2.75rem)] @versus:max-w-5xl @versus:[--room:calc(100cqw-28.75rem)] @versus:grid-cols-[1fr_auto_1fr] @versus:gap-8">
		<div class="@versus:justify-self-end">{@render playerCard(0)}</div>

		<div class="col-span-2 row-start-2 flex flex-col items-center gap-3 @versus:col-span-1 @versus:col-start-2 @versus:row-start-1">
			<p class="grid h-[2lh] place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite"><span class="line-clamp-2">&gt; {status}</span></p>

			<div class="arc-panel tone-red relative p-3 sm:p-5">
				<div
					bind:this={gridEl}
					role="presentation"
					onpointermove={onGridPointer}
					onpointerleave={() => room.unaim()}
					class="relative grid [--dot:10px] sm:[--dot:12px]"
					style={`--cell:min(4.75rem, calc((min(var(--room), 34rem) - ${board.size + 1} * var(--dot)) / ${board.size})); grid-template-columns:${track}; grid-template-rows:${track};`}
				>
					{#each span as gr (gr)}
						{#each span as gc (gc)}
							{#if gr % 2 === 0 && gc % 2 === 0}
								<span
									class={`z-20 ${solid ? "" : "bg-phosphor shadow-[0_0_6px_rgb(238_234_255/0.6)]"}`}
									data-dot={`${gr / 2}-${gc / 2}`}
									aria-hidden="true"
								></span>
							{:else if gr % 2 === 1 && gc % 2 === 1}
								{@const owner = board.boxes[(gr - 1) / 2][(gc - 1) / 2]}
								<span class={`relative z-30 grid place-items-center ${owner === null ? "" : `${solid ? "" : "animate-pop-in bg-(--tone)/20"} ${toneOf(owner)}`}`}>
									{#if owner !== null}
										<span class={`arc-glow font-pixel text-[0.5rem] sm:text-[0.625rem] ${solid ? "text-phosphor" : "text-(--tone)"}`}>{tagOf(owner)}</span>
									{:else if debug.on}
										<span class="font-pixel text-[0.5rem] text-faint" data-sides>{sidesDrawn(board, (gr - 1) / 2, (gc - 1) / 2)}</span>
									{/if}
								</span>
							{:else}
								{@const line: Line = gr % 2 === 0
									? { kind: "h", r: gr / 2, c: (gc - 1) / 2 }
									: { kind: "v", r: (gr - 1) / 2, c: gc / 2 }}
								{@const owner = lineOwner(board, line)}
								{@const locked = owner !== null || over || cpuTurn || onlineLocked}
								{@const hint = debugLines.get(lineKey(line))}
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
											${owner !== null && solid
												? ""
												: owner !== null
												? `bg-(--tone) shadow-[0_0_8px_var(--tone)] ${lastKey === lineKey(line) ? "animate-flicker brightness-125" : ""}`
												: locked
													? (hint ? debugTint[hint.kind] : "bg-line/25")
													: `${hint ? debugTint[hint.kind] : "bg-line/25"} group-hover:bg-(--tone)/60 group-focus-visible:bg-(--tone)/60`}`}
										data-outlook={hint?.kind}
									></span>
								</button>
							{/if}
						{/each}
					{/each}
					{#if gridEl}
						<!-- Pegs, bars and rising boxes; reaches above and right of the board for their height. -->
						<Scene3D
							load={loadScene}
							data={sceneData}
							anchor={gridEl}
							class="absolute z-[25]"
							style="inset: -48px -24px 0 0;"
							onReady={(ok) => (solid = ok)}
						/>
					{/if}
					{#if online && room.peerCursor && !over}
						<PeerCursor x={room.peerCursor.x} y={room.peerCursor.y} name={room.peerCursor.name} tag={tagOf(opponent)} tone={toneOf(opponent)} />
					{/if}
				</div>

				{#if settings.mode === "cpu"}
					<CoinGate {slot} fee={stakes.fee} prize={`Win ${stakes.prize}` + (stakes.draw ? ` · a tie refunds ${stakes.draw}` : "")} tone="tone-red" />
				{/if}

				{#if over}
					<div class="absolute inset-0 z-30 grid place-items-center p-4">
						<div class="absolute inset-0 bg-ink/70"></div>
						<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${result.tone}`}>
							<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">{result.title}</h2>
							<p class="font-pixel mt-3 text-sm text-phosphor tabular-nums">
								<span class="text-neon-pink">{score[0]}</span> – <span class="text-neon-cyan">{score[1]}</span>
							</p>
							<p class="mt-2 text-2xl leading-none text-dim">{result.line}</p>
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
			</div>
		</div>

		<div class="@versus:justify-self-start">{@render playerCard(1)}</div>
	</div>

	<section class="arc-panel tone-red mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online match is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
		<div class="flex flex-wrap items-center justify-center gap-3">
			<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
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
				<button
					type="button"
					class={`arc-btn ${online ? "tone-red" : "arc-btn-ghost tone-red"}`}
					aria-pressed={online}
					onclick={() => !online && newGame({ mode: "online" })}
				>
					<Globe size={14} strokeWidth={2.5} /> Online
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
						class={`arc-btn px-3 ${shownSize === size ? "tone-cyan" : "arc-btn-ghost tone-cyan"}`}
						aria-pressed={shownSize === size}
						onclick={() => shownSize !== size && newGame({ size })}
					>
						{size}×{size}
					</button>
				{/each}
			</div>
			<button type="button" class="arc-btn tone-yellow" onclick={() => newGame()} disabled={online && !room.code}>
				<RotateCcw size={14} strokeWidth={2.5} /> New game
			</button>
		</div>
		</fieldset>

		{#if online}
			<RoomPanel room={room} {inMatch} onCreated={() => room.send({ type: "reset", size: settings.size })} />
		{/if}
		<HowToPlay>
			<p>Take turns drawing lines. Close a box to claim it and go again. Most boxes wins.</p>
		</HowToPlay>
	</section>
</main>
