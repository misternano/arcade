<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Flag, FastForward, Plus, Trash2 } from "@lucide/svelte"
	import LaneMap from "./components/LaneMap.svelte"
	import RaceCanvas from "./components/RaceCanvas.svelte"
	import { createFlatRace } from "./lib/flatRace"
	import { DISTANCE, betReturn, form, formatOdds, newCard, run, type Bet, type BetKind, type Card, type Trace } from "./lib/race"
	import type { RaceView } from "./lib/raceScene"
	import { Token, DebugPanel, HowToPlay } from "../components"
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
	let error = $state("")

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
		error = ""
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
		error = ""
	}

	const addBet = () => {
		if (!card || !pick || phase !== "betting") return
		const stake = Math.floor(amount)
		if (!(stake >= 1)) {
			error = "Stake at least 1 token"
			return
		}
		if (!spend(stake, "Horse Racing bet")) {
			error = "Not enough tokens"
			return
		}
		const odds = card.odds[pick.horse]!
		bets = [...bets, { id: ++betId, horse: pick.horse, kind: pick.kind, amount: stake, odds: pick.kind === "win" ? odds.win : odds.place }]
		error = ""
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

	const quick = (n: number | "half" | "max") => {
		const have = $tokens
		amount = Math.max(1, n === "max" ? have : n === "half" ? Math.floor(have / 2) : n)
	}

	const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`
	const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n)
	const nameOf = (id: number) => card?.horses[id]?.name ?? "?"
	const ordinal = (i: number) => ["1st", "2nd", "3rd", "4th", "5th", "6th"][i] ?? `${i + 1}th`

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

<main class="min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Night meeting</p>
		<h1 class="arc-title tone-yellow mt-4 text-2xl min-[400px]:text-3xl sm:text-5xl">Horse Racing</h1>
	</header>

	<div class="mx-auto flex w-full max-w-4xl flex-col gap-5">
		<!-- The track -->
		<div bind:this={track} class="arc-panel tone-yellow relative scroll-mt-24 p-2 sm:p-3">
			<div class="relative aspect-[16/9] w-full overflow-hidden border-2 border-black bg-ink max-sm:aspect-[4/3]">
				{#if mounted}
					<RaceCanvas class="absolute inset-0" onReady={onViewReady} />
				{/if}
				{#if noView}
					<div class="absolute inset-0 grid place-items-center p-4 text-center text-xl text-dim">The 3D track needs WebGL. Follow the race below.</div>
				{/if}

				<div class="pointer-events-none absolute top-2 left-2 flex flex-col gap-1">
					<span class="arc-chip tone-yellow">Race {raceNo}</span>
					{#if phase !== "betting" && card}
						<ol class="mt-1 flex flex-col gap-0.5 max-sm:items-start" aria-label="Standings">
							{#each standings.slice(0, phase === "results" ? 6 : 3) as id, i (id)}
								<li class="flex items-center gap-1.5 border-2 border-black bg-ink/85 px-1.5 py-0.5 text-base leading-none text-phosphor" data-standing={i}>
									<span class="font-pixel text-[0.5rem] text-neon-yellow">{i + 1}</span>
									<span class="font-pixel grid size-4 place-items-center border border-black text-[0.5rem] text-ink" style={`background:${hex(card.horses[id]!.silk)}`}>{id + 1}</span>
									<span class="max-sm:sr-only">{nameOf(id)}</span>
								</li>
							{/each}
						</ol>
					{/if}
				</div>

				{#if phase === "racing"}
					<span class="pointer-events-none absolute top-2 right-2 arc-chip tone-cyan tabular-nums">{clock.toFixed(1)}s</span>
					<button type="button" class="arc-btn arc-btn-ghost tone-yellow absolute right-2 bottom-2 px-3 py-1.5" onclick={() => running?.skip()}>
						<FastForward size={14} strokeWidth={2.5} /> Skip
					</button>
				{/if}

				{#if phase === "results" && trace}
					<div class="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 bg-gradient-to-t from-ink/95 to-transparent p-3 pt-10 text-center">
						{#if photo}<span class="arc-chip tone-pink animate-blink">Photo finish</span>{/if}
						<p class="arc-title text-lg text-neon-yellow sm:text-2xl" data-winner>{nameOf(trace.order[0]!)} wins</p>
					</div>
				{/if}
			</div>
			{#if card}<LaneMap horses={card.horses} {spots} {home} />{/if}
		</div>

		<div class="grid gap-5 lg:grid-cols-[1fr_20rem]">
			<!-- The race card -->
			<section class="arc-panel tone-yellow p-3 sm:p-4" aria-label="Race card">
				<p class="font-pixel-label mb-3 text-[0.55rem] text-(--tone)">Race card</p>
				{#if card}
					<ul class="flex flex-col gap-2">
						{#each card.horses as horse, i (horse.id)}
							{@const f = form(horse)}
							{@const o = card.odds[i]!}
							{@const place = phase === "results" && trace ? trace.order.indexOf(horse.id) : -1}
							<li class={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-2 p-2 ${place === 0 ? "border-neon-yellow bg-neon-yellow/10" : "border-line"}`} data-horse={horse.id}>
								<span class="font-pixel grid size-7 shrink-0 place-items-center border-2 border-black text-[0.6rem] text-ink" style={`background:${hex(horse.silk)}`}>{i + 1}</span>
								<div class="min-w-0 flex-1">
									<p class="truncate text-xl leading-tight text-phosphor">
										{horse.name}
										{#if place >= 0}<span class={`ml-1 text-base ${place < 3 ? "text-neon-lime" : "text-faint"}`}>{ordinal(place)}</span>{/if}
									</p>
									<p class="font-pixel flex flex-wrap gap-x-2 text-[0.45rem] leading-relaxed text-dim">
										<span>SPD <span class="text-neon-cyan">{stars(f.speed)}</span></span>
										<span>STA <span class="text-neon-lime">{stars(f.stamina)}</span></span>
										<span>FIN <span class="text-neon-pink">{stars(f.finish)}</span></span>
									</p>
								</div>
								<div class="flex gap-1.5">
									{#each [["win", o.win], ["place", o.place]] as const as [kind, odds] (kind)}
										{@const chosen = pick?.horse === horse.id && pick.kind === kind}
										<button
											type="button"
											class={`arc-btn min-w-[4.6rem] flex-col gap-0 px-2 py-1 ${chosen ? "tone-yellow" : "arc-btn-ghost tone-yellow"}`}
											disabled={phase !== "betting"}
											aria-pressed={chosen}
											onclick={() => choose(horse.id, kind)}
											data-odds={`${horse.id}-${kind}`}
										>
											<span class="text-[0.45rem] opacity-80">{kind}</span>
											<span class="tabular-nums">{formatOdds(odds)}</span>
										</button>
									{/each}
								</div>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-xl text-dim">Drawing the card…</p>
				{/if}
			</section>

			<!-- The bet slip -->
			<section class="arc-panel tone-yellow flex flex-col gap-3 p-3 sm:p-4" aria-label="Bet slip">
				<p class="font-pixel-label text-[0.55rem] text-(--tone)">Bet slip</p>

				{#if phase === "betting"}
					<p class="min-h-6 text-xl leading-tight text-phosphor">
						{#if pick && card}
							{nameOf(pick.horse)} to {pick.kind === "win" ? "win" : "place"}
							<span class="text-neon-yellow">{formatOdds(pick.kind === "win" ? card.odds[pick.horse]!.win : card.odds[pick.horse]!.place)}</span>
						{:else}
							<span class="text-dim">Pick odds on the card</span>
						{/if}
					</p>
					<div class="flex items-center gap-2">
						<div class="relative min-w-0 flex-1">
							<input
								type="number"
								inputmode="numeric"
								min="1"
								bind:value={amount}
								class="arc-input tone-yellow w-full px-3 py-1 pr-8 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
								aria-label="Stake"
							/>
							<Token size={16} class="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 fill-neon-yellow" />
						</div>
						<button type="button" class="arc-btn tone-yellow px-3" onclick={addBet} disabled={!pick}>
							<Plus size={14} strokeWidth={3} /> Bet
						</button>
					</div>
					<div class="grid grid-cols-5 gap-1.5">
						{#each [10, 25, 100] as n (n)}
							<button type="button" class="arc-btn arc-btn-ghost tone-violet px-0 py-1.5" onclick={() => quick(n)}>{n}</button>
						{/each}
						<button type="button" class="arc-btn arc-btn-ghost tone-violet px-0 py-1.5" onclick={() => quick("half")}>½</button>
						<button type="button" class="arc-btn arc-btn-ghost tone-violet px-0 py-1.5" onclick={() => quick("max")}>Max</button>
					</div>
					{#if error}<p class="text-lg leading-tight text-neon-red">{error}</p>{/if}
				{/if}

				{#if bets.length}
					<ul class="flex flex-col gap-1.5 border-t-2 border-line pt-3" aria-label="Your bets">
						{#each bets as bet (bet.id)}
							{@const back = phase === "results" && trace ? betReturn(bet, trace.order) : null}
							<li class="flex items-center gap-2 text-lg leading-tight" data-bet>
								<span class="size-2.5 shrink-0 border border-black" style={`background:${card ? hex(card.horses[bet.horse]!.silk) : "#fff"}`}></span>
								<span class="min-w-0 flex-1 truncate text-phosphor">{nameOf(bet.horse)} · {bet.kind} {formatOdds(bet.odds)}</span>
								<span class="tabular-nums text-dim">{bet.amount}</span>
								{#if back !== null}
									<span class={`font-pixel text-[0.5rem] tabular-nums ${back ? "text-neon-lime" : "text-neon-red"}`}>{back ? `+${back}` : "lost"}</span>
								{:else if phase === "betting"}
									<button type="button" class="grid size-6 place-items-center text-dim hover:text-neon-red" aria-label="Remove bet" onclick={() => removeBet(bet.id)}>
										<Trash2 size={13} strokeWidth={2.5} />
									</button>
								{/if}
							</li>
						{/each}
					</ul>
					<p class="flex items-center justify-between text-lg leading-none text-dim">
						<span>Staked</span><span class="flex items-center gap-1 tabular-nums text-phosphor"><Token size={12} class="fill-neon-yellow" />{staked}</span>
					</p>
				{/if}

				{#if phase === "betting"}
					<button type="button" class="arc-btn tone-lime mt-auto" onclick={startRace} disabled={!card}>
						<Flag size={14} strokeWidth={2.5} /> {bets.length ? "They're off!" : "Watch the race"}
					</button>
				{:else if phase === "racing"}
					<p class="mt-auto text-center text-xl text-neon-cyan">And they're off…</p>
				{:else}
					<div class="mt-auto flex flex-col gap-2 border-t-2 border-line pt-3">
						{#if bets.length}
							<p class={`flex items-center justify-center gap-1.5 text-2xl leading-none ${returned ? "text-neon-lime" : "text-neon-red"}`} data-returned={returned}>
								<Token size={16} class="fill-current" />
								{returned ? `+${returned} back` : "No luck this time"}
							</p>
						{/if}
						<button type="button" class="arc-btn tone-yellow" onclick={nextRace}>Next race</button>
					</div>
				{/if}
			</section>
		</div>

		<HowToPlay>
			<p>Bet on a horse to win (1st) or place (top 3). A bet that lands pays your stake times the odds.</p>
			<p>SPD: speed · STA: stamina · FIN: finishing kick</p>
		</HowToPlay>
	</div>
</main>
