<script lang="ts">
	import { onDestroy, onMount, untrack } from "svelte"
	import { get } from "svelte/store"
	import { Hand, Chip } from "./components"
	import { createBlackjackStore, handValue, outcomeMessage, isTenValue, type GameRules, type GameState } from "./lib/util"
	import { HandCoins, Spade } from "@lucide/svelte"
	import { readNumberStorage, STORAGE_KEYS, writeNumberStorage } from "#lib/storage.ts";
	import { watchDebugFlag, type StopWatchingDebug } from "#lib/debug.ts";
	import { incrementAchievementProgress, markAchievementProgress, readAchievementProgress, unlockAchievement, unlockBlackjackChipAchievements } from "#lib/achievements.ts";

	onMount(() => {
		stopDebug = watchDebugFlag("blackjack", (next) => {
			if (next !== debug) debug = next;
		});
		try {
			chips = readNumberStorage(STORAGE_KEYS.games.blackjack.chips, 1000, { min: 0 })
			writeNumberStorage(STORAGE_KEYS.games.blackjack.chips, chips)
		} catch (_) {
			console.error("[Error mounting blackjack:chips] ",_)
		}
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem;width:100%;");
	})

	const MAX_TOTAL_BET = 1000000
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
	const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))

	const bj = createBlackjackStore({
		decks: 6,
		dealerHitsSoft17: false,
		allowTenValueSplit: false,
		avoidInitialBlackjacks: true
	})

	const stateStore = bj.state
	const rulesStore = bj.rules
	const playerHandValues = bj.playerHandValues
	const CHIP_REFILL = 1000

	const refillIfBroke = (): boolean => {
		if (chips > 0) return false
		saveChips(CHIP_REFILL)
		bet = Math.min(bet, CHIP_REFILL, MAX_TOTAL_BET)
		shimmerChips()
		return true
	}

	let rules = $state<GameRules>(get(rulesStore))

	let chips = $state(1000)
	let bet = $state(10)
	let bets = $state<number[]>([])
	let settled = $state(false)

	let gs = $state<GameState>(get(stateStore))
	let roundId = $state(0)

	let lastPayout = $state(0)

	let chipShimmerId = $state(0)
	let betShimmerId = $state(0)
	let chipDeltaTextId = $state(0)
	let lastChipDelta = $state(0)
	let blackjackWinStreak = $state(0)
	let doubledThisRound = $state(false)
	let stoodOn17ThisRound = $state(false)

	const saveChips = (n: number) => {
		chips = n
		writeNumberStorage(STORAGE_KEYS.games.blackjack.chips, chips)
		if (chips < 500) markAchievementProgress("blackjack-dipped-below-500")
		if (chips >= 1500 && readAchievementProgress("blackjack-dipped-below-500", false)) unlockAchievement("blackjack-comeback-kid")
		unlockBlackjackChipAchievements(chips)
	}

	const shimmerChips = () => {
		chipShimmerId++
		chipDeltaTextId++
	}

	const shimmerBet = () => {
		betShimmerId++
	}

	let dealerToken = 0
	const runDealer = async () => {
		const t = ++dealerToken
		await sleep(450)
		while (gs.round === "dealer" && t === dealerToken) {
			bj.dispatch({ type: "dealerStep" })
			if (gs.round !== "dealer") break
			await sleep(450)
		}
	}

	let prevRound: GameState["round"] | null = null

	const unsubState = stateStore.subscribe((s) => {
		gs = s
		if (prevRound !== "dealer" && s.round === "dealer") void runDealer()
		prevRound = s.round
	})

	const unsubRules = rulesStore.subscribe((r) => {
		rules = r
	})

	onDestroy(() => {
		dealerToken++
		unsubState()
		unsubRules()
	})

	let canDeal = $derived(gs.round === "idle" || gs.round === "done")
	let canPlay = $derived(gs.round === "playing")
	let cur = $derived(gs.playerHands[gs.activeHand] ?? [])
	let totalBet = $derived(bets.reduce((a, b) => a + b, 0))
	let add = $derived(bets[gs.activeHand] ?? 0)

	let canHit = $derived(canPlay && !gs.doubled[gs.activeHand])
	let canStand = $derived(canPlay)

	let canDouble =
		$derived(canPlay &&
		!gs.doubled[gs.activeHand] &&
		cur.length === 2 &&
		add > 0 &&
		chips >= add)

	let canSplit =
		$derived(canPlay &&
		cur.length === 2 &&
		((cur[0]?.rank === cur[1]?.rank) ||
			(rules.allowTenValueSplit &&
				cur[0] &&
				cur[1] &&
				isTenValue(cur[0].rank) &&
				isTenValue(cur[1].rank))) &&
		totalBet + add <= MAX_TOTAL_BET &&
		chips >= add)

	const startRound = () => {
		if (!canDeal) return
		dealerToken++

		if (refillIfBroke()) {
			gs = { ...gs, message: "Out of chips — refilled to 1000" }
			return
		}

		const b = clamp(bet, 1, Math.min(MAX_TOTAL_BET, chips))
		bet = b
		saveChips(chips - b)
		bets = [b]

		settled = false
		doubledThisRound = false
		stoodOn17ThisRound = false
		lastPayout = 0
		lastChipDelta = 0
		roundId++

		bj.dispatch({ type: "deal" })
	}

	const doReset = () => {
		dealerToken++
		bj.dispatch({ type: "resetShoe" })

		bets = []
		settled = false
		lastPayout = 0
		lastChipDelta = 0
	}

	const doHit = () => {
		bj.dispatch({ type: "hit" })
	}

	const doStand = () => {
		if (handValue(cur).total === 17) stoodOn17ThisRound = true
		bj.dispatch({ type: "stand" })
	}

	const doSplit = () => {
		if (!canSplit) return
		dealerToken++

		saveChips(chips - add)
		bets = bets.slice()
		bets.splice(gs.activeHand + 1, 0, add)

		bj.dispatch({ type: "split" })
	}

	const doDouble = () => {
		if (!canDouble) return
		dealerToken++

		saveChips(chips - add)
		bets = bets.slice()
		bets[gs.activeHand] = add * 2
		doubledThisRound = true

		bj.dispatch({ type: "doubleDown" })
	}

	// Settle exactly once when a round finishes; everything else read here is untracked.
	$effect.pre(() => {
		const done = gs.round === "done"
		const outcome = gs.outcome
		const isSettled = settled
		const staked = totalBet
		if (!done || isSettled || staked <= 0) return
		untrack(() => settleRound(outcome))
	})

	const settleRound = (outcome: GameState["outcome"]) => {
		let payout = 0
		if (outcome === "push") payout = totalBet
		else if (outcome === "player_blackjack") payout = Math.floor(totalBet * 2.5)
		else if (outcome === "player_win" || outcome === "dealer_bust") payout = totalBet * 2

		lastPayout = payout - totalBet
		lastChipDelta = lastPayout

		shimmerChips()
		shimmerBet()

		const nextChips = chips + payout
		if (outcome === "player_blackjack") unlockAchievement("blackjack-natural")
		if (outcome === "push") unlockAchievement("blackjack-push-it")
		if (outcome === "dealer_bust") incrementAchievementProgress("blackjack-dealer-busts", 5, "blackjack-dealer-problem")
		if (outcome === "player_blackjack" || outcome === "player_win" || outcome === "dealer_bust") {
			unlockAchievement("win-blackjack")
			blackjackWinStreak++
			if (blackjackWinStreak >= 3) unlockAchievement("blackjack-bust-proof")
			if (doubledThisRound) unlockAchievement("blackjack-double-trouble")
			if (stoodOn17ThisRound) unlockAchievement("blackjack-hard-stop")
		} else {
			blackjackWinStreak = 0
		}
		saveChips(nextChips)
		settled = true
	}

	let maxBet = $derived(Math.min(MAX_TOTAL_BET, chips))

	const setBetSafe = (n: number) => {
		const next = clamp(Math.floor(n || 0), 1, Math.max(1, maxBet))
		if (next !== bet) bet = next
	}

	const bumpBet = (delta: number) => {
		setBetSafe(bet + delta)
	}

	const onBetBlur = () => {
		setBetSafe(bet)
	}

	let reqRoundPlaying = $derived(canPlay)
	let reqTwoCards = $derived(cur.length === 2)
	let reqPair =
		$derived(reqTwoCards &&
		(cur[0]?.rank === cur[1]?.rank ||
			(rules.allowTenValueSplit &&
				cur[0] && cur[1] &&
					isTenValue(cur[0].rank) &&
					isTenValue(cur[1].rank))))
	let reqBetCap = $derived(totalBet + add <= MAX_TOTAL_BET)
	let reqChips = $derived(chips >= add)

	// Handling debug menu
	let debug = $state(false)
	let stopDebug: StopWatchingDebug | null = null

	onDestroy(() => {
		stopDebug?.();
	});
</script>

{#if debug}
	<div class="w-1/6 absolute right-3 top-16 text-xs text-white/70 border border-white/10 bg-white/5 rounded-lg p-3 space-y-1">
		<div class="flex justify-between">
			<span>Black Jack Debug Menu</span>
			<span class={canSplit ? "text-emerald-200" : "text-rose-200"}>canSplit: {String(canSplit)}</span>
		</div>
		<br />
		<div class="flex justify-between"><span class="text-yellow-100">round === playing</span><span>{String(reqRoundPlaying)} ({gs.round})</span></div>
		<div class="flex justify-between"><span class="text-yellow-100">hand has 2 cards</span><span>{String(reqTwoCards)} (len {cur.length})</span></div>
		<div class="flex justify-between"><span class="text-yellow-100">pair matches (rank/ten-value)</span><span>{String(reqPair)}</span></div>
		<div class="flex justify-between"><span class="text-yellow-100">totalBet + add ≤ {MAX_TOTAL_BET}</span><span>{String(reqBetCap)} ({totalBet + add})</span></div>
		<div class="flex justify-between"><span class="text-yellow-100">chips ≥ add</span><span>{String(reqChips)} ({chips} ≥ {add})</span></div>
		<br />
		<div class="flex justify-between"><span class="text-yellow-100">shoe remaining:</span><span>{gs.shoe.length}</span></div>
		<div class="flex justify-between"><span class="text-yellow-100">discard:</span><span>{gs.discard.length}</span></div>
		<br />
		<button
			class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
			onclick={doReset}
		>
			Reset
		</button>
	</div>
{/if}

<header class="relative mt-32 md:mt-0">
	<h1 class="flex flex-row gap-1 items-center w-fit mx-auto font-impact font-medium text-4xl text-center my-16">
		<span class="bg-linear-to-tr from-amber-600 to-yellow-500 bg-clip-text text-transparent">Black</span> <Spade size={20} class="fill-red-800 stroke-red-500" /> <span class="bg-linear-to-tl from-amber-600 to-yellow-500 bg-clip-text text-transparent">Jack</span>
	</h1>
	{#if gs.outcome}
		<div class="-z-10 absolute -top-1/2 -translate-y-1/4 w-full text-center font-medium">
			<h2 class="text-9xl uppercase font-impact bg-linear-to-b from-emerald-500/75 to-neutral-900 bg-clip-text text-transparent">
				{outcomeMessage(gs.outcome)}
			</h2>
		</div>
	{/if}
</header>

<main class="flex items-center justify-center mx-6">
	<div class="w-full max-w-xl space-y-4">
		<div class="flex items-center justify-between">
			<div class="text-white/60">
				{#if gs.round === "dealer"}
					<span>Dealer playing</span>
					<span class="dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
				{:else}
					{gs.message}
				{/if}
			</div>

			<div class="flex flex-row gap-2 items-center text-right text-xs text-white/70">
				<div class="relative flex items-center">
					{#key chipShimmerId}
						<div class={`chipShimmer flex items-center gap-1 border border-white/10 ${lastChipDelta >= 0 ? "win" : "lose"}`}>
							<Chip size={14} class="fill-yellow-500" /> Bankroll: {chips}
						</div>
					{/key}

					{#if gs.round === "done" && lastChipDelta !== 0}
						{#key chipDeltaTextId}
							<div class={`chipDelta absolute -right-2 -top-2 payoutPop ${lastChipDelta > 0 ? "pos" : "neg"}`}>
								{lastChipDelta > 0 ? "+" : "-"}{Math.abs(lastChipDelta)}
							</div>
						{/key}
					{/if}
				</div>

				{#key betShimmerId}
					<div class="chipShimmer flex items-center gap-1 neutral border border-white/10">
						<HandCoins size={16} class="stroke-rose-500" /> Bet: {bet}
					</div>
				{/key}
			</div>
		</div>

		{#if canDeal}
			<div class="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
				<div class="grid grid-cols-[auto_1fr_auto] gap-3 items-center">
					<div class="inline-flex rounded-lg overflow-hidden border border-white/10 bg-white/5">
						<button
							class="px-3 py-2 text-sm text-rose-400/90 hover:bg-white/10 active:scale-[0.98] transition disabled:opacity-50"
							onclick={() => bumpBet(-5)}
							disabled={!canDeal}
							aria-label="Decrease bet by 5"
						>
							-5
						</button>
						<div class="w-px bg-white/10"></div>
						<button
							class="px-3 py-2 text-sm text-rose-400/90 hover:bg-white/10 active:scale-[0.98] transition disabled:opacity-50"
							onclick={() => bumpBet(-1)}
							disabled={!canDeal}
							aria-label="Decrease bet by 1"
						>
							-1
						</button>
					</div>

					<div class="flex items-center gap-2">
						<div class="relative flex-1">
							<input
								type="number"
								inputmode="numeric"
								min="1"
								max={maxBet}
								step="1"
								bind:value={bet}
								onblur={onBetBlur}
								class="w-full rounded-lg bg-white/10 border border-white/10 px-3 py-2 text-white/90 outline-hidden focus:border-white/20 focus:bg-white/15"
								disabled={!canDeal}
								aria-label="Bet amount"
							/>
							<div class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
								<Chip size={16} class="fill-white/40" />
							</div>
						</div>

						<div class="inline-flex rounded-lg overflow-hidden border border-white/10 bg-white/5">
							<button
								class="px-3 py-2 text-sm text-emerald-400/90 hover:bg-white/10 active:scale-[0.98] transition disabled:opacity-50"
								onclick={() => bumpBet(1)}
								disabled={!canDeal}
								aria-label="Increase bet by 1"
							>
								+1
							</button>
							<div class="w-px bg-white/10"></div>
							<button
								class="px-3 py-2 text-sm text-emerald-400/90 hover:bg-white/10 active:scale-[0.98] transition disabled:opacity-50"
								onclick={() => bumpBet(5)}
								disabled={!canDeal}
								aria-label="Increase bet by 5"
							>
								+5
							</button>
						</div>
					</div>

					<button
						class="px-5 py-2 rounded-lg text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-50"
						onclick={startRound}
						disabled={!canDeal}
					>
						Deal
					</button>
				</div>

				<div class="flex flex-wrap gap-2 items-center justify-between">
					<div class="flex flex-wrap gap-2">
						<button
							class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 active:scale-95 transition text-sm text-white/85 disabled:opacity-50"
							onclick={() => setBetSafe(1)}
							disabled={!canDeal}
						>
							Min
						</button>
						<button
							class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 active:scale-95 transition text-sm text-white/85 disabled:opacity-50"
							onclick={() => setBetSafe(Math.floor(maxBet / 2))}
							disabled={!canDeal}
						>
							Half
						</button>
						<button
							class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 active:scale-95 transition text-sm text-white/85 disabled:opacity-50"
							onclick={() => setBetSafe(maxBet)}
							disabled={!canDeal}
						>
							Max
						</button>
					</div>

					<div class="flex flex-row text-xs text-white/45">
						<span class="hidden md:inline">You can place a m</span><span class="md:hidden">M</span>ax bet of <div class="flex items-center gap-1 neutral"><Chip size={14} class="ml-1.5 fill-yellow-500" />{maxBet}</div>
					</div>
				</div>
			</div>
		{/if}


		<div class="grid gap-4">
			<Hand title="Dealer" cards={gs.dealer} hideHole={gs.round === "playing"} roundId={roundId} />

			{#each gs.playerHands as h, i (i)}
				<div class="relative">
					<Hand
						title={gs.playerHands.length > 1
							? `You (Hand ${i + 1}${gs.round === "playing" && i === gs.activeHand ? " •" : ""})`
							: "You"}
						cards={h}
						roundId={roundId}
						active={gs.round === "playing" && i === gs.activeHand}
						shake={$playerHandValues[i]?.busted ?? false}
						sparkle={gs.round === "done" && gs.outcome === "player_blackjack" && i === 0}
					/>
				</div>
			{/each}
		</div>

		<div class="flex flex-wrap gap-2">
			<button
				class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
				onclick={doHit}
				disabled={!canHit}
			>
				Hit
			</button>

			<button
				class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
				onclick={doStand}
				disabled={!canStand}
			>
				Stand
			</button>

			<button
				class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
				onclick={doDouble}
				disabled={!canDouble}
			>
				Double
			</button>

			{#if canSplit}
				<button
					class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
					onclick={doSplit}
				>
					Split
				</button>
			{/if}
		</div>
	</div>
</main>

<style>
	.chipShimmer {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 2px 6px;
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.06);
		overflow: hidden;
		isolation: isolate;
	}

	.chipShimmer::after {
		content: "";
		position: absolute;
		top: 0;
		bottom: 0;
		left: -80%;
		width: 60%;
		background: linear-gradient(110deg, transparent 0%, rgba(255, 255, 255, 0.22) 50%, transparent 100%);
		pointer-events: none;
		animation: shimmerSweep 900ms ease-out 1;
	}

	.chipShimmer.win::after {
		background: linear-gradient(110deg, transparent 0%, rgba(52, 211, 153, 0.35) 50%, transparent 100%);
	}

	.chipShimmer.lose::after {
		background: linear-gradient(110deg, transparent 0%, rgba(244, 63, 94, 0.35) 50%, transparent 100%);
	}

	.chipShimmer.neutral::after {
		background: linear-gradient(110deg, transparent 0%, rgba(255, 255, 255, 0.18) 50%, transparent 100%);
	}

	@keyframes shimmerSweep {
		0% {
			left: -80%;
		}
		100% {
			left: 120%;
		}
	}

	.chipDelta {
		font-size: 0.7rem;
		line-height: 1;
		padding: 2px 6px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.35);
		backdrop-filter: blur(6px);
	}

	.chipDelta.pos {
		color: rgba(52, 211, 153, 0.95);
	}
	.chipDelta.neg {
		color: rgba(244, 63, 94, 0.95);
	}

	@keyframes chipDeltaPop {
		0% {
			transform: translateY(6px) scale(0.9);
			opacity: 0;
		}
		45% {
			transform: translateY(0) scale(1.05);
			opacity: 1;
		}
		100% {
			transform: translateY(-2px) scale(1);
			opacity: 1;
		}
	}
	.chipDelta {
		animation: chipDeltaPop 320ms ease-out 1;
	}

	@keyframes enableTick {
		0% {
			box-shadow: 0 0 0 0 rgba(255, 255, 255, 0);
		}
		40% {
			box-shadow: 0 0 0 7px rgba(255, 255, 255, 0.18);
		}
		100% {
			box-shadow: 0 0 0 14px rgba(255, 255, 255, 0);
		}
	}
	.enableTick {
		animation: enableTick 360ms ease-out 1;
	}

	@keyframes payoutPop {
		0% {
			transform: translateY(4px) scale(0.95);
			opacity: 0;
		}
		35% {
			transform: translateY(0) scale(1.05);
			opacity: 1;
		}
		100% {
			transform: translateY(-2px) scale(1);
			opacity: 1;
		}
	}
	.payoutPop {
		animation: payoutPop 320ms ease-out 1;
	}

	.dots {
		display: inline-flex;
		width: 1.2em;
		justify-content: flex-start;
	}
	.dots span {
		opacity: 0;
	}
	@keyframes dot {
		0% {
			opacity: 0;
		}
		20% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
	.dots span:nth-child(1) {
		animation: dot 900ms infinite;
	}
	.dots span:nth-child(2) {
		animation: dot 900ms infinite 150ms;
	}
	.dots span:nth-child(3) {
		animation: dot 900ms infinite 300ms;
	}
</style>
