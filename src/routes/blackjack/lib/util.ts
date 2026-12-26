import { derived, get, writable, type Readable } from "svelte/store"
import { shuffle, type Rng } from "#lib/gameUtils.ts"

export const SUITS = ["S", "H", "D", "C"] as const
export type Suit = (typeof SUITS)[number]

export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const
export type Rank = (typeof RANKS)[number]

export type Card = Readonly<{ suit: Suit; rank: Rank }>

export type HandValue = Readonly<{
	total: number
	soft: boolean
	busted: boolean
	blackjack: boolean
}>

export type RoundState = "idle" | "playing" | "dealer" | "done"

export type Outcome =
	| "player_blackjack"
	| "dealer_blackjack"
	| "player_bust"
	| "dealer_bust"
	| "player_win"
	| "dealer_win"
	| "push"

/** What became of a hand's bet, in the words the table uses. */
export type Result = "won" | "pushed" | "lost"

export type GameState = Readonly<{
	shoe: ReadonlyArray<Card>
	discard: ReadonlyArray<Card>
	playerHands: ReadonlyArray<ReadonlyArray<Card>>
	activeHand: number
	doubled: ReadonlyArray<boolean>
	dealer: ReadonlyArray<Card>
	round: RoundState
	/** How each of the player's hands did, once the round is done. */
	outcomes: ReadonlyArray<Outcome>
	message: string
}>

export type GameRules = Readonly<{
	decks: number
	dealerHitsSoft17: boolean
	allowTenValueSplit: boolean
	/** The most hands a player can split into. */
	maxHands: number
}>

export const DEFAULT_RULES: GameRules = {
	decks: 6,
	dealerHitsSoft17: false,
	allowTenValueSplit: false,
	maxHands: 4
}

const FACE_VALUE: Partial<Record<Rank, number>> = { J: 10, Q: 10, K: 10 }

export const newDeck = (): Card[] => {
	const d: Card[] = []
	for (const suit of SUITS) for (const rank of RANKS) d.push({ suit, rank })
	return d
}

export const buildShoe = (decks = DEFAULT_RULES.decks, rng: Rng = Math.random): Card[] => {
	const all: Card[] = []
	for (let i = 0; i < decks; i++) all.push(...newDeck())
	return shuffle(all, rng)
}

export const handValue = (hand: ReadonlyArray<Card>): HandValue => {
	let total = 0
	let acesAsEleven = 0
	
	for (const c of hand) {
		if (c.rank === "A") {
			acesAsEleven++
			total += 11
			continue
		}
		const face = FACE_VALUE[c.rank]
		if (face) {
			total += face
			continue
		}
		total += Number(c.rank)
	}
	
	while (total > 21 && acesAsEleven > 0) {
		total -= 10
		acesAsEleven--
	}
	
	const busted = total > 21
	const blackjack = hand.length === 2 && total === 21
	const soft = !busted && acesAsEleven > 0
	
	return { total, soft, busted, blackjack }
}

export const initGame = (rules: Partial<GameRules> = {}, rng: Rng = Math.random): GameState => {
	const r = { ...DEFAULT_RULES, ...rules }
	return {
		shoe: buildShoe(r.decks, rng),
		discard: [],
		playerHands: [],
		activeHand: 0,
		doubled: [],
		dealer: [],
		round: "idle",
		outcomes: [],
		message: "Starting…"
	}
}

const currentHand = (gs: GameState): ReadonlyArray<Card> => {
	return gs.playerHands[gs.activeHand] ?? []
}

const setCurrentHand = (gs: GameState, hand: ReadonlyArray<Card>): GameState => {
	const hands = gs.playerHands.slice()
	hands[gs.activeHand] = hand
	return { ...gs, playerHands: hands }
}

const ensureShoe = (gs: GameState, rules: GameRules, rng: Rng): GameState => {
	if (gs.shoe.length > 0) return gs
	if (gs.discard.length > 0) return { ...gs, shoe: shuffle(gs.discard, rng), discard: [] }
	return { ...gs, shoe: buildShoe(rules.decks, rng), discard: [] }
}

const draw = (gs: GameState, rules: GameRules, rng: Rng): [GameState, Card] => {
	const next = ensureShoe(gs, rules, rng)
	const shoe = next.shoe
	const card = shoe[shoe.length - 1] as Card
	return [{ ...next, shoe: shoe.slice(0, -1) }, card]
}

export const resultOf = (outcome: Outcome): Result => {
	if (outcome === "push") return "pushed"
	return outcome === "player_blackjack" || outcome === "player_win" || outcome === "dealer_bust" ? "won" : "lost"
}

/** What a bet gives back, itself included: 3 to 2 for a blackjack, even money for any other win. */
export const payout = (outcome: Outcome, bet: number): number => {
	if (outcome === "player_blackjack") return bet + Math.floor(bet * 1.5)
	return bet * { won: 2, pushed: 1, lost: 0 }[resultOf(outcome)]
}

const MESSAGES: Record<Outcome, string> = {
	player_blackjack: "Blackjack!",
	dealer_blackjack: "Dealer has blackjack",
	player_bust: "You busted",
	dealer_bust: "Dealer busts",
	player_win: "You win",
	dealer_win: "Dealer wins",
	push: "Push"
}

/** The round in a few words: "You win", or "2 won, 1 lost" when split hands went different ways. */
const summary = (outcomes: ReadonlyArray<Outcome>): string => {
	const results = outcomes.map(resultOf)
	const kinds = (["won", "pushed", "lost"] as const).filter((r) => results.includes(r))
	if (kinds.length > 1) return kinds.map((r) => `${results.filter((x) => x === r).length} ${r}`).join(", ")
	// Hands can all be lost for different reasons.
	return MESSAGES[outcomes.every((o) => o === outcomes[0]) ? outcomes[0] : "dealer_win"]
}

/** A blackjack as dealt. After a split, two cards that make 21 are just 21. */
const hasNatural = (gs: GameState): boolean => {
	return gs.playerHands.length === 1 && handValue(gs.playerHands[0]).blackjack
}

const outcomeOf = (hand: HandValue, dealer: HandValue, natural: boolean): Outcome => {
	if (hand.busted) return "player_bust"
	if (natural) return dealer.blackjack ? "push" : "player_blackjack"
	if (dealer.blackjack) return "dealer_blackjack"
	if (dealer.busted) return "dealer_bust"
	if (hand.total === dealer.total) return "push"
	return hand.total > dealer.total ? "player_win" : "dealer_win"
}

/** Ends the round: every hand against the dealer, on its own. */
const settle = (gs: GameState): GameState => {
	const dealer = handValue(gs.dealer)
	const natural = hasNatural(gs)
	const outcomes = gs.playerHands.map((h) => outcomeOf(handValue(h), dealer, natural))
	return { ...gs, round: "done", outcomes, message: summary(outcomes) }
}

export const startDealer = (gs: GameState): GameState => {
	if (gs.round !== "playing") return gs
	return { ...gs, round: "dealer", message: "Dealer playing…" }
}

const dealerShouldHit = (dv: HandValue, rules: GameRules): boolean => {
	if (dv.total < 17) return true
	if (dv.total > 17) return false
	return rules.dealerHitsSoft17 ? dv.soft : false
}

/** Whether the dealer takes no more cards. Against a blackjack there is nothing left to draw for. */
const dealerStands = (gs: GameState, rules: GameRules): boolean => {
	return hasNatural(gs) || !dealerShouldHit(handValue(gs.dealer), rules)
}

export const dealerStep = (gs: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	if (gs.round !== "dealer") return gs
	if (dealerStands(gs, rules)) return settle(gs)
	
	let next = gs
	let c: Card
	;[next, c] = draw(next, rules, rng)
	next = { ...next, dealer: [...next.dealer, c], message: "Dealer playing…" }
	
	return dealerStands(next, rules) ? settle(next) : next
}

const advanceHandOrDealer = (gs: GameState): GameState => {
	let i = gs.activeHand
	while (i < gs.playerHands.length) {
		const hv = handValue(gs.playerHands[i])
		if (!hv.busted && hv.total < 21 && !gs.doubled[i]) break
		i++
	}
	
	if (i < gs.playerHands.length)
		return { ...gs, activeHand: i, message: "Your move" }
	
	const anyAlive = gs.playerHands.some(h => !handValue(h).busted)
	if (!anyAlive)
		return settle(gs)
	
	return startDealer(gs)
}

export const deal = (gs: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	if (gs.round === "playing" || gs.round === "dealer") return gs
	
	let next: GameState = {
		...gs,
		discard: [...gs.discard, ...gs.playerHands.flat(), ...gs.dealer],
		playerHands: [[]],
		activeHand: 0,
		doubled: [false],
		dealer: [],
		round: "playing",
		outcomes: [],
		message: "Your move"
	}

	let c: Card
	;[next, c] = draw(next, rules, rng)
	next = { ...next, playerHands: [[c]] }
	;[next, c] = draw(next, rules, rng)
	next = { ...next, dealer: [c] }
	;[next, c] = draw(next, rules, rng)
	next = { ...next, playerHands: [[...next.playerHands[0], c]] }
	;[next, c] = draw(next, rules, rng)
	next = { ...next, dealer: [...next.dealer, c] }

	// A blackjack on either side ends the round before the player's turn.
	return hasNatural(next) || handValue(next.dealer).blackjack ? startDealer(next) : next
}

export const hit = (gs: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	if (gs.round !== "playing") return gs
	if (gs.doubled[gs.activeHand]) return gs
	
	let next = gs
	let c: Card
	;[next, c] = draw(next, rules, rng)
	
	const h = currentHand(next)
	next = setCurrentHand(next, [...h, c])
	
	const hv = handValue(currentHand(next))
	if (hv.busted || hv.total === 21) return advanceHandOrDealer(next)
	return { ...next, message: "Your move" }
}

export const stand = (gs: GameState): GameState => {
	if (gs.round !== "playing") return gs
	return advanceHandOrDealer({ ...gs, activeHand: gs.activeHand + 1 })
}

export const isTenValue = (rank: Rank): boolean => {
	return rank === "10" || rank === "J" || rank === "Q" || rank === "K"
}

/** Two cards that could be split. */
export const isPair = (hand: ReadonlyArray<Card>, rules: GameRules): boolean => {
	if (hand.length !== 2) return false
	const [a, b] = hand
	return a.rank === b.rank || (rules.allowTenValueSplit && isTenValue(a.rank) && isTenValue(b.rank))
}

const maySplit = (gs: GameState, rules: GameRules): boolean => {
	return gs.round === "playing" && gs.playerHands.length < rules.maxHands && isPair(currentHand(gs), rules)
}

export const split = (gs: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	if (!maySplit(gs, rules)) return gs
	const [a, b] = currentHand(gs)
	
	let next = gs
	let c1: Card
	let c2: Card
	;[next, c1] = draw(next, rules, rng)
	;[next, c2] = draw(next, rules, rng)
	
	const hands = next.playerHands.slice()
	const doubled = next.doubled.slice()
	
	hands[next.activeHand] = [a, c1]
	hands.splice(next.activeHand + 1, 0, [b, c2])
	
	doubled[next.activeHand] = false
	doubled.splice(next.activeHand + 1, 0, false)
	
	// A hand that makes 21 is finished, as it is after a hit.
	return advanceHandOrDealer({ ...next, playerHands: hands, doubled })
}

export const doubleDown = (gs: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	if (gs.round !== "playing") return gs
	if (gs.doubled[gs.activeHand]) return gs
	
	const h = currentHand(gs)
	if (h.length !== 2) return gs
	
	let next = gs
	let c: Card
	;[next, c] = draw(next, rules, rng)
	next = setCurrentHand(next, [...h, c])
	
	const doubled = next.doubled.slice()
	doubled[next.activeHand] = true
	next = { ...next, doubled }
	
	return advanceHandOrDealer({ ...next, activeHand: next.activeHand + 1 })
}

export const resetShoe = (_: GameState, rules: GameRules, rng: Rng = Math.random): GameState => {
	return initGame(rules, rng)
}

// ---------- Reducer + Store ----------

export type Action =
	| { type: "deal" }
	| { type: "hit" }
	| { type: "stand" }
	| { type: "split" }
	| { type: "doubleDown" }
	| { type: "startDealer" }
	| { type: "dealerStep" }
	| { type: "resetShoe" }
	| { type: "setRules"; rules: Partial<GameRules> }

const assertNever = (x: never): never => {
	throw new Error(`Unhandled action: ${JSON.stringify(x)}`)
}

export const reducer = (
	state: GameState,
	action: Action,
	rules: GameRules,
	rng: Rng = Math.random
): GameState => {
	switch (action.type) {
		case "setRules":
			return state
		case "resetShoe":
			return resetShoe(state, rules, rng)
		case "deal":
			return deal(state, rules, rng)
		case "hit":
			return hit(state, rules, rng)
		case "stand":
			return stand(state)
		case "split":
			return split(state, rules, rng)
		case "doubleDown":
			return doubleDown(state, rules, rng)
		case "startDealer":
			return startDealer(state)
		case "dealerStep":
			return dealerStep(state, rules, rng)
		default:
			return assertNever(action)
	}
}

export type BlackjackStore = Readonly<{
	state: Readable<GameState>
	rules: Readable<GameRules>
	dispatch: (action: Action) => void
	playerHandValues: Readable<HandValue[]>
	dealerValue: Readable<HandValue>
	activeHand: Readable<ReadonlyArray<Card>>
	activeValue: Readable<HandValue>
	canDeal: Readable<boolean>
	canHit: Readable<boolean>
	canStand: Readable<boolean>
	canSplit: Readable<boolean>
	canDouble: Readable<boolean>
	canDealerStep: Readable<boolean>
}>

export const createBlackjackStore = (
	initialRules: Partial<GameRules> = {},
	rng: Rng = Math.random
): BlackjackStore => {
	const rulesStore = writable<GameRules>({ ...DEFAULT_RULES, ...initialRules })
	const stateStore = writable<GameState>(initGame(get(rulesStore), rng))
	
	const dispatch = (action: Action): void => {
		if (action.type === "setRules") {
			rulesStore.update((r) => ({ ...r, ...action.rules }))
			const r = get(rulesStore)
			stateStore.update((s) => ({ ...s, message: `Rules updated (${r.decks} decks)` }))
			return
		}
		const r = get(rulesStore)
		stateStore.update((s) => reducer(s, action, r, rng))
	}
	
	const playerHandValues = derived(stateStore, ($s) => $s.playerHands.map((h) => handValue(h)))
	const dealerValue = derived(stateStore, ($s) => handValue($s.dealer))
	const activeHand = derived(stateStore, ($s) => $s.playerHands[$s.activeHand] ?? [])
	const activeValue = derived(activeHand, ($h) => handValue($h))
	
	const canDeal = derived(stateStore, ($s) => $s.round !== "playing" && $s.round !== "dealer")
	const canHit = derived(stateStore, ($s) => $s.round === "playing" && !$s.doubled[$s.activeHand])
	const canStand = derived(stateStore, ($s) => $s.round === "playing")
	
	const canSplit = derived([stateStore, rulesStore], ([$s, $r]) => maySplit($s, $r))
	
	const canDouble = derived(stateStore, ($s) => {
		if ($s.round !== "playing") return false
		if ($s.doubled[$s.activeHand]) return false
		const h = $s.playerHands[$s.activeHand] ?? []
		return h.length === 2
	})
	
	const canDealerStep = derived(stateStore, ($s) => $s.round === "dealer")
	
	return {
		state: stateStore,
		rules: rulesStore,
		dispatch,
		playerHandValues,
		dealerValue,
		activeHand,
		activeValue,
		canDeal,
		canHit,
		canStand,
		canSplit,
		canDouble,
		canDealerStep
	}
}
