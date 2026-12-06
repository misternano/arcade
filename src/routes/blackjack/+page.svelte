<script lang="ts">
	import { onDestroy, onMount, untrack } from "svelte"
	import { get } from "svelte/store"
	import { Hand } from "./components"
	import { Chip } from "../components"
	import { createBlackjackStore, handValue, outcomeMessage, isTenValue, type GameRules, type GameState, type Outcome } from "./lib/util"
	import { HandCoins } from "@lucide/svelte"
	import { balance, chips as wallet, claimRefill, earn, REFILL_TO, spend } from "#lib/wallet.ts";
	import { watchDebugFlag, type StopWatchingDebug } from "#lib/debug.ts";
	import { incrementAchievementProgress, markAchievementProgress, readAchievementProgress, unlockAchievement, unlockBlackjackChipAchievements } from "#lib/achievements.ts";

	onMount(() => {
		stopDebug = watchDebugFlag("blackjack", (next) => {
			if (next !== debug) debug = next;
		});
		// The bankroll is the arcade-wide chip balance.
		const stopWallet = wallet.subscribe((n) => (chips = n))
		bet = Math.max(1, Math.min(bet, chips || 1))
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem;width:100%;");
		return stopWallet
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
	const refillIfBroke = (): boolean => {
		if (balance() > 0) return false
		claimRefill()
		afterChipsChange()
		bet = Math.min(bet, REFILL_TO, MAX_TOTAL_BET)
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

	/** Chip achievements, checked whenever a hand moves the balance. */
	const afterChipsChange = () => {
		const chips = balance()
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
			gs = { ...gs, message: `Out of chips — refilled to ${REFILL_TO}` }
			return
		}

		const b = clamp(bet, 1, Math.min(MAX_TOTAL_BET, chips))
		bet = b
		if (!spend(b, "Blackjack bet")) return
		afterChipsChange()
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

		if (!spend(add, "Blackjack split")) return
		afterChipsChange()
		bets = bets.slice()
		bets.splice(gs.activeHand + 1, 0, add)

		bj.dispatch({ type: "split" })
	}

	const doDouble = () => {
		if (!canDouble) return
		dealerToken++

		if (!spend(add, "Blackjack double")) return
		afterChipsChange()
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
		earn(payout, "Blackjack")
		afterChipsChange()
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

	// The chips on each hand's spot: the bet being lined up before a deal, the stake while playing, and the
	// stake plus winnings once a round is won.
	let stakeResult = $derived.by((): "won" | "lost" | "push" | null => {
		const o = gs.outcome
		if (!o) return null
		if (o === "push") return "push"
		return o.startsWith("player") || o === "dealer_bust" ? "won" : "lost"
	})
	const stakeOn = (i: number) => {
		if (gs.round === "idle") return i === 0 ? bet : 0
		const staked = bets[i] ?? 0
		if (gs.round !== "done" || stakeResult !== "won") return staked
		return staked + Math.floor(staked * (gs.outcome === "player_blackjack" ? 1.5 : 1))
	}

	const outcomeTone = (o: Outcome) =>
		o === "push" ? "tone-violet" : o.startsWith("player") || o === "dealer_bust" ? "tone-lime" : "tone-red"
</script>

{#if debug}
	<div class="arc-panel tone-yellow fixed top-20 right-4 z-40 w-72 space-y-1 p-3 text-lg leading-tight">
		<div class="flex justify-between">
			<span class="font-pixel-label text-[0.5rem] text-neon-yellow">Debug</span>
			<span class={canSplit ? "text-neon-lime" : "text-neon-red"}>canSplit: {String(canSplit)}</span>
		</div>
		<div class="flex justify-between"><span class="text-dim">round === playing</span><span>{String(reqRoundPlaying)} ({gs.round})</span></div>
		<div class="flex justify-between"><span class="text-dim">hand has 2 cards</span><span>{String(reqTwoCards)} (len {cur.length})</span></div>
		<div class="flex justify-between"><span class="text-dim">pair matches</span><span>{String(reqPair)}</span></div>
		<div class="flex justify-between"><span class="text-dim">totalBet + add ≤ {MAX_TOTAL_BET}</span><span>{String(reqBetCap)} ({totalBet + add})</span></div>
		<div class="flex justify-between"><span class="text-dim">chips ≥ add</span><span>{String(reqChips)} ({chips} ≥ {add})</span></div>
		<div class="flex justify-between"><span class="text-dim">shoe remaining</span><span>{gs.shoe.length}</span></div>
		<div class="flex justify-between"><span class="text-dim">discard</span><span>{gs.discard.length}</span></div>
		<button class="arc-btn tone-yellow mt-2 w-full" onclick={doReset}>Reset</button>
	</div>
{/if}

<main class="min-h-screen px-4 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Cards &amp; chips</p>
		<h1 class="arc-title tone-orange mt-4 text-3xl sm:text-5xl">Blackjack</h1>
	</header>

	<div class="mx-auto w-full max-w-xl space-y-5">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<p class="min-h-7 text-2xl leading-none text-phosphor">
				{#if gs.round === "dealer"}
					<span>Dealer playing</span><span class="dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
				{:else}
					&gt; {gs.message}
				{/if}
			</p>

			<div class="flex items-center gap-2">
				<div class="relative flex items-center">
					{#key chipShimmerId}
						<div class={`chipShimmer arc-chip tone-yellow ${lastChipDelta >= 0 ? "win" : "lose"}`}>
							<Chip size={12} class="fill-current" /> Bankroll: {chips}
						</div>
					{/key}

					{#if gs.round === "done" && lastChipDelta !== 0}
						{#key chipDeltaTextId}
							<div class={`chipDelta payoutPop absolute -top-4 -right-2 ${lastChipDelta > 0 ? "pos" : "neg"}`}>
								{lastChipDelta > 0 ? "+" : "-"}{Math.abs(lastChipDelta)}
							</div>
						{/key}
					{/if}
				</div>

				{#key betShimmerId}
					<div class="chipShimmer neutral arc-chip tone-orange">
						<HandCoins size={12} strokeWidth={2.5} /> Bet: {bet}
					</div>
				{/key}
			</div>
		</div>

		{#if gs.outcome}
			<div class={`arc-panel animate-pop-in p-4 text-center ${outcomeTone(gs.outcome)}`}>
				<h2 class="arc-title text-lg text-(--tone) sm:text-2xl">{outcomeMessage(gs.outcome)}</h2>
			</div>
		{/if}

		{#if canDeal}
			<div class="arc-panel tone-orange space-y-4 p-4">
				<div class="flex flex-wrap items-center gap-2 sm:flex-nowrap">
					<button class="arc-btn arc-btn-ghost tone-red px-2.5" onclick={() => bumpBet(-5)} disabled={!canDeal} aria-label="Decrease bet by 5">-5</button>
					<button class="arc-btn arc-btn-ghost tone-red px-2.5" onclick={() => bumpBet(-1)} disabled={!canDeal} aria-label="Decrease bet by 1">-1</button>
					<div class="relative min-w-20 flex-1">
						<input
							type="number"
							inputmode="numeric"
							min="1"
							max={maxBet}
							step="1"
							bind:value={bet}
							onblur={onBetBlur}
							class="arc-input tone-orange w-full px-3 py-1 pr-8 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
							disabled={!canDeal}
							aria-label="Bet amount"
						/>
						<div class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-neon-yellow">
							<Chip size={16} class="fill-current" />
						</div>
					</div>
					<button class="arc-btn arc-btn-ghost tone-lime px-2.5" onclick={() => bumpBet(1)} disabled={!canDeal} aria-label="Increase bet by 1">+1</button>
					<button class="arc-btn arc-btn-ghost tone-lime px-2.5" onclick={() => bumpBet(5)} disabled={!canDeal} aria-label="Increase bet by 5">+5</button>
					<button class="arc-btn tone-yellow w-full sm:w-auto" onclick={startRound} disabled={!canDeal}>Deal</button>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex flex-wrap gap-2">
						<button class="arc-btn arc-btn-ghost tone-violet px-3 py-2" onclick={() => setBetSafe(1)} disabled={!canDeal}>Min</button>
						<button class="arc-btn arc-btn-ghost tone-violet px-3 py-2" onclick={() => setBetSafe(Math.floor(maxBet / 2))} disabled={!canDeal}>Half</button>
						<button class="arc-btn arc-btn-ghost tone-violet px-3 py-2" onclick={() => setBetSafe(maxBet)} disabled={!canDeal}>Max</button>
					</div>

					<p class="flex items-center gap-1.5 text-lg leading-none text-dim">
						Max bet <Chip size={13} class="fill-neon-yellow" /><span class="text-neon-yellow">{maxBet}</span>
					</p>
				</div>
			</div>
		{/if}

		<div class="grid gap-5">
			<Hand title="Dealer" cards={gs.dealer} hideHole={gs.round === "playing"} roundId={roundId} seat={1} />

			{#each gs.playerHands as h, i (i)}
				<Hand
					title={gs.playerHands.length > 1 ? `You · hand ${i + 1}` : "You"}
					cards={h}
					roundId={roundId}
					active={gs.round === "playing" && i === gs.activeHand}
					shake={$playerHandValues[i]?.busted ?? false}
					sparkle={gs.round === "done" && gs.outcome === "player_blackjack" && i === 0}
					stake={stakeOn(i)}
					stakeResult={gs.round === "done" ? stakeResult : null}
				/>
			{/each}
		</div>

		<div class="grid grid-cols-3 gap-3" class:grid-cols-4={canSplit}>
			<button class="arc-btn tone-lime" onclick={doHit} disabled={!canHit}>Hit</button>
			<button class="arc-btn tone-red" onclick={doStand} disabled={!canStand}>Stand</button>
			<button class="arc-btn tone-yellow" onclick={doDouble} disabled={!canDouble}>Double</button>
			{#if canSplit}
				<button class="arc-btn tone-cyan" onclick={doSplit}>Split</button>
			{/if}
		</div>
	</div>
</main>

<style>
	.chipShimmer {
		position: relative;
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
		font-family: var(--font-pixel);
		font-size: 0.55rem;
		line-height: 1;
		padding: 3px 5px;
		border: 2px solid #000;
		background: var(--color-ink);
	}

	.chipDelta.pos {
		color: var(--color-neon-lime);
	}
	.chipDelta.neg {
		color: var(--color-neon-red);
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
