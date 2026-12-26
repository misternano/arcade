<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { FastForward, Flag, Trash2 } from "@lucide/svelte"
	import LaneMap from "./components/LaneMap.svelte"
	import RaceCanvas from "./components/RaceCanvas.svelte"
	import { createFlatRace } from "./lib/flatRace"
	import { DISTANCE, betReturn, form, formatOdds, newCard, run, type Bet, type BetKind, type Card, type Trace } from "./lib/race"
	import type { RaceView } from "./lib/raceScene"
	import { DebugPanel, GameFrame, StakePicker, Stats, Token } from "../components"
	import { tokens, earn, spend, topUpIfLow } from "#lib/wallet.ts"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"

	type Phase = "betting" | "racing" | "results"

	let card = $state<Card | null>(null)
	/** The race as it will run: decided by the card's seed, worked out up front. */
	let trace = $state<Trace | null>(null)
	let phase = $state<Phase>("betting")
	let raceNo = $state(1)
	const flat = createFlatRace()
	/** What plays the race: the 3D track once it has loaded, the lane map alone until then. */
	let view: RaceView = flat
	let noView = $state(false)

	let bets = $state<Bet[]>([])
	let betId = 0
	let pick = $state<{ horse: number; kind: BetKind } | null>(null)
	let amount = $state(10)

	/** Live order while the race runs (horse ids, leader first) and the race clock. */
	let standings = $state<number[]>([])
	let clock = $state(0)
	/** How far each horse has run, by horse id: afresh every frame of the race. */
	let spots = $state.raw<number[]>([])
	/** The horses over the line, in order. */
	const home = $derived(trace && phase !== "betting" ? trace.order.filter((h) => trace!.times[h]! <= clock) : [])
	let returned = $state(0)
	let winStreak = 0

	let mounted = $state(false)
	let track = $state<HTMLElement>()

	const staked = $derived(bets.reduce((sum, b) => sum + b.amount, 0))
	const count = (tokens: number) => tokens.toLocaleString("en-US")
	const photo = $derived(trace ? trace.times[trace.order[1]!]! - trace.times[trace.order[0]!]! < 0.05 : false)

	const dealCard = () => {
		// A fresh card has nothing riding on it: the moment to top up a player who has run low.
		topUpIfLow()
		const next = newCard()
		card = next
		trace = run(next.horses, next.seed, true)
		standings = next.horses.map((h) => h.id)
		clock = 0
		spots = next.horses.map(() => 0)
		returned = 0
		bets = []
		pick = null
		phase = "betting"
		view.setField(next.horses)
	}

	onMount(() => {
		mounted = true
		dealCard()
		return flat.dispose
	})

	let running: RaceView | null = null
	const onViewReady = (v: RaceView | null) => {
		noView = !v
		if (!v) return
		view = v
		if (card) v.setField(card.horses)
	}

	const choose = (horse: number, kind: BetKind) => {
		if (phase !== "betting") return
		pick = { horse, kind }
	}

	const addBet = () => {
		if (!card || !pick || phase !== "betting") return
		const stake = Math.floor(amount)
		if (!(stake >= 1) || !spend(stake, "Horse Racing bet")) return
		const odds = card.odds[pick.horse]!
		bets = [...bets, { id: ++betId, horse: pick.horse, kind: pick.kind, amount: stake, odds: odds[pick.kind] }]
		amount = Math.min(amount, $tokens)
	}

	const removeBet = (id: number) => {
		if (phase !== "betting") return
		const bet = bets.find((b) => b.id === id)
		if (!bet) return
		earn(bet.amount, "Horse Racing refund")
		bets = bets.filter((b) => b.id !== id)
	}

	/** Pays out every bet against the finishing order, once. */
	let settled = false
	const settle = () => {
		if (settled || !trace) return
		settled = true
		const total = bets.reduce((sum, b) => sum + betReturn(b, trace!.order), 0)
		returned = total
		if (total > 0) earn(total, "Horse Racing")
		const won = bets.filter((b) => betReturn(b, trace!.order) > 0)
		if (won.length) {
			unlockAchievement("win-horseracing")
			if (won.some((b) => b.kind === "win" && b.odds >= 8)) unlockAchievement("horseracing-longshot")
			winStreak++
			if (winStreak >= 3) unlockAchievement("horseracing-hot-tip")
		} else if (bets.length) winStreak = 0
		if (photo) unlockAchievement("horseracing-photo")
	}

	const startRace = () => {
		if (!card || !trace || phase !== "betting") return
		if (staked >= 500) unlockAchievement("horseracing-high-roller")
		if (new Set(bets.map((b) => b.horse)).size >= 3) unlockAchievement("horseracing-spread")
		settled = false
		phase = "racing"
		// On a phone the button is a long way below the track.
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
		track?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" })
		running = view
		running.start(trace, photo ? trace.times[trace.order[0]!]! : null, {
			move: (positions) => (spots = positions),
			tick: (t, positions) => {
				clock = t
				// Those already home keep their finishing order; the rest go by how far they have come.
				const out = positions.map((_, h) => h).filter((h) => !home.includes(h))
				standings = [...home, ...out.sort((a, b) => positions[b]! - positions[a]!)]
			},
			done: finish
		})
	}

	function finish() {
		if (!trace) return
		standings = [...trace.order]
		spots = trace.order.map(() => DISTANCE)
		settle()
		phase = "results"
	}

	const nextRace = () => {
		raceNo++
		dealCard()
	}

	// Leaving mid-meeting: bets not yet run go back; a race already off is settled on its (fixed) result.
	onDestroy(() => {
		if (phase === "betting" && bets.length) for (const b of bets) earn(b.amount, "Horse Racing refund")
		else if (phase === "racing") settle()
	})

	const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`
	const nameOf = (id: number) => card?.horses[id]?.name ?? "?"

	const status = $derived.by(() => {
		if (phase === "racing") return "They're off!"
		if (phase === "results" && trace) return `${nameOf(trace.order[0]!)} wins`
		return pick ? `${nameOf(pick.horse)} to ${pick.kind}` : "Pick a horse"
	})

	/** What a horse's form is shown by. */
	const FORM = [
		{ key: "speed", short: "SPD", tone: "tone-cyan" },
		{ key: "stamina", short: "STA", tone: "tone-lime" },
		{ key: "finish", short: "FIN", tone: "tone-pink" }
	] as const

	/** Debug mode (localStorage `horseracing:debug` or `arcade:debug` = "1") shows how the race will finish. */
	const debug = debugFlag("horseracing")
	const debugRows = $derived.by((): [string, string][] => {
		if (!card || !trace) return []
		return [
			["race", `#${raceNo} · seed ${card.seed}`],
			["result", trace.order.map((id, i) => `${i + 1}. ${nameOf(id)}`).join("  ")],
			["photo", photo ? "yes" : "no"],
			...card.horses.map((h, i): [string, string] => [
				h.name,
				`p ${(card!.odds[i]!.pWin * 100).toFixed(0)}% · spd ${h.speed.toFixed(2)} sta ${h.stamina.toFixed(2)} kick ${h.kick.toFixed(2)}`
			])
		]
	})
</script>

{#if debug.on}
	<DebugPanel status={`phase: ${phase}`} rows={debugRows} />
{/if}

{#snippet silk(id: number, size: string)}
	<span class={`font-pixel grid shrink-0 place-items-center border-black text-ink ${size}`} style={`background:${hex(card!.horses[id]!.silk)}`}>{id + 1}</span>
{/snippet}

<GameFrame game="horseracing" kicker="Night meeting" wide flush>
	{#snippet top()}
		<Stats
			stats={[
				{ label: "Race", value: raceNo, icon: Flag },
				phase === "results" && bets.length
					? { label: "Won", value: count(returned), tone: returned ? "tone-lime" : "tone-red", icon: Token }
					: { label: "Staked", value: count(staked), icon: Token }
			]}
			{status}
		/>
	{/snippet}

	<div class="meeting">
		<div bind:this={track} class="scroll-mt-24">
			<div class="track relative overflow-hidden">
				{#if mounted}
					<RaceCanvas class="absolute inset-0" onReady={onViewReady} />
				{/if}
				{#if noView}
					<div class="absolute inset-0 grid place-items-center p-4 text-center text-xl text-dim">The 3D track needs WebGL. Follow the race below.</div>
				{/if}

				{#if phase !== "betting" && card}
					<ol class="pointer-events-none absolute top-2 left-2 flex flex-col gap-0.5 max-sm:items-start" aria-label="Standings">
						{#each standings.slice(0, phase === "results" ? 6 : 3) as id, i (id)}
							<li class="flex items-center gap-1.5 border-2 border-black bg-ink/85 px-1.5 py-0.5 text-base leading-none text-phosphor" data-standing={i}>
								<span class="font-pixel text-[0.5rem] text-neon-yellow">{i + 1}</span>
								{@render silk(id, "size-4 border text-[0.5rem]")}
								<span class="max-sm:sr-only">{nameOf(id)}</span>
							</li>
						{/each}
					</ol>
				{/if}

				{#if phase === "racing"}
					<span class="arc-chip tone-cyan pointer-events-none absolute top-2 right-2 tabular-nums">{clock.toFixed(1)}s</span>
				{/if}

				{#if phase === "results" && trace}
					<div class="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 bg-gradient-to-t from-ink/95 to-transparent p-3 pt-10 text-center">
						{#if photo}<span class="arc-chip tone-pink animate-blink">Photo finish</span>{/if}
						<p class="arc-title text-lg text-neon-yellow sm:text-2xl" data-winner>{nameOf(trace.order[0]!)} wins</p>
						{#if bets.length}
							<p class={`flex items-center gap-1.5 text-xl leading-none ${returned ? "text-neon-lime" : "text-neon-red"}`} data-returned={returned}>
								<Token size={14} class="fill-current" />
								{returned ? `+${count(returned)}` : `−${count(staked)}`} tokens
							</p>
						{/if}
					</div>
				{/if}
			</div>
			{#if card}<LaneMap horses={card.horses} {spots} {home} />{/if}
		</div>

		<section class="side" aria-label="Race card">
			{#if card}
				<div class="runner font-pixel text-center text-[0.5rem] text-dim" aria-hidden="true">
					<span></span>
					<span class="flex gap-2.5">
						{#each FORM as { short, tone } (short)}<span class={`w-9 text-left text-(--tone) ${tone}`}>{short}</span>{/each}
					</span>
					<span>WIN</span>
					<span>PLACE</span>
				</div>
				<ul class="flex shrink-0 grow flex-col">
					{#each card.horses as horse, i (horse.id)}
						{@const f = form(horse)}
						<li class={`runner min-h-12 grow border-t-2 border-line/60 ${phase === "results" && trace?.order[0] === horse.id ? "bg-neon-yellow/15" : ""}`} data-horse={horse.id}>
							{@render silk(horse.id, "size-7 border-2 text-[0.6rem]")}
							<div class="min-w-0">
								<p class="truncate text-lg leading-tight text-phosphor @min-[24rem]:text-xl">{horse.name}</p>
								<div class="flex gap-2.5">
									{#each FORM as { key, tone } (key)}
										<span class={`flex w-9 gap-0.5 ${tone}`} role="img" aria-label={`${key} ${f[key]} of 5`}>
											{#each { length: 5 }, k (k)}<span class={`h-1.5 grow ${k < f[key] ? "bg-(--tone)" : "bg-line/70"}`}></span>{/each}
										</span>
									{/each}
								</div>
							</div>
							{#each ["win", "place"] as const as kind (kind)}
								{@const chosen = pick?.horse === horse.id && pick.kind === kind}
								<button
									type="button"
									class={`font-pixel h-8 border-2 text-[0.625rem] tabular-nums transition-colors
										${chosen ? "border-neon-yellow bg-neon-yellow text-ink" : "border-line bg-panel-2 text-neon-yellow enabled:hover:border-neon-yellow"}`}
									disabled={phase !== "betting"}
									aria-pressed={chosen}
									aria-label={`${horse.name} to ${kind}, ${formatOdds(card.odds[i]![kind])}`}
									onclick={() => choose(horse.id, kind)}
									data-odds={`${horse.id}-${kind}`}>{formatOdds(card.odds[i]![kind])}</button
								>
							{/each}
						</li>
					{/each}
				</ul>
				{#if bets.length}
					<ul class="flex min-h-0 flex-col gap-1.5 overflow-y-auto border-t-2 border-line p-2.5" aria-label="Your bets">
						{#each bets as bet (bet.id)}
							{@const back = phase === "results" && trace ? betReturn(bet, trace.order) : null}
							<li class="flex items-center gap-1.5 text-lg leading-tight" data-bet>
								{@render silk(bet.horse, "size-4 border text-[0.5rem]")}
								<span class="truncate text-phosphor">{nameOf(bet.horse)}</span>
								<span class="mr-auto text-base whitespace-nowrap text-dim">{bet.kind} {formatOdds(bet.odds)}</span>
								{#if back !== null}
									<span class={`tabular-nums ${back ? "text-neon-lime" : "text-neon-red"}`}>{back ? `+${count(back)}` : `−${count(bet.amount)}`}</span>
								{:else}
									<span class="text-neon-yellow tabular-nums">{count(bet.amount)}</span>
									{#if phase === "betting"}
										<button type="button" class="grid size-6 place-items-center text-dim hover:text-neon-red" aria-label="Remove bet" onclick={() => removeBet(bet.id)}>
											<Trash2 size={13} strokeWidth={2.5} />
										</button>
									{/if}
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</section>
	</div>

	{#snippet controls()}
		{#if phase === "betting"}
			<StakePicker bind:amount max={$tokens}>
				<button type="button" class="arc-btn h-10 grow px-2.5 py-0 sm:px-4" onclick={addBet} disabled={!pick || !(amount >= 1)}>Bet</button>
				<button type="button" class="arc-btn tone-lime h-10 grow px-2.5 py-0 sm:px-4" onclick={startRace} disabled={!card}><Flag size={13} strokeWidth={2.5} class="max-[400px]:hidden" /> Start race</button>
			</StakePicker>
		{:else if phase === "racing"}
			<button type="button" class="arc-btn arc-btn-ghost h-10 py-0" onclick={() => running?.skip()}><FastForward size={13} strokeWidth={2.5} /> Skip</button>
		{:else}
			<button type="button" class="arc-btn tone-yellow h-10 py-0" onclick={nextRace}>Next race</button>
		{/if}
	{/snippet}

	{#snippet rules()}
		<p>Bet on a horse to win (1st) or place (top 3). A bet that lands pays your stake times the odds.</p>
		<p>SPD: speed · STA: stamina · FIN: finishing kick</p>
	{/snippet}
</GameFrame>

<style>
	.meeting {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		width: 100%;
	}

	.track {
		aspect-ratio: 4 / 3;
	}

	.side {
		display: flex;
		flex-direction: column;
		border-top: 2px solid var(--color-line);
	}

	/* One horse of the card, and the headings over them. */
	.runner {
		display: grid;
		grid-template-columns: 1.75rem minmax(0, 1fr) 3.75rem 3.75rem;
		align-items: center;
		gap: 0.375rem;
		padding: 0.375rem 0.5rem;
	}

	@container (width >= 36rem) {
		.track {
			aspect-ratio: 16 / 9;
		}
	}

	/* The card beside the track, no taller than it: a long list of bets scrolls. */
	@container (width >= 52rem) {
		.meeting {
			grid-template-columns: minmax(0, 7fr) minmax(21rem, 4fr);
		}

		.track {
			width: 100%;
			max-height: max(15rem, var(--screen-h) - 7.5rem);
		}

		.side {
			height: 0;
			min-height: 100%;
			border-top: 0;
			border-left: 2px solid var(--color-line);
		}
	}
</style>
