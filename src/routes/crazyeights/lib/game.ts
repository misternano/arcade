/**
 * Crazy Eights, for 2–4 players. Everyone is dealt seven; one card starts the discard pile. On your turn,
 * play a card matching the top card's suit or rank. Eights are wild: play one on anything and name the
 * suit to follow. Can't (or won't) play? Draw one: you may play that card if it fits, otherwise your
 * turn ends. First to empty their hand wins.
 *
 * With action cards on, some ranks do more:
 * - 2: the next player draws two and misses their turn.
 * - J: the next player misses their turn.
 * - Q: play reverses direction (with two players it works like a skip).
 *
 * When the deck runs out, the discards (all but the top card) are shuffled into a new one. If nobody can
 * draw or play for a whole lap, the game stops and the fewest cards wins.
 *
 * Pure and deterministic given `random`: the arcade worker's `crazyeights` rooms run this same code.
 */
import { fullDeck, rankOf, shuffle, suitOf, SUITS, type Card, type Suit } from "#lib/cards.ts"

export const HAND_SIZE = 7
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 4

export type Effect = "draw2" | "skip" | "reverse"

export type Action =
	| { kind: "play"; seat: number; card: Card; suit: Suit; effect: Effect | null; target: number | null }
	/** `played`: the drawn card fit and was kept for a play; otherwise the turn moved on. */
	| { kind: "draw"; seat: number; count: number; played: boolean }
	| { kind: "pass"; seat: number }

export type EightsState = {
	players: number
	actions: boolean
	hands: Card[][]
	deck: Card[]
	/** The discard pile; its last card is the top. */
	pile: Card[]
	/** The suit to follow: the top card's, or the one named with an eight. */
	suit: Suit
	turn: number
	direction: 1 | -1
	/** The card the player to move has just drawn, which is now the only one they may play. */
	drawn: Card | null
	winner: number | null
	/** The player who gave up, if the game ended that way. */
	forfeit: number | null
	last: Action | null
	/** Counts every action, so a screen can tell a new one from the one it has. */
	moves: number
	/** Cards each player has drawn this game (the opening deal not counted). */
	draws: number[]
	/** Turns in a row that ended with nothing played and nothing drawn: a full lap ends the game. */
	stuck: number
}

export type Result = { ok: true; state: EightsState } | { ok: false; error: string }

const isEight = (card: Card) => rankOf(card) === "8"

export const effectOf = (card: Card, actions: boolean): Effect | null => {
	if (!actions) return null
	const r = rankOf(card)
	return r === "2" ? "draw2" : r === "J" ? "skip" : r === "Q" ? "reverse" : null
}

/** Whether `card` may go on the pile now (ignoring whose turn it is). */
export const fits = (s: Pick<EightsState, "pile" | "suit">, card: Card) => {
	const top = s.pile.at(-1)
	return isEight(card) || suitOf(card) === s.suit || (top !== undefined && rankOf(card) === rankOf(top))
}

/** The cards `seat` may play right now: none off turn, only the drawn card after a draw. */
export const playable = (s: EightsState, seat: number): Card[] => {
	if (s.winner !== null || s.turn !== seat) return []
	if (s.drawn) return fits(s, s.drawn) ? [s.drawn] : []
	return s.hands[seat]!.filter((c) => fits(s, c))
}

export const step = (s: Pick<EightsState, "players" | "direction">, from: number, by = 1) =>
	(((from + s.direction * by) % s.players) + s.players) % s.players

export const newEights = (players: number, actions: boolean, starter = 0, random: () => number = Math.random): EightsState => {
	const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.floor(players)))
	const deck = shuffle(fullDeck(), random)
	const hands = Array.from({ length: n }, () => deck.splice(0, HAND_SIZE))
	// The first card up is a plain one: eights and action cards go back under the deck.
	let i = deck.findIndex((c) => !isEight(c) && !effectOf(c, actions))
	if (i < 0) i = 0
	const [top] = deck.splice(i, 1)
	return {
		players: n,
		actions,
		hands,
		deck,
		pile: [top!],
		suit: suitOf(top!),
		turn: ((starter % n) + n) % n,
		direction: 1,
		drawn: null,
		winner: null,
		forfeit: null,
		last: null,
		moves: 0,
		draws: Array<number>(n).fill(0),
		stuck: 0
	}
}

/** Takes up to `count` cards off the deck for `seat`, reshuffling the discards in if it runs out. */
const deal = (s: EightsState, seat: number, count: number, random: () => number): Card[] => {
	const got: Card[] = []
	for (let k = 0; k < count; k++) {
		if (!s.deck.length && s.pile.length > 1) {
			const top = s.pile.pop()!
			s.deck = shuffle(s.pile, random)
			s.pile = [top]
		}
		const card = s.deck.pop()
		if (!card) break
		got.push(card)
	}
	s.hands[seat] = [...s.hands[seat]!, ...got]
	s.draws[seat] = s.draws[seat]! + got.length
	return got
}

/** A copy safe to change: the arrays a move touches are copied. */
const clone = (s: EightsState): EightsState => ({
	...s,
	hands: s.hands.map((h) => h.slice()),
	deck: s.deck.slice(),
	pile: s.pile.slice(),
	draws: s.draws.slice()
})

/** Ends the game if it's been stuck for a full lap: fewest cards wins, the earliest seat on a tie. */
const checkStuck = (s: EightsState) => {
	if (s.stuck < s.players) return
	let best = 0
	for (let p = 1; p < s.players; p++) if (s.hands[p]!.length < s.hands[best]!.length) best = p
	s.winner = best
}

export const play = (state: EightsState, seat: number, card: Card, named?: Suit, random: () => number = Math.random): Result => {
	if (state.winner !== null) return { ok: false, error: "The game is over" }
	if (state.turn !== seat) return { ok: false, error: "It's not your turn" }
	if (!state.hands[seat]!.includes(card)) return { ok: false, error: "You don't have that card" }
	if (state.drawn && card !== state.drawn) return { ok: false, error: "You can only play the card you drew" }
	if (!fits(state, card)) return { ok: false, error: "That card doesn't match" }
	if (isEight(card) && !(named && SUITS.includes(named))) return { ok: false, error: "Name a suit for the eight" }

	const s = clone(state)
	s.hands[seat] = s.hands[seat]!.filter((c) => c !== card)
	s.pile.push(card)
	s.suit = isEight(card) ? named! : suitOf(card)
	s.drawn = null
	s.stuck = 0
	s.moves++
	const effect = effectOf(card, s.actions)
	let target: number | null = null

	if (!s.hands[seat]!.length) {
		s.winner = seat
		s.last = { kind: "play", seat, card, suit: s.suit, effect: null, target: null }
		return { ok: true, state: s }
	}

	if (effect === "draw2") {
		target = step(s, seat)
		deal(s, target, 2, random)
		s.turn = step(s, seat, 2)
	} else if (effect === "skip" || (effect === "reverse" && s.players === 2)) {
		target = step(s, seat)
		s.turn = step(s, seat, 2)
	} else if (effect === "reverse") {
		s.direction = s.direction === 1 ? -1 : 1
		s.turn = step(s, seat)
	} else {
		s.turn = step(s, seat)
	}
	s.last = { kind: "play", seat, card, suit: s.suit, effect, target }
	return { ok: true, state: s }
}

/** Draws one. If it fits, the player may play it (or pass); if not, or the deck is empty, the turn moves on. */
export const draw = (state: EightsState, seat: number, random: () => number = Math.random): Result => {
	if (state.winner !== null) return { ok: false, error: "The game is over" }
	if (state.turn !== seat) return { ok: false, error: "It's not your turn" }
	if (state.drawn) return { ok: false, error: "You've already drawn" }

	const s = clone(state)
	const [card] = deal(s, seat, 1, random)
	s.moves++
	const keep = card !== undefined && fits(s, card)
	s.last = { kind: "draw", seat, count: card ? 1 : 0, played: keep }
	if (keep) {
		s.drawn = card
		s.stuck = 0
		return { ok: true, state: s }
	}
	s.stuck = card ? 0 : s.stuck + 1
	s.turn = step(s, seat)
	checkStuck(s)
	return { ok: true, state: s }
}

/** Keeps the card just drawn instead of playing it. */
export const pass = (state: EightsState, seat: number): Result => {
	if (state.winner !== null) return { ok: false, error: "The game is over" }
	if (state.turn !== seat) return { ok: false, error: "It's not your turn" }
	if (!state.drawn) return { ok: false, error: "Draw a card first" }
	const s = clone(state)
	s.drawn = null
	s.moves++
	s.last = { kind: "pass", seat }
	s.turn = step(s, seat)
	return { ok: true, state: s }
}

/** Gives the game up. With two players the other wins; that's the only case the rooms use. */
export const forfeitEights = (state: EightsState, seat: number): EightsState | null =>
	state.winner !== null || state.players !== 2 ? null : { ...state, winner: step({ players: 2, direction: 1 }, seat), forfeit: seat }

/** The suit `hand` holds most of (eights aside), for naming after an eight. */
export const favouriteSuit = (hand: readonly Card[]): Suit => {
	const counts = new Map<Suit, number>(SUITS.map((x) => [x, 0]))
	for (const c of hand) if (!isEight(c)) counts.set(suitOf(c), counts.get(suitOf(c))! + 1)
	return [...SUITS].sort((a, b) => counts.get(b)! - counts.get(a)!)[0]!
}

export type CpuChoice = { kind: "play"; card: Card; suit?: Suit } | { kind: "draw" } | { kind: "pass" }

/**
 * A CPU's move: play a matching card if it has one, keeping eights for when nothing else fits. It leans
 * on action cards when the next player is close to going out, and otherwise plays into the suit it holds
 * most of. With nothing to play it draws.
 */
export const cpuChoice = (s: EightsState, seat: number, random: () => number = Math.random): CpuChoice => {
	const options = playable(s, seat)
	if (!options.length) return s.drawn ? { kind: "pass" } : { kind: "draw" }
	const hand = s.hands[seat]!
	const plain = options.filter((c) => !isEight(c))
	const nextCount = s.hands[step(s, seat)]!.length
	const suitCount = (suit: Suit) => hand.filter((c) => suitOf(c) === suit && !isEight(c)).length
	const score = (c: Card) => {
		const effect = effectOf(c, s.actions)
		let v = suitCount(suitOf(c)) + random() * 0.5
		if (effect) v += nextCount <= 2 ? 6 : effect === "draw2" ? 1.5 : 0.5
		return v
	}
	if (plain.length) {
		const card = plain.reduce((a, b) => (score(b) > score(a) ? b : a))
		return { kind: "play", card }
	}
	const eight = options[0]!
	return { kind: "play", card: eight, suit: favouriteSuit(hand.filter((c) => c !== eight)) }
}
