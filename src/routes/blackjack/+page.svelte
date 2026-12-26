<script lang="ts">
	import { onDestroy, onMount, untrack } from "svelte"
	import { get } from "svelte/store"
	import { Hand } from "./components"
	import { DebugPanel, GameFrame, StakePicker, Stats, Token } from "../components"
	import { createBlackjackStore, handValue, isTenValue, type GameRules, type GameState, type Outcome } from "./lib/util"
	import { HandCoins } from "@lucide/svelte"
	import { balance, tokens as wallet, earn, spend, TOP_UP_TO, topUpIfLow } from "#lib/wallet.ts";
	import { playerName } from "#lib/profile.ts";
	import { debugFlag } from "#lib/debugFlag.svelte.ts";
	import { incrementAchievementProgress, markAchievementProgress, readAchievementProgress, unlockAchievement, unlockBlackjackTokenAchievements } from "#lib/achievements.ts";

	onMount(() => {
		// The bankroll is the arcade-wide token balance.
		const stopWallet = wallet.subscribe((n) => (tokens = n))
		bet = Math.max(1, Math.min(bet, tokens || 1))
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
	let rules = $state<GameRules>(get(rulesStore))

	let tokens = $state(1000)
	let bet = $state(10)
	let bets = $state<number[]>([])
	let settled = $state(false)

	let gs = $state<GameState>(get(stateStore))
	let roundId = $state(0)

	/** What the last round won (or lost), in tokens. */
	let gain = $state(0)
	/** Something to say in place of the usual status. */
	let note = $state("")
	let blackjackWinStreak = $state(0)
	let doubledThisRound = $state(false)
	let stoodOn17ThisRound = $state(false)

	/** Token achievements, checked whenever a hand moves the balance. */
	const afterTokensChange = () => {
		const tokens = balance()
		if (tokens < 500) markAchievementProgress("blackjack-dipped-below-500")
		if (tokens >= 1500 && readAchievementProgress("blackjack-dipped-below-500", false)) unlockAchievement("blackjack-comeback-kid")
		unlockBlackjackTokenAchievements(tokens)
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
		tokens >= add)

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
		tokens >= add)

	const startRound = () => {
		if (!canDeal || !(bet >= 1)) return
		dealerToken++
		note = ""

		const b = clamp(Math.floor(bet), 1, Math.min(MAX_TOTAL_BET, tokens))
		bet = b
		if (!spend(b, "Blackjack bet")) return
		afterTokensChange()
		bets = [b]

		settled = false
		doubledThisRound = false
		stoodOn17ThisRound = false
		gain = 0
		roundId++

		bj.dispatch({ type: "deal" })
	}

	const doReset = () => {
		dealerToken++
		bj.dispatch({ type: "resetShoe" })

		bets = []
		settled = false
		gain = 0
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
		afterTokensChange()
		bets = bets.slice()
		bets.splice(gs.activeHand + 1, 0, add)

		bj.dispatch({ type: "split" })
	}

	const doDouble = () => {
		if (!canDouble) return
		dealerToken++

		if (!spend(add, "Blackjack double")) return
		afterTokensChange()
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

		gain = payout - totalBet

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
		afterTokensChange()
		settled = true
	}

	let maxBet = $derived(Math.min(MAX_TOTAL_BET, tokens))

	// Between rounds nothing is on the table: a player who has run low is topped up, and a bet they can no
	// longer cover comes down to what they have.
	$effect(() => {
		void tokens
		if (!canDeal) return
		untrack(() => {
			if (!topUpIfLow()) return
			note = `Topped up to ${TOP_UP_TO} tokens`
			afterTokensChange()
		})
		if (bet > maxBet) bet = maxBet
	})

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
	let reqTokens = $derived(tokens >= add)

	const debug = debugFlag("blackjack")

	// The tokens on each hand's spot: the bet being lined up before a deal, the stake while playing, and the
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
		o === "push" ? "tone-cyan" : o.startsWith("player") || o === "dealer_bust" ? "tone-lime" : "tone-red"

	/** The hands on the table: an empty one to bet on before the first deal. */
	const hands = $derived(gs.playerHands.length ? gs.playerHands : [[]])
	const status = $derived.by(() => {
		if (note) return note
		if (gs.round === "dealer") return "Dealer's turn…"
		if (gs.round === "playing") return hands.length > 1 ? `Hand ${gs.activeHand + 1} of ${hands.length}` : "Your move"
		return "Place your bet"
	})
</script>

{#if debug.on}
	<DebugPanel
		status={`canSplit: ${canSplit}`}
		rows={[
			["round === playing", `${reqRoundPlaying} (${gs.round})`],
			["hand has 2 cards", `${reqTwoCards} (len ${cur.length})`],
			["pair matches", String(reqPair)],
			[`totalBet + add ≤ ${MAX_TOTAL_BET}`, `${reqBetCap} (${totalBet + add})`],
			["tokens ≥ add", `${reqTokens} (${tokens} ≥ ${add})`],
			["shoe remaining", gs.shoe.length],
			["discard", gs.discard.length]
		]}
		onReset={doReset}
	/>
{/if}

<GameFrame game="blackjack" kicker="Cards & tokens" flush>
	{#snippet top()}
		<Stats
			stats={[
				{ label: "Tokens", value: tokens.toLocaleString("en-US"), tone: "tone-yellow", icon: Token },
				{ label: "Bet", value: (canDeal ? bet || 0 : totalBet).toLocaleString("en-US"), icon: HandCoins }
			]}
			{status}
		/>
	{/snippet}

	<div class="table arc-felt">
		<div class="shoe" aria-hidden="true"><span></span><span></span><span></span></div>

		<Hand title="Dealer" cards={gs.dealer} hideHole={gs.round === "playing"} {roundId} seat={1} />

		<div class="middle">
			{#if gs.outcome}
				<p class={`arc-title animate-pop-in text-lg sm:text-2xl ${outcomeTone(gs.outcome)}`} role="status" data-outcome={gs.outcome}>
					{gs.message}
					{#if gain}<span class="ml-2 whitespace-nowrap">{gain > 0 ? "+" : "-"}{Math.abs(gain).toLocaleString("en-US")}</span>{/if}
				</p>
			{:else}
				<!-- Printed on the felt, as on a real table. -->
				<svg viewBox="0 0 400 56" class="h-full max-w-full" aria-hidden="true">
					<path id="felt-arc" d="M10 16Q200 66 390 16" fill="none" />
					<path d="M10 28Q200 78 390 28" fill="none" stroke="rgb(255 255 255 / 0.16)" stroke-width="2" />
					<text class="font-pixel" fill="rgb(255 255 255 / 0.3)" font-size="9" letter-spacing="1" text-anchor="middle" style="font-size-adjust:none">
						<textPath href="#felt-arc" startOffset="50%">DEALER DRAWS TO 16, STANDS ON 17</textPath>
					</text>
				</svg>
			{/if}
		</div>

		<div class="hands">
			{#each hands as h, i (i)}
				<Hand
					title={hands.length > 1 ? `Hand ${i + 1}` : $playerName || "You"}
					cards={h}
					{roundId}
					split={hands.length > 1}
					active={gs.round === "playing" && i === gs.activeHand}
					stake={stakeOn(i)}
					stakeResult={gs.round === "done" ? stakeResult : null}
				/>
			{/each}
		</div>
	</div>

	{#snippet controls()}
		{#if canDeal}
			<StakePicker bind:amount={bet} max={maxBet}>
				<button type="button" class="arc-btn tone-yellow h-10 grow basis-24 py-0" onclick={startRound} disabled={!(bet >= 1)}>Deal</button>
			</StakePicker>
		{:else}
			<div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
				<button type="button" class="arc-btn tone-lime h-10 py-0" onclick={doHit} disabled={!canHit}>Hit</button>
				<button type="button" class="arc-btn tone-red h-10 py-0" onclick={doStand} disabled={!canStand}>Stand</button>
				<button type="button" class="arc-btn tone-yellow h-10 py-0" onclick={doDouble} disabled={!canDouble}>Double</button>
				<button type="button" class="arc-btn tone-cyan h-10 py-0" onclick={doSplit} disabled={!canSplit}>Split</button>
			</div>
		{/if}
	{/snippet}

	{#snippet rules()}
		<p>Get closer to 21 than the dealer without going over. Faces count 10, an ace 1 or 11.</p>
		<p>Double: twice the bet for one last card · Split: play a pair as two hands</p>
	{/snippet}
</GameFrame>

<style>
	.table {
		--size: clamp(3.75rem, 0.19 * var(--board), 6.5rem);
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: space-between;
		gap: 0.5rem;
		width: 100%;
		/* Enough for a split, whose totals go under the cards, so that the table does not grow. */
		min-height: max(0.9 * var(--board), 2.8 * var(--size) + 9.75rem);
		padding: 1rem 0.75rem;
		overflow: hidden;
	}

	.middle {
		display: grid;
		place-items: center;
		height: 4rem;
		text-align: center;
	}

	/* Side by side, but no more than two across a narrow table. */
	.hands {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}

	.hands > :global(*) {
		flex: 1 1 40%;
	}

	@container (width >= 40rem) {
		.hands > :global(*) {
			flex-basis: 8rem;
		}
	}

	/* Where the cards come from. */
	.shoe {
		position: absolute;
		top: 1rem;
		right: 1rem;
	}

	.shoe span {
		position: absolute;
		top: 0;
		right: 0;
		width: calc(0.62 * var(--size));
		height: calc(0.87 * var(--size));
		border: 2px solid #000;
		background: var(--color-neon-orange);
	}

	.shoe span:nth-child(2) {
		translate: -3px 3px;
	}

	.shoe span:nth-child(3) {
		translate: -6px 6px;
		background:
			repeating-conic-gradient(var(--color-ink) 0 25%, var(--color-neon-orange) 0 50%) 0 0 / 8px 8px content-box,
			var(--color-neon-orange);
		padding: 4px;
	}
</style>
