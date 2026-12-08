<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { flip as flipAnimate } from "svelte/animate"
	import { fly } from "svelte/transition"
	import { Cpu, Globe, RotateCcw, Zap } from "@lucide/svelte"
	import {
		cpuChoice,
		draw,
		fits,
		newEights,
		pass,
		play,
		type Action,
		type EightsState,
		type Result
	} from "./lib/game"
	import { cardLabel, isCard, rankOf, SUIT_NAME, SUIT_SYMBOL, SUITS, type Card, type Suit } from "#lib/cards.ts"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord, pointerWithin } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Token, CoinGate, DebugPanel, PeerCursor, PlayingCard, RoomPanel } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { earn } from "#lib/wallet.ts"

	type Mode = "cpu" | "online"
	type Cpus = 1 | 2 | 3
	type Settings = { mode: Mode; cpus: Cpus; actions: boolean }

	const SETTINGS_KEY = STORAGE_KEYS.games.crazyeights.settings
	const CPU_DELAY_MS = 750
	const TONES = ["tone-lime", "tone-pink", "tone-cyan", "tone-yellow"] as const

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "online" ? "online" : "cpu",
		cpus: raw?.cpus === 2 || raw?.cpus === 3 ? raw.cpus : 1,
		actions: raw?.actions !== false
	})

	/** The table as one player sees it: their own hand, and only the size of everyone else's. */
	type Table = {
		you: number
		actions: boolean
		hand: Card[]
		counts: number[]
		top: Card
		suit: Suit
		deckCount: number
		turn: number
		direction: 1 | -1
		/** The card you've just drawn, if it's your turn and you drew one that fits. */
		drawn: Card | null
		winner: number | null
		forfeit: number | null
		last: Action | null
		moves: number
		draws: number[]
	}

	const tableOf = (g: EightsState, you: number): Table => ({
		you,
		actions: g.actions,
		hand: g.hands[you]!,
		counts: g.hands.map((h) => h.length),
		top: g.pile.at(-1)!,
		suit: g.suit,
		deckCount: g.deck.length,
		turn: g.turn,
		direction: g.direction,
		drawn: g.turn === you ? g.drawn : null,
		winner: g.winner,
		forfeit: g.forfeit,
		last: g.last,
		moves: g.moves,
		draws: g.draws
	})

	let settings = $state<Settings>({ mode: "cpu", cpus: 1, actions: true })
	let game = $state.raw<EightsState>(newEights(2, true))
	let starter = $state(0)

	// ---------- online ----------

	const isSuit = (v: unknown): v is Suit => typeof v === "string" && (SUITS as readonly string[]).includes(v)
	const isSeat = (v: unknown): v is number => v === 0 || v === 1
	const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0
	const isCounts = (v: unknown): v is number[] => Array.isArray(v) && v.length === 2 && v.every(isCount)

	const parseAction = (v: unknown): Action | null => {
		if (!isRecord(v) || !isSeat(v.seat)) return null
		if (v.kind === "play" && isCard(v.card) && isSuit(v.suit)) {
			const effect = v.effect === "draw2" || v.effect === "skip" || v.effect === "reverse" ? v.effect : null
			return { kind: "play", seat: v.seat, card: v.card, suit: v.suit, effect, target: isSeat(v.target) ? v.target : null }
		}
		if (v.kind === "draw" && isCount(v.count)) return { kind: "draw", seat: v.seat, count: v.count, played: v.played === true }
		if (v.kind === "pass") return { kind: "pass", seat: v.seat }
		return null
	}

	const parseView = (m: Record<string, unknown>): Table | null => {
		if (!isSeat(m.you) || !isSeat(m.turn) || !isCard(m.top) || !isSuit(m.suit) || !isCount(m.deckCount) || !isCount(m.moves)) return null
		if (!Array.isArray(m.hand) || !m.hand.every(isCard) || !isCounts(m.counts) || !isCounts(m.draws)) return null
		return {
			you: m.you,
			actions: m.actions !== false,
			hand: m.hand,
			counts: m.counts,
			top: m.top,
			suit: m.suit,
			deckCount: m.deckCount,
			turn: m.turn,
			direction: m.direction === -1 ? -1 : 1,
			drawn: isCard(m.drawn) ? m.drawn : null,
			winner: isSeat(m.winner) ? m.winner : null,
			forfeit: isSeat(m.forfeit) ? m.forfeit : null,
			last: parseAction(m.last),
			moves: m.moves,
			draws: m.draws
		}
	}

	const slot = coinSlot("Crazy Eights")
	const room = new GameRoom<Table>("crazyeights", parseView, (next, previous) => progress(previous, next))
	const online = $derived(settings.mode === "online")

	onDestroy(() => room.leave())

	const table = $derived<Table | null>(online ? room.view : tableOf(game, 0))
	const me = $derived(table?.you ?? 0)
	const players = $derived(table?.counts.length ?? 2)
	/** Everyone else, in the order play reaches them from you (clockwise). */
	const others = $derived(Array.from({ length: players - 1 }, (_, i) => (me + 1 + i) % players))
	const over = $derived(table?.winner != null)
	const cpuTurn = $derived(!online && !over && game.turn !== 0)
	const myTurn = $derived(Boolean(table && !over && table.turn === me && (!online || room.full) && !(settings.mode === "cpu" && slot.waiting)))
	const myPlays = $derived.by(() => {
		if (!table || !myTurn) return new Set<Card>()
		const s = { pile: [table.top], suit: table.suit }
		return new Set(table.drawn ? (fits(s, table.drawn) ? [table.drawn] : []) : table.hand.filter((c) => fits(s, c)))
	})
	/** An online game both players are in and someone has moved in: its options stay shut until it ends. */
	const inMatch = $derived(online && room.full && !over && (table?.moves ?? 0) > 0)

	const nameOf = (p: number) => {
		if (p === me) return "You"
		if (online) return room.opponent?.name ?? "Waiting…"
		return settings.cpus === 1 ? "CPU" : `CPU ${p}`
	}
	const tagOf = (p: number) => (online ? `${p + 1}P` : p === 0 ? "1P" : settings.cpus === 1 ? "CPU" : `CPU${p}`)
	const toneOf = (p: number) => TONES[p % TONES.length]!

	// ---------- tokens ----------

	// Against the CPUs: an entry fee by how many sit at the table, and a pot for going out first. Online
	// games are free; beating someone pays a flat bonus.
	const stakes = $derived(ECONOMY.crazyeights[settings.cpus])
	/** True once you've played or drawn this game; before that, changing the table refunds the fee. */
	let moved = false
	let onlineBonus = $state(0)

	const leaveCpuGame = (change?: Partial<Settings>) => {
		if (settings.mode !== "cpu") return
		const stakesChange = Boolean(change && ((change.mode && change.mode !== "cpu") || (change.cpus && change.cpus !== settings.cpus)))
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
		choosing = null
		if (change) {
			if (change.mode && change.mode !== "online") room.leave()
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		// Online, the room deals new games (swapping who starts) and both players see them.
		if (online && room.code) {
			room.send({ type: "reset", actions: settings.actions })
			return
		}
		const n = settings.cpus + 1
		starter = alternate ? (starter + 1) % n : 0
		game = newEights(n, settings.actions, starter)
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		newGame()
	})

	// ---------- playing ----------

	/** Scores what changed between two looks at the table: trophies, and the result once the game ends. */
	const progress = (before: Table | null, after: Table) => {
		const you = after.you
		const fresh = before !== null && after.moves > before.moves
		const last = after.last
		if (fresh && last?.kind === "play" && last.seat === you && last.effect === "draw2") unlockAchievement("crazyeights-pile-on")
		if (before === null || before.winner !== null || after.winner === null) return
		const won = after.winner === you
		if (settings.mode === "cpu") slot.settle(won ? stakes.prize : 0)
		if (!won) return
		if (online && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		unlockAchievement("win-crazyeights")
		if (after.forfeit !== null) return
		if (settings.mode === "cpu" && after.counts.length === 4) unlockAchievement("crazyeights-table")
		if (last?.kind === "play" && rankOf(last.card) === "8") unlockAchievement("crazyeights-wild-finish")
		if (after.draws[you] === 0) unlockAchievement("crazyeights-no-draw")
	}

	const apply = (result: Result) => {
		if (!result.ok) return
		const before = tableOf(game, 0)
		game = result.state
		progress(before, tableOf(game, 0))
	}

	/** An eight waiting for you to name its suit. */
	let choosing = $state<Card | null>(null)

	const playCard = (card: Card, suit?: Suit) => {
		if (!myTurn || !myPlays.has(card)) return
		if (rankOf(card) === "8" && !suit) {
			choosing = card
			return
		}
		choosing = null
		if (online) room.send(suit ? { type: "play", card, suit } : { type: "play", card })
		else {
			moved = true
			apply(play(game, 0, card, suit))
		}
	}

	const drawCard = () => {
		if (!myTurn || table?.drawn) return
		choosing = null
		if (online) room.send({ type: "draw" })
		else {
			moved = true
			apply(draw(game, 0))
		}
	}

	const keepCard = () => {
		if (!myTurn || !table?.drawn) return
		choosing = null
		if (online) room.send({ type: "pass" })
		else apply(pass(game, 0))
	}

	// The CPUs take their turns one at a time, with a pause so you can follow along.
	$effect(() => {
		if (!cpuTurn || slot.waiting) return
		const snapshot = game
		const id = setTimeout(
			() => {
				if (game !== snapshot) return
				const seat = snapshot.turn
				const choice = cpuChoice(snapshot, seat)
				apply(choice.kind === "play" ? play(snapshot, seat, choice.card, choice.suit) : choice.kind === "draw" ? draw(snapshot, seat) : pass(snapshot, seat))
			},
			// A card it has just drawn goes down a little quicker.
			snapshot.drawn ? CPU_DELAY_MS * 0.6 : CPU_DELAY_MS
		)
		return () => clearTimeout(id)
	})

	// ---------- input ----------

	let tableEl = $state<HTMLDivElement>()

	// Online, everyone sits at the bottom of their own screen, so the other player's pointer is turned upside
	// down: hovering over their hand shows over their cards at the top of yours.
	const onTablePointer = (e: PointerEvent) => {
		if (!online || over || !tableEl) return
		const at = pointerWithin(e, tableEl)
		if (at) room.aim(at.x, 1 - at.y)
	}

	const onKeydown = (e: KeyboardEvent) => {
		if (e.target instanceof HTMLInputElement || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
		const key = e.key.toLowerCase()
		if (choosing) {
			const suit = ({ s: "S", h: "H", d: "D", c: "C" } as const)[key as "s" | "h" | "d" | "c"]
			if (suit) playCard(choosing, suit)
			else if (key === "escape") choosing = null
			return
		}
		if (key === "d") drawCard()
		else if (key === "k") keepCard()
	}

	// ---------- words ----------

	const describe = (a: Action | null): string => {
		if (!a) return ""
		const who = nameOf(a.seat)
		if (a.kind === "pass") return `${who} kept the card`
		if (a.kind === "draw") {
			if (!a.count) return `${who} couldn't draw — the deck's empty`
			return a.played ? `${who} drew a card` : `${who} drew — no match`
		}
		const card = cardLabel(a.card)
		if (rankOf(a.card) === "8") return `${who} played ${card} — ${SUIT_NAME[a.suit].toLowerCase()} now`
		const target = a.target !== null ? nameOf(a.target) : ""
		if (a.effect === "draw2") return `${who} played ${card} — ${target} ${target === "You" ? "draw" : "draws"} two`
		if (a.effect === "skip") return `${who} played ${card} — ${target === "You" ? "you miss" : `${target} misses`} a turn`
		if (a.effect === "reverse") return a.target !== null ? `${who} played ${card} — ${target === "You" ? "you miss" : `${target} misses`} a turn` : `${who} played ${card} — play turns around`
		return `${who} played ${card}`
	}

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		if (!table) return ""
		if (table.forfeit !== null) return table.forfeit === me ? "You forfeited" : `${nameOf(table.forfeit)} forfeited`
		if (table.winner !== null) return table.winner === me ? "Out of cards — you win!" : `${nameOf(table.winner)} went out`
		if (table.turn !== me) return cpuTurn ? `${nameOf(table.turn)} is thinking…` : `${nameOf(table.turn)}'s turn`
		if (table.drawn) return myPlays.size ? `You drew ${cardLabel(table.drawn)} — play it or keep it` : `You drew ${cardLabel(table.drawn)}`
		if (choosing) return "Pick the suit to follow"
		return myPlays.size ? `Your turn — match ${SUIT_SYMBOL[table.suit]} or ${rankOf(table.top)}` : "No match — draw a card"
	})

	const result = $derived.by(() => {
		if (!table || table.winner === null) return null
		const won = table.winner === me
		const line =
			table.forfeit !== null
				? table.forfeit === me
					? "You forfeited."
					: `${nameOf(table.forfeit)} forfeited.`
				: won
					? "First to go out!"
					: `You had ${table.hand.length} card${table.hand.length === 1 ? "" : "s"} left.`
		return { title: won ? "You win" : `${nameOf(table.winner)} wins`, tone: toneOf(table.winner), line }
	})

	const effectBadge = (p: number) => {
		const a = table?.last
		if (!a || a.kind !== "play" || a.target !== p) return null
		return a.effect === "draw2" ? "+2" : "Skip"
	}

	const debug = debugFlag("crazyeights")
	/** Leaves you one card that fits, to try going out. */
	const debugOneCard = () => {
		if (online) return
		const s = { ...game, hands: game.hands.map((h) => h.slice()) }
		const fit = s.hands[0]!.find((c) => fits(s, c) && rankOf(c) !== "8") ?? s.hands[0]!.find((c) => fits(s, c))
		s.hands[0] = fit ? [fit] : s.hands[0]!.slice(0, 1)
		game = s
	}
	const debugEight = () => {
		if (online) return
		const s = { ...game, hands: game.hands.map((h) => h.slice()) }
		const eight = SUITS.map((x) => `8${x}`).find((c) => !s.hands.some((h) => h.includes(c)) && c !== s.pile.at(-1))
		if (!eight) return
		s.deck = s.deck.filter((c) => c !== eight)
		s.pile = s.pile.filter((c) => c !== eight)
		s.hands[0] = [eight, ...s.hands[0]!]
		game = s
	}
</script>

<svelte:window onkeydown={onKeydown} />

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `turn: ${table ? nameOf(table.turn) : "-"}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.cpus}` : "online"],
			["actions", settings.actions ? "on" : "off"],
			["deck", table?.deckCount ?? 0],
			["moves", table?.moves ?? 0],
			["starter", starter],
			["room", online ? room.code || "-" : "-"]
		]}
		onReset={() => newGame()}
	>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugOneCard}>One card left</button>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugEight}>Give me an eight</button>
	</DebugPanel>
{/if}

<main class="min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Match & shed"}</p>
		<h1 class="arc-title tone-lime mt-4 text-2xl min-[400px]:text-3xl sm:text-5xl">Crazy Eights</h1>
	</header>

	<p class="mx-auto mb-4 grid h-[2lh] max-w-xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
		<span class="line-clamp-2">&gt; {status}</span>
	</p>

	<div class="arc-panel tone-lime relative mx-auto w-full max-w-3xl p-3 sm:p-5">
		<div bind:this={tableEl} class="relative flex flex-col gap-4 sm:gap-6" role="group" aria-label="Table" onpointermove={onTablePointer} onpointerleave={() => room.unaim()}>
			<!-- Everyone else, in turn order. -->
			<div class="flex flex-wrap items-start justify-center gap-3 sm:gap-6">
				{#each others as p (p)}
					{@const count = table?.counts[p] ?? 0}
					{@const active = !over && table?.turn === p && (!online || room.full)}
					{@const badge = effectBadge(p)}
					<div class={`relative flex min-w-24 flex-col items-center gap-1.5 ${toneOf(p)} ${over && table?.winner !== p ? "opacity-60" : ""}`} data-seat={p}>
						<span class="flex items-center gap-1.5">
							<span class="font-pixel-label text-[0.5rem] text-(--tone)">{tagOf(p)}</span>
							<span class="max-w-28 truncate text-xl leading-none text-phosphor">{nameOf(p)}</span>
						</span>
						<div class={`relative flex h-[4.25rem] items-center justify-center px-1 sm:h-20 ${active ? "turnGlow" : ""}`}>
							{#each { length: Math.min(count, 8) }, i (i)}
								<div class={i ? "-ml-9 sm:-ml-11" : ""}><PlayingCard card={null} size="sm" flip={false} /></div>
							{/each}
							{#if !count}
								<div class="h-[4.25rem] w-12 border-2 border-dashed border-line sm:h-20 sm:w-14"></div>
							{/if}
							{#if badge && table}
								{#key table.moves}
									<span class="arc-chip animate-pop-in absolute -top-2 -right-2 z-10" data-effect>{badge}</span>
								{/key}
							{/if}
						</div>
						<span class="font-pixel text-[0.625rem] text-phosphor tabular-nums" data-count={count}>{count} card{count === 1 ? "" : "s"}</span>
						<span class={`arc-chip ${active ? "animate-blink" : "opacity-0"}`} aria-hidden={!active}>▶ Turn</span>
					</div>
				{/each}
			</div>

			<!-- The deck and the pile. -->
			<div class="flex items-center justify-center gap-5 sm:gap-8">
				<div class="flex flex-col items-center gap-1.5">
					<button
						type="button"
						class={`relative outline-none focus-visible:ring-2 focus-visible:ring-neon-yellow disabled:cursor-default ${myTurn && !table?.drawn ? "drawGlow" : ""}`}
						onclick={drawCard}
						disabled={!myTurn || Boolean(table?.drawn)}
						aria-label={`Draw a card (${table?.deckCount ?? 0} left)`}
						data-draw
					>
						{#if (table?.deckCount ?? 0) > 0}
							<PlayingCard card={null} flip={false} />
						{:else}
							<div class="h-20 w-14 border-2 border-dashed border-line sm:h-24 sm:w-17"></div>
						{/if}
					</button>
					<span class="font-pixel text-[0.55rem] text-dim tabular-nums">Deck {table?.deckCount ?? 0}</span>
				</div>

				<div class="flex flex-col items-center gap-1.5">
					<div class="relative">
						{#if table}
							{#key table.top + table.moves}
								<div data-pile={table.top}><PlayingCard card={table.top} size="lg" /></div>
							{/key}
						{/if}
						{#if table && rankOf(table.top) === "8"}
							<!-- After an eight, the suit it named. -->
							<span
								class={`arc-chip animate-pop-in absolute -top-3 -right-4 z-10 text-2xl leading-none ${table.suit === "H" || table.suit === "D" ? "text-[#e0234e]" : ""}`}
								title={`${SUIT_NAME[table.suit]} to follow`}
								data-suit-called={table.suit}>{SUIT_SYMBOL[table.suit]}</span
							>
						{/if}
					</div>
					<span class="font-pixel text-[0.55rem] text-dim">
						{#if table && players > 2}{table.direction === 1 ? "↻ clockwise" : "↺ reversed"}{:else}Pile{/if}
					</span>
				</div>
			</div>

			<p class="h-[1lh] truncate text-center text-xl leading-tight text-dim" data-last>{describe(table?.last ?? null)}</p>

			<!-- Your hand. -->
			<div class={`flex flex-col items-center gap-2 ${toneOf(me)}`}>
				<div class="flex items-center gap-2">
					<span class="font-pixel-label text-[0.5rem] text-(--tone)">{tagOf(me)}</span>
					<span class="text-xl leading-none text-phosphor">You · {table?.hand.length ?? 0} card{table?.hand.length === 1 ? "" : "s"}</span>
					{#if myTurn}<span class="arc-chip animate-blink">▶ Turn</span>{/if}
				</div>
				<div class="flex min-h-24 flex-wrap justify-center gap-y-3 pt-3 pl-6 sm:min-h-28 sm:pl-8" role="group" aria-label="Your hand">
					{#each table?.hand ?? [] as card (card)}
						{@const ok = myPlays.has(card)}
						<div class="-ml-6 sm:-ml-8" animate:flipAnimate={{ duration: 220 }} in:fly={{ y: -60, duration: 260 }}>
							<button
								type="button"
								class={`block outline-none transition-transform focus-visible:-translate-y-3 ${ok ? "-translate-y-2 hover:-translate-y-4" : myTurn ? "brightness-[0.55]" : ""} ${table?.drawn === card ? "drawnCard" : ""}`}
								onclick={() => playCard(card)}
								disabled={!ok}
								aria-label={`${cardLabel(card)}${ok ? ", playable" : ""}`}
								data-hand-card={card}
								data-playable={ok}
							>
								<PlayingCard {card} flip={false} class={ok ? "ring-4 ring-(--tone)" : ""} />
							</button>
						</div>
					{/each}
				</div>
				{#if table?.drawn && myTurn}
					<button type="button" class="arc-btn tone-cyan" onclick={keepCard} data-pass>Keep it · pass</button>
				{/if}
			</div>

			{#if online && room.peerCursor && !over}
				<PeerCursor x={room.peerCursor.x} y={room.peerCursor.y} name={room.peerCursor.name} tag={tagOf(1 - me)} tone={toneOf(1 - me)} />
			{/if}
		</div>

		{#if choosing}
			<div class="absolute inset-0 z-30 grid place-items-center p-4">
				<button type="button" class="absolute inset-0 bg-ink/60" aria-label="Cancel" onclick={() => (choosing = null)}></button>
				<div class="arc-panel tone-lime animate-pop-in relative p-5 text-center" role="dialog" aria-label="Name a suit">
					<h2 class="arc-title text-lg text-(--tone)">Name a suit</h2>
					<div class="mt-4 grid grid-cols-4 gap-2">
						{#each SUITS as suit (suit)}
							<button
								type="button"
								class={`arc-btn h-16 w-14 text-4xl leading-none ${suit === "H" || suit === "D" ? "tone-pink" : "tone-cyan"}`}
								onclick={() => choosing && playCard(choosing, suit)}
								aria-label={SUIT_NAME[suit]}
								data-suit={suit}>{SUIT_SYMBOL[suit]}</button
							>
						{/each}
					</div>
					<p class="mt-3 text-lg leading-none text-dim">or press S, H, D, C</p>
				</div>
			</div>
		{/if}

		{#if settings.mode === "cpu"}
			<CoinGate {slot} fee={stakes.fee} prize={`Go out first to win ${stakes.prize}`} tone="tone-lime" />
		{/if}

		{#if result}
			<div class="result absolute inset-0 z-30 grid place-items-center p-4">
				<div class="absolute inset-0 bg-ink/60"></div>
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
	</div>

	<section class="arc-panel tone-lime mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online game is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
					<button
						type="button"
						class={`arc-btn ${!online ? "tone-lime" : "arc-btn-ghost tone-lime"}`}
						aria-pressed={!online}
						onclick={() => online && newGame({ mode: "cpu" })}
					>
						<Cpu size={14} strokeWidth={2.5} /> vs CPU
					</button>
					<button
						type="button"
						class={`arc-btn ${online ? "tone-lime" : "arc-btn-ghost tone-lime"}`}
						aria-pressed={online}
						onclick={() => !online && newGame({ mode: "online" })}
					>
						<Globe size={14} strokeWidth={2.5} /> Online
					</button>
				</div>

				{#if !online}
					<div class="flex gap-2" role="group" aria-label="How many CPUs">
						{#each [1, 2, 3] as const as n (n)}
							<button
								type="button"
								class={`arc-btn px-3 ${settings.cpus === n ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
								aria-pressed={settings.cpus === n}
								onclick={() => settings.cpus !== n && newGame({ cpus: n })}
							>
								{n} CPU{n === 1 ? "" : "s"}
							</button>
						{/each}
					</div>
				{/if}

				<button
					type="button"
					class={`arc-btn px-3 ${settings.actions ? "tone-orange" : "arc-btn-ghost tone-orange"}`}
					aria-pressed={settings.actions}
					onclick={() => newGame({ actions: !settings.actions })}
					title="2s, jacks and queens do more"
				>
					<Zap size={14} strokeWidth={2.5} /> Action cards
				</button>

				<button type="button" class="arc-btn tone-cyan" onclick={() => newGame()} disabled={online && !room.code}>
					<RotateCcw size={14} strokeWidth={2.5} /> New game
				</button>
			</div>
		</fieldset>
		<p class="text-center text-lg leading-tight text-dim">
			Match the suit or rank · 8s are wild, you pick the suit{#if settings.actions}<br />2: next player draws two and misses a go · J: skip · Q: reverse{/if}
		</p>

		{#if online}
			<RoomPanel {room} {inMatch} onCreated={() => room.send({ type: "reset", actions: settings.actions })} />
		{/if}
	</section>

	<p class="font-pixel-label mx-auto mt-6 max-w-xl text-center text-[0.5rem] leading-loose text-faint">
		Click a card to play it · D to draw · K to keep a drawn card · first to go out wins
	</p>
</main>

<style>
	/* The player to move: their cards glow. */
	.turnGlow {
		filter: drop-shadow(0 0 6px var(--tone));
	}

	/* The deck, when drawing is what's left to do. */
	.drawGlow {
		animation: drawPulse 1s ease-in-out infinite alternate;
	}

	@keyframes drawPulse {
		from {
			filter: drop-shadow(0 0 0 var(--color-neon-yellow));
		}
		to {
			filter: drop-shadow(0 0 8px var(--color-neon-yellow));
		}
	}

	/* The card you just drew, waiting for play or keep. */
	.drawnCard {
		animation: drawnGlow 700ms ease-in-out infinite alternate;
	}

	@keyframes drawnGlow {
		from {
			filter: drop-shadow(0 0 0 var(--color-neon-yellow));
		}
		to {
			filter: drop-shadow(0 0 10px var(--color-neon-yellow));
		}
	}

	.result {
		animation: resultIn 0s linear 700ms both;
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
		.drawGlow,
		.drawnCard,
		.result {
			animation: none;
		}
	}
</style>
