<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import {
		COLS,
		ROWS,
		cpuMove,
		discCount,
		drop,
		emptyBoard,
		findWin,
		isFull,
		landingRow,
		lineThrough,
		other,
		type Board,
		type Cell,
		type CpuLevel,
		type Player
	} from "./lib/game"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord, pointerWithin } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { CoinGate, DebugPanel, GameFrame, OPPONENTS, PeerCursor, Players, ResultCard, VersusOptions } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"

	type Mode = "cpu" | "local" | "online"
	type Settings = { mode: Mode; level: CpuLevel }

	const SETTINGS_KEY = STORAGE_KEYS.games.fourinarow.settings
	const CPU: Player = 1
	const CPU_DELAY_MS = 480

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy"
	})

	let settings = $state<Settings>({ mode: "cpu", level: "easy" })
	let board = $state.raw<Board>(emptyBoard())
	let turn = $state<Player>(0)
	let starter = $state<Player>(0)
	/** The last disc dropped, for its fall and a highlight. */
	let last = $state<{ r: number; c: number } | null>(null)
	/** Bumped with every drop so a disc's fall animation replays. */
	let dropId = $state(0)
	/** Online, the player who gave the round up, if one did. */
	let forfeited = $state<Player | null>(null)

	// ---------- online ----------

	type OnlineView = { you: Player; board: Cell[][]; turn: Player; last: { r: number; c: number } | null; forfeit: Player | null }

	const asPlayer = (v: unknown): Player | null => (v === 0 || v === 1 ? v : null)
	const isBoard = (v: unknown): v is Cell[][] =>
		Array.isArray(v) &&
		v.length === ROWS &&
		v.every((row) => Array.isArray(row) && row.length === COLS && row.every((x) => x === null || x === 0 || x === 1))

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asPlayer(m.you)
		const t = asPlayer(m.turn)
		if (you === null || t === null || !isBoard(m.board)) return null
		const raw = isRecord(m.last) ? m.last : null
		const lastMove = raw && typeof raw.r === "number" && typeof raw.c === "number" ? { r: raw.r, c: raw.c } : null
		return { you, board: m.board, turn: t, last: lastMove, forfeit: asPlayer(m.forfeit) }
	}

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		const fresh = previous !== null && discCount(next.board) === discCount(previous.board) + 1
		board = next.board
		turn = next.turn
		last = next.last
		forfeited = next.forfeit
		if (fresh) dropId++
		if (next.forfeit !== null && previous && previous.forfeit === null && next.forfeit !== next.you) recordResult(next.you, true)
		else if (fresh && (findWin(next.board) || isFull(next.board))) recordResult(next.you)
	}

	const room = new GameRoom<OnlineView>("fourinarow", parseView, onView)
	const online = $derived(settings.mode === "online")
	/** Which player this screen plays: the room's seat online, otherwise player 1. */
	const me = $derived<Player>(online ? (room.view?.you ?? 0) : 0)

	onDestroy(() => room.leave())

	const win = $derived(findWin(board))
	const over = $derived(Boolean(win) || isFull(board) || forfeited !== null)
	const winner = $derived<Player | null>(forfeited !== null ? other(forfeited) : (win?.player ?? null))
	const cpuTurn = $derived(settings.mode === "cpu" && turn === CPU && !over)
	const onlineLocked = $derived(online && (!room.view || !room.full || turn !== me))
	/** An online round both players are in and someone has moved in: its options stay shut until it ends. */
	const inMatch = $derived(online && room.full && !over && discCount(board) > 0)
	const winKeys = $derived(new Set((win?.cells ?? []).map(([r, c]) => `${r}:${c}`)))

	const nameOf = (p: Player) =>
		settings.mode === "cpu" ? (p === 0 ? "You" : "CPU") : online ? (p === me ? "You" : (room.opponent?.name ?? "Waiting…")) : `Player ${p + 1}`
	/** The name on a side's card: the player's own, once they have set one. */
	const cardName = (p: Player) => (settings.mode !== "local" && p === me && $playerName) || nameOf(p)
	const toneOf = (p: Player | null) => (p === 0 ? "tone-pink" : p === 1 ? "tone-yellow" : "tone-violet")
	const tagOf = (p: Player) => (settings.mode === "cpu" ? (p === 0 ? "1P" : "CPU") : p === 0 ? "1P" : "2P")

	// ---------- tokens ----------

	// A game against the CPU takes an entry fee by level and pays out for a win (a draw pays part back).
	// Two players on one screen play free; beating someone online pays a flat bonus.
	const slot = coinSlot("Four in a Row")
	const stakes = $derived(ECONOMY.fourinarow[settings.level])
	/** True once the human has dropped a disc this game; before that, changing mode or level refunds the fee. */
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
		// Online, the room deals new rounds (swapping who starts) and both players see them.
		if (settings.mode === "online" && room.code) {
			room.send({ type: "reset" })
			return
		}
		starter = alternate ? other(starter) : 0
		board = emptyBoard()
		turn = starter
		last = null
		forfeited = null
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	/** Scores a finished game for `as` (this screen's player). */
	const recordResult = (as: Player, byForfeit = false) => {
		const w = byForfeit ? as : (findWin(board)?.player ?? null)
		if (settings.mode === "cpu") slot.settle(w === as ? stakes.prize : w === null ? (stakes.draw ?? 0) : 0)
		if (online && w === as && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (w === null && !byForfeit) unlockAchievement("fourinarow-full")
		if (settings.mode === "local") {
			unlockAchievement("fourinarow-hot-seat")
			return
		}
		if (w !== as) return
		unlockAchievement("win-fourinarow")
		if (settings.mode === "cpu" && settings.level === "hard") unlockAchievement("fourinarow-hard")
		const line = findWin(board)
		if (!line) return
		const mine = board.flat().filter((x) => x === as).length
		if (mine <= 6) unlockAchievement("fourinarow-quick")
		const [a, z] = [line.cells[0]!, line.cells.at(-1)!]
		if (a[0] !== z[0] && a[1] !== z[1]) unlockAchievement("fourinarow-diagonal")
	}

	const commit = (c: number, p: Player) => {
		const result = drop(board, c, p)
		if (!result) return
		board = result.board
		last = { r: result.row, c }
		dropId++
		if (lineThrough(board, result.row, c) || isFull(board)) {
			recordResult(0)
			return
		}
		turn = other(p)
	}

	const onColumn = (c: number) => {
		if (over || cpuTurn || (slot.waiting && settings.mode === "cpu") || landingRow(board, c) < 0) return
		if (online) {
			if (!onlineLocked) room.send({ type: "move", c })
			return
		}
		if (settings.mode === "cpu") moved = true
		commit(c, turn)
	}

	$effect(() => {
		if (!cpuTurn || slot.waiting) return
		const snapshot = board
		const level = settings.level
		const id = setTimeout(() => {
			if (board !== snapshot) return
			const c = cpuMove(snapshot, CPU, level)
			if (c >= 0) commit(c, CPU)
		}, CPU_DELAY_MS)
		return () => clearTimeout(id)
	})

	// ---------- input ----------

	/** The column under the pointer (or keyboard focus), for the disc waiting above it. */
	let hover = $state<number | null>(null)
	let rackEl = $state<HTMLDivElement>()

	const onRackPointer = (e: PointerEvent) => {
		if (!rackEl) return
		const at = pointerWithin(e, rackEl)
		if (!at) return
		hover = Math.min(COLS - 1, Math.floor(at.x * COLS))
		if (online && !over) room.aim(at.x, at.y)
	}

	const onKeydown = (e: KeyboardEvent) => {
		if (e.target instanceof HTMLInputElement) return
		const n = Number(e.key)
		if (Number.isInteger(n) && n >= 1 && n <= COLS) {
			e.preventDefault()
			onColumn(n - 1)
		}
	}

	const canPlay = $derived(!over && !cpuTurn && !(online ? onlineLocked : settings.mode === "cpu" && slot.waiting))

	const seats = $derived(
		[me, other(me)].map((p) => ({
			id: p,
			name: cardName(p),
			tag: tagOf(p),
			tone: toneOf(p),
			active: !over && turn === p && !(online && !room.full),
			out: over && winner !== null && winner !== p
		}))
	)

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (forfeited !== null) return forfeited === me ? "You forfeited" : `${nameOf(forfeited)} forfeited`
		if (winner !== null) return settings.mode === "local" ? `${nameOf(winner)} wins!` : winner === me ? "Four in a row — you win!" : `${nameOf(winner)} wins`
		if (over) return "Rack's full — it's a draw"
		if (cpuTurn) return "CPU is thinking…"
		if (settings.mode === "local") return `${nameOf(turn)} to drop`
		return turn === me ? "Your move" : `${nameOf(turn)}'s move`
	})

	const result = $derived.by(() => {
		if (winner === null) return { title: "Draw", tone: "tone-violet", line: "Every slot filled. Again?" }
		const won = settings.mode === "local" || winner === me
		const title = settings.mode === "local" ? `${nameOf(winner)} wins` : won ? "You win" : `${nameOf(winner)} wins`
		const line = forfeited !== null ? (forfeited === me ? "You forfeited." : `${nameOf(forfeited)} forfeited.`) : won ? "Four in a row!" : "Outstacked. Try again?"
		return { title, tone: toneOf(winner), line }
	})

	const debug = debugFlag("fourinarow")
</script>

<svelte:window onkeydown={onKeydown} />

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `turn: ${nameOf(turn)}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["discs", discCount(board)],
			["starter", nameOf(starter)],
			["room", online ? `${room.code || "-"} · you P${me + 1}` : "-"]
		]}
		onReset={() => newGame()}
	/>
{/if}

<GameFrame game="fourinarow" kicker={online && room.code ? `Room ${room.code}` : "Stack & connect"} moreRows={online ? 1 : 0}>
	{#snippet top()}
		<Players {seats} {status}>
			{#snippet emblem()}<span class="disc block size-7 rounded-full border-2 border-black bg-(--tone)"></span>{/snippet}
		</Players>
	{/snippet}

	<!-- Seven columns, and six rows with room for a disc above: near enough square. -->
	<div class="[--slot:calc((var(--board)-4rem)/7)]">
		<!-- The disc waiting over the column you're pointing at. -->
		<div class="mb-1 grid grid-cols-7 gap-1.5 px-3" aria-hidden="true">
			{#each { length: COLS }, c (c)}
				<span class="grid h-(--slot) place-items-center">
					{#if canPlay && hover === c && landingRow(board, c) >= 0}
						<span class={`disc block size-[82%] rounded-full border-2 border-black bg-(--tone) opacity-70 ${toneOf(turn)}`}></span>
					{/if}
				</span>
			{/each}
		</div>

		<div class="border-2 border-neon-blue bg-[#1b2a6b] p-2.5 shadow-[inset_0_0_0_2px_rgb(0_0_0/0.35)]">
			<div
				bind:this={rackEl}
				role="group"
				aria-label="Rack"
				class="relative grid grid-cols-7 gap-1.5"
				onpointermove={onRackPointer}
				onpointerleave={() => {
					hover = null
					room.unaim()
				}}
			>
				{#each { length: COLS }, c (c)}
					{@const full = landingRow(board, c) < 0}
					<button
						type="button"
						class="group relative grid gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-neon-yellow"
						style={`grid-template-rows: repeat(${ROWS}, var(--slot));`}
						aria-label={`Column ${c + 1}${full ? ", full" : ""}`}
						disabled={!canPlay || full}
						data-col={c}
						onclick={() => onColumn(c)}
						onfocus={() => (hover = c)}
						onblur={() => (hover = null)}
					>
						{#each { length: ROWS }, r (r)}
							{@const cell = board[r]![c]}
							{@const isLast = last?.r === r && last?.c === c}
							<span class="relative block size-(--slot) overflow-visible rounded-full bg-ink shadow-[inset_3px_3px_0_rgb(0_0_0/0.7)]" data-cell={`${r}:${c}`}>
								{#if cell !== null}
									{#key isLast ? dropId : 0}
										<span
											class={`disc absolute inset-[7%] rounded-full border-2 border-black bg-(--tone) ${toneOf(cell)} ${isLast ? "fall" : ""} ${winKeys.has(`${r}:${c}`) ? "win" : ""}`}
											style={`--fall:${r + 1};`}
											data-disc={cell}
										></span>
									{/key}
								{/if}
							</span>
						{/each}
					</button>
				{/each}

				{#if online && room.peerCursor && !over}
					<PeerCursor x={room.peerCursor.x} y={room.peerCursor.y} name={room.peerCursor.name} tag={tagOf(other(me))} tone={toneOf(other(me))} />
				{/if}
			</div>
		</div>
	</div>

	{#snippet overlay()}
		{#if settings.mode === "cpu"}
			<CoinGate coin={slot} fee={stakes.fee} prize={`Win ${stakes.prize} · draw ${stakes.draw}`} tone="tone-yellow" />
		{/if}
		{#if over}
			<ResultCard {...result} coin={slot} fee={stakes.fee} bonus={onlineBonus} onagain={() => newGame(undefined, true)} />
		{/if}
	{/snippet}

	{#snippet controls()}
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
		<p>Get four in a line to win: across, down or diagonal.</p>
		<p>Keys: 1–7 drop a disc.</p>
	{/snippet}
</GameFrame>

<style>
	/* A glossy disc: a highlight up top, a shadow under the rim. */
	.disc {
		background-image: radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.55) 0 14%, transparent 34%),
			radial-gradient(circle at 50% 50%, transparent 52%, rgb(0 0 0 / 0.28) 54% 60%, transparent 62%);
		box-shadow:
			inset -3px -4px 0 rgb(0 0 0 / 0.3),
			0 2px 0 rgb(0 0 0 / 0.5);
	}

	/* Drops from above the rack, falling further the lower it lands, with a little bounce. */
	.fall {
		animation: fall calc(160ms + var(--fall) * 55ms) cubic-bezier(0.5, 0, 1, 0.6) both,
			settle 260ms ease-out calc(160ms + var(--fall) * 55ms);
	}

	@keyframes fall {
		from {
			transform: translateY(calc(var(--fall) * -112% - 130%));
		}
		to {
			transform: translateY(0);
		}
	}

	@keyframes settle {
		0%,
		100% {
			transform: translateY(0);
		}
		40% {
			transform: translateY(-14%) scaleY(1.04);
		}
		70% {
			transform: translateY(0) scaleY(0.94);
		}
	}

	/* The winning four pulse and ring. */
	.win {
		outline: 3px solid var(--color-phosphor);
		outline-offset: 2px;
		animation: winPulse 900ms ease-in-out 3 alternate;
	}

	@keyframes winPulse {
		from {
			filter: brightness(1);
		}
		to {
			filter: brightness(1.45);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fall,
		.win {
			animation: none;
		}
	}
</style>
