<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, FastForward, Globe, RotateCcw } from "@lucide/svelte"
	import { flip, forfeitWar, newWar, other, total, type Battle, type Mode, type Player, type WarState } from "./lib/game"
	import { cardLabel, isCard, rankValue, type Card } from "#lib/cards.ts"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { DebugPanel, PlayingCard, RoomPanel, Token } from "../components"
	import { ECONOMY } from "#lib/economy.ts"
	import { earn } from "#lib/wallet.ts"

	type Opponent = "cpu" | "online"
	type Settings = { opponent: Opponent; length: Mode; auto: boolean }
	type Pair<T> = [T, T]

	const SETTINGS_KEY = STORAGE_KEYS.games.war.settings
	/** Time between flips with auto on, long enough to watch a war play out. */
	const AUTO_MS = 1100

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		opponent: raw?.opponent === "online" ? "online" : "cpu",
		length: raw?.length === "classic" ? "classic" : "quick",
		auto: raw?.auto === true
	})

	let settings = $state<Settings>({ opponent: "cpu", length: "quick", auto: false })
	/** The game against the CPU, played here. */
	let game = $state.raw<WarState>(newWar("quick"))
	/** Bumped for every battle, so its cards deal and flip in afresh. */
	let battleId = $state(0)
	/** The fewest cards this player has held this game, for the comeback trophy. */
	let lowest = $state(26)

	// ---------- online ----------

	type OnlineView = {
		you: Player
		mode: Mode
		hand: Pair<number>
		won: Pair<number>
		flipped: Pair<boolean>
		battles: number
		last: Battle | null
		winner: Player | "draw" | null
		forfeit: Player | null
	}

	const asPlayer = (v: unknown): Player | null => (v === 0 || v === 1 ? v : null)
	const numPair = (v: unknown): Pair<number> | null =>
		Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? [v[0], v[1]] : null
	const cardsPair = (v: unknown): Pair<Card[]> | null =>
		Array.isArray(v) && v.length === 2 && v.every((side) => Array.isArray(side) && side.every(isCard)) ? [v[0], v[1]] : null

	const parseBattle = (v: unknown): Battle | null => {
		if (!isRecord(v)) return null
		const up = cardsPair(v.up)
		const down = numPair(v.down)
		if (!up || !down) return null
		return { up, down, winner: asPlayer(v.winner), wars: Number(v.wars) || 0, pot: Number(v.pot) || 0 }
	}

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asPlayer(m.you)
		const hand = numPair(m.hand)
		const won = numPair(m.won)
		if (you === null || !hand || !won || (m.mode !== "quick" && m.mode !== "classic")) return null
		const f = Array.isArray(m.flipped) ? m.flipped : []
		return {
			you,
			mode: m.mode,
			hand,
			won,
			flipped: [f[0] === true, f[1] === true],
			battles: Number(m.battles) || 0,
			last: parseBattle(m.last),
			winner: m.winner === "draw" ? "draw" : asPlayer(m.winner),
			forfeit: asPlayer(m.forfeit)
		}
	}

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		if (!previous || next.battles !== previous.battles) {
			if (next.battles === 0) lowest = 26
			else if (previous) afterBattle(next.last, next.you, next.hand[next.you] + next.won[next.you])
			battleId++
		}
		if (next.winner !== null && (!previous || previous.winner === null)) finish(next.winner, next.you, next.mode, next.won)
	}

	const room = new GameRoom<OnlineView>("war", parseView, onView)
	const online = $derived(settings.opponent === "online")

	onDestroy(() => room.leave())

	// ---------- what the screen shows, from either game ----------

	const me = $derived<Player>(online ? (room.view?.you ?? 0) : 0)
	const them = $derived(other(me))
	const view = $derived.by(() => {
		if (online) {
			const v = room.view
			return v
				? { mode: v.mode, hand: v.hand, won: v.won, flipped: v.flipped, battles: v.battles, last: v.last, winner: v.winner, forfeit: v.forfeit }
				: null
		}
		const g = game
		return {
			mode: g.mode,
			hand: [g.hands[0].length, g.hands[1].length] as Pair<number>,
			won: [g.won[0].length, g.won[1].length] as Pair<number>,
			flipped: g.flipped,
			battles: g.battles,
			last: g.last,
			winner: g.winner,
			forfeit: g.forfeit
		}
	})
	const held = (p: Player) => (view ? view.hand[p] + view.won[p] : 0)
	const over = $derived(view?.winner != null)
	const ready = $derived(!online || room.full)
	const canFlip = $derived(Boolean(view) && ready && !over && !view!.flipped[me])
	/** An online game both players are in and someone has flipped in: its options stay shut until it ends. */
	const inMatch = $derived(online && room.full && !over && (view?.battles ?? 0) > 0)

	const nameOf = (p: Player) => (p === me ? "You" : online ? (room.opponent?.name ?? "Waiting…") : "CPU")
	const toneOf = (p: Player) => (p === me ? "tone-orange" : "tone-cyan")

	// ---------- playing ----------

	/** Trophies for a battle this player just won. */
	const afterBattle = (b: Battle | null, as: Player, mine: number) => {
		lowest = Math.min(lowest, mine)
		if (!b || b.winner !== as) return
		if (b.wars >= 1) unlockAchievement("war-war")
		if (b.wars >= 2) unlockAchievement("war-double")
	}

	let onlineBonus = $state(0)
	const finish = (winner: Player | "draw", as: Player, mode: Mode, won: Pair<number>) => {
		if (winner !== as) return
		unlockAchievement("win-war")
		if (online && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (mode === "quick" && won[as] - won[other(as)] >= 20) unlockAchievement("war-sweep")
		if (mode === "classic" && lowest <= 5) unlockAchievement("war-comeback")
	}

	const doFlip = () => {
		if (!canFlip) return
		if (online) {
			room.send({ type: "flip" })
			return
		}
		// The CPU flips the moment you do.
		const next = flip(flip(game, 0) ?? game, 1)
		if (!next) return
		game = next
		battleId++
		afterBattle(next.last, 0, total(next, 0))
		if (next.winner !== null) finish(next.winner, 0, next.mode, [next.won[0].length, next.won[1].length])
	}

	const newGame = (change?: Partial<Settings>) => {
		onlineBonus = 0
		lowest = 26
		if (change) {
			if (change.opponent === "cpu") room.leave()
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		if (online) {
			if (room.code) room.send({ type: "reset", mode: settings.length })
			return
		}
		game = newWar(settings.length)
		battleId++
	}

	const setAuto = (auto: boolean) => {
		settings = { ...settings, auto }
		writeJsonStorage(SETTINGS_KEY, settings)
	}

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		game = newWar(settings.length)
	})

	// Auto flip: flips for you after each battle has had a moment on screen.
	$effect(() => {
		if (!settings.auto || !canFlip) return
		void battleId
		const id = setTimeout(doFlip, AUTO_MS)
		return () => clearTimeout(id)
	})

	const onKeydown = (e: KeyboardEvent) => {
		if (e.target instanceof HTMLInputElement || e.repeat) return
		if (e.key === " " || e.key === "Enter" || e.key === "f" || e.key === "F") {
			if (e.target instanceof HTMLButtonElement && e.key !== "f" && e.key !== "F") return
			e.preventDefault()
			doFlip()
		}
	}

	// ---------- words ----------

	const status = $derived.by(() => {
		if (online && !room.code) return "Create or join a room"
		if (online && !room.full) return "Waiting for opponent…"
		const v = view
		if (!v) return "Joining…"
		if (v.forfeit !== null) return v.forfeit === me ? "You forfeited" : `${nameOf(v.forfeit)} forfeited`
		if (v.winner === "draw") return "Dead even. It's a draw"
		if (v.winner !== null) return v.winner === me ? "You win the war!" : `${nameOf(v.winner)} wins the war`
		const b = v.last
		if (online && v.flipped[me] && !v.flipped[them]) return `Waiting for ${nameOf(them)} to flip…`
		if (online && v.flipped[them] && !v.flipped[me]) return `${nameOf(them)} has flipped — your turn`
		if (!b) return "Flip your top card"
		const top: Pair<Card | undefined> = [b.up[0].at(-1), b.up[1].at(-1)]
		const war = b.wars ? (b.wars === 1 ? "War! " : `${b.wars}× war! `) : ""
		if (b.winner === null) return `${war}Out of cards — the pot goes back`
		const by = top[b.winner] && top[other(b.winner)] ? `${cardLabel(top[b.winner]!)} beats ${cardLabel(top[other(b.winner)]!)}` : "no answer"
		return `${war}${b.winner === me ? "You take" : `${nameOf(b.winner)} takes`} ${b.pot} — ${by}`
	})

	const result = $derived.by(() => {
		const v = view
		if (!v || v.winner === null) return null
		if (v.winner === "draw") return { title: "Draw", tone: "tone-violet", line: `${v.won[0]} cards each.` }
		const won = v.winner === me
		const line = v.forfeit !== null ? (v.forfeit === me ? "You forfeited." : `${nameOf(v.forfeit)} forfeited.`) : v.mode === "quick" ? `${v.won[me]} – ${v.won[them]} in won cards.` : won ? "You took every card." : "They took every card."
		return { title: won ? "You win" : `${nameOf(v.winner)} wins`, tone: won ? "tone-orange" : "tone-cyan", line }
	})

	/** The battle laid out for one player: face-up cards with face-down ones between. */
	const laid = (b: Battle | null, p: Player) => {
		if (!b) return []
		const out: Array<{ card: Card | null; delay: number }> = []
		const perWar = b.wars ? b.down[p] / b.wars : 0
		b.up[p].forEach((card, i) => {
			if (i > 0) for (let k = 0; k < Math.round(perWar); k++) out.push({ card: null, delay: i * 520 - 200 })
			out.push({ card, delay: i * 520 })
		})
		return out
	}

	const higher = (b: Battle | null, p: Player) => {
		const a = b?.up[p].at(-1)
		const z = b?.up[other(p)].at(-1)
		return Boolean(a && z && rankValue(a) > rankValue(z))
	}

	const debug = debugFlag("war")
	const debugForfeit = () => {
		if (!online) game = forfeitWar(game, 1) ?? game
	}
</script>

<svelte:window onkeydown={onKeydown} />

{#if debug.on}
	<DebugPanel
		status={over ? "over" : `battle ${view?.battles ?? 0}`}
		rows={[
			["mode", `${settings.opponent} · ${settings.length}`],
			["you hold", held(me)],
			["they hold", held(them)],
			["lowest", lowest],
			["room", online ? room.code || "-" : "-"]
		]}
		onReset={() => newGame()}
	>
		<button type="button" class="arc-btn tone-yellow mt-2 w-full" onclick={debugForfeit}>CPU forfeits</button>
	</DebugPanel>
{/if}

<main class="min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Flip & battle"}</p>
		<h1 class="arc-title tone-orange mt-4 text-3xl sm:text-5xl">War</h1>
	</header>

	<p class="mx-auto mb-4 grid h-[2lh] max-w-xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
		<span class="line-clamp-2">&gt; {status}</span>
	</p>

	{#snippet side(p: Player)}
		{@const v = view}
		<div class={`flex flex-col items-center gap-2 ${toneOf(p)}`} data-side={p === me ? "you" : "them"}>
			<span class="font-pixel-label text-[0.55rem] text-(--tone)">{nameOf(p)}</span>
			<div class="relative">
				{#if v && v.hand[p] > 0}
					<!-- The deck: a few backs stacked, thinner as it runs down. -->
					{#each { length: Math.min(4, Math.ceil(v.hand[p] / 7)) }, i (i)}
						<div class={i ? "absolute top-0 left-0" : ""} style={i ? `transform: translate(${i * 2}px, ${-i * 3}px);` : undefined}>
							<PlayingCard card={null} size="sm" />
						</div>
					{/each}
				{:else}
					<div class="h-[4.25rem] w-12 border-2 border-dashed border-line sm:h-20 sm:w-14"></div>
				{/if}
				{#if v?.flipped[p] && !over}
					<span class="arc-chip animate-pop-in absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">Ready</span>
				{/if}
			</div>
			<span class="font-pixel text-[0.625rem] text-phosphor tabular-nums" data-held={held(p)}>{held(p)} cards</span>
			{#if v?.mode === "quick"}
				<span class="text-lg leading-none text-dim">won pile {v.won[p]}</span>
			{/if}
		</div>
	{/snippet}

	<div class="arc-panel tone-orange relative mx-auto w-full max-w-2xl p-4 sm:p-6">
		<div class="grid grid-cols-[auto_1fr_auto] items-center gap-3 sm:gap-6">
			{@render side(me)}

			<!-- The battle: your cards on top, theirs below, each war's face-down cards tucked between. -->
			<div class="flex min-h-[11.5rem] flex-col items-center justify-center gap-3 sm:min-h-[13.5rem]">
				{#key battleId}
					{#each [me, them] as p (p)}
						{@const cards = laid(view?.last ?? null, p)}
						<div class={`flex min-h-[4.25rem] items-center justify-center sm:min-h-20 ${toneOf(p)}`} data-battle={p === me ? "you" : "them"}>
							{#each cards as item, i (i)}
								<div class={i ? "-ml-8 sm:-ml-10" : ""}>
									{#if item.card}
										<PlayingCard card={item.card} size="sm" delay={Math.max(0, item.delay)} class={i === cards.length - 1 && higher(view?.last ?? null, p) ? "ring-4 ring-(--tone)" : ""} />
									{:else}
										<div class="downIn" style={`animation-delay:${Math.max(0, item.delay)}ms;`}><PlayingCard card={null} size="sm" /></div>
									{/if}
								</div>
							{/each}
						</div>
					{/each}
				{/key}
			</div>

			{@render side(them)}
		</div>

		<div class="mt-5 flex flex-wrap items-center justify-center gap-3">
			<button type="button" class="arc-btn tone-yellow px-6 text-base" onclick={doFlip} disabled={!canFlip} data-flip>Flip</button>
			<button
				type="button"
				class={`arc-btn px-3 ${settings.auto ? "tone-cyan" : "arc-btn-ghost tone-cyan"}`}
				aria-pressed={settings.auto}
				onclick={() => setAuto(!settings.auto)}
				title="Flip for me"
			>
				<FastForward size={14} strokeWidth={2.5} /> Auto
			</button>
		</div>

		{#if result}
			<div class="absolute inset-0 z-30 grid place-items-center p-4">
				<div class="absolute inset-0 bg-ink/65"></div>
				<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${result.tone}`}>
					<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">{result.title}</h2>
					<p class="mt-3 text-2xl leading-tight text-dim">{result.line}</p>
					{#if onlineBonus}
						<p class="mt-3 flex items-center justify-center gap-1.5 text-xl leading-none text-neon-lime">
							<Token size={14} class="fill-current" /> +{onlineBonus} tokens
						</p>
					{/if}
					<button type="button" class="arc-btn tone-yellow mt-5" onclick={() => newGame()}>Play Again</button>
				</div>
			</div>
		{/if}
	</div>

	<section class="arc-panel tone-orange mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online game is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
					<button
						type="button"
						class={`arc-btn ${!online ? "tone-orange" : "arc-btn-ghost tone-orange"}`}
						aria-pressed={!online}
						onclick={() => online && newGame({ opponent: "cpu" })}
					>
						<Cpu size={14} strokeWidth={2.5} /> vs CPU
					</button>
					<button
						type="button"
						class={`arc-btn ${online ? "tone-orange" : "arc-btn-ghost tone-orange"}`}
						aria-pressed={online}
						onclick={() => !online && newGame({ opponent: "online" })}
					>
						<Globe size={14} strokeWidth={2.5} /> Online
					</button>
				</div>
				<div class="flex gap-2" role="group" aria-label="Game length">
					{#each [["quick", "Quick"], ["classic", "Classic"]] as const as [length, label] (length)}
						{@const shown = online && room.view ? room.view.mode : settings.length}
						<button
							type="button"
							class={`arc-btn px-3 ${shown === length ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
							aria-pressed={shown === length}
							onclick={() => shown !== length && newGame({ length })}
						>
							{label}
						</button>
					{/each}
				</div>
				<button type="button" class="arc-btn tone-cyan" onclick={() => newGame()} disabled={online && !room.code}>
					<RotateCcw size={14} strokeWidth={2.5} /> New game
				</button>
			</div>
		</fieldset>
		<p class="text-center text-lg leading-tight text-dim">
			{settings.length === "quick" ? "Quick: one pass through the deck — most cards won wins." : "Classic: won cards go back in — take all 52 to win."}
			{#if !online}War is pure luck, so it's free to play. Beat someone online for a bonus.{/if}
		</p>

		{#if online}
			<RoomPanel {room} {inMatch} onCreated={() => room.send({ type: "reset", mode: settings.length })} />
		{/if}
	</section>

	<p class="font-pixel-label mx-auto mt-6 max-w-xl text-center text-[0.5rem] leading-loose text-faint">Space or F to flip · ace high · ties go to war</p>
</main>

<style>
	/* A war's face-down cards slide in before the next card flips. */
	.downIn {
		animation: downIn 260ms ease-out both;
	}

	@keyframes downIn {
		from {
			opacity: 0;
			transform: translateY(-10px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.downIn {
			animation: none;
		}
	}
</style>
