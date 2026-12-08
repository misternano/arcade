/**
 * War, for two. Each player holds half a shuffled deck face down. Both flip their top card; the higher
 * rank (ace high) takes both. A tie is a war: each puts up to three cards face down and flips another,
 * and the winner of that takes the lot. Wars can chain.
 *
 * Two lengths:
 * - quick: one pass through the deck. Won cards go to a pile and are not played again; when the hands
 *   run out, the bigger pile wins.
 * - classic: won cards are shuffled back in when a hand runs out; take every card to win. A very long
 *   game stops after `MAX_BATTLES` battles, and the player holding more cards wins.
 *
 * Pure and deterministic given `random`: the arcade worker's `war` rooms run this same code.
 */
import { fullDeck, rankValue, shuffle, type Card } from "#lib/cards.ts"

export type Player = 0 | 1
export type Mode = "quick" | "classic"
type Pair<T> = [T, T]

export const MAX_BATTLES = 400
const WAR_DOWN = 3

export type Battle = {
	/** Each player's face-up cards, in order: one, plus one more for every war. */
	up: Pair<Card[]>
	/** How many cards each player put in face down. */
	down: Pair<number>
	/** Who took the pot; null when it was handed back (both ran out mid-war). */
	winner: Player | null
	/** How many wars the battle went through. */
	wars: number
	/** Cards in the pot. */
	pot: number
}

export type WarState = {
	mode: Mode
	hands: Pair<Card[]>
	/** Cards each player has won and not yet played again. */
	won: Pair<Card[]>
	/** Who has flipped for the next battle. */
	flipped: Pair<boolean>
	battles: number
	last: Battle | null
	winner: Player | "draw" | null
	/** The player who gave the game up, if it ended that way. */
	forfeit: Player | null
}

export const other = (p: Player): Player => (p === 0 ? 1 : 0)

/** Every card a player holds: hand and won pile. */
export const total = (s: WarState, p: Player) => s.hands[p].length + s.won[p].length

export const newWar = (mode: Mode, random: () => number = Math.random): WarState => {
	const deck = shuffle(fullDeck(), random)
	return {
		mode,
		hands: [deck.slice(0, 26), deck.slice(26)],
		won: [[], []],
		flipped: [false, false],
		battles: 0,
		last: null,
		winner: null,
		forfeit: null
	}
}

/** Plays one battle (with any wars) from both players' hands. Returns the new state. */
const battle = (s: WarState, random: () => number): WarState => {
	const hands: Pair<Card[]> = [s.hands[0].slice(), s.hands[1].slice()]
	const won: Pair<Card[]> = [s.won[0].slice(), s.won[1].slice()]
	const classic = s.mode === "classic"

	const available = (p: Player) => hands[p].length + (classic ? won[p].length : 0)
	const take = (p: Player): Card | null => {
		if (!hands[p].length && classic && won[p].length) {
			hands[p] = shuffle(won[p], random)
			won[p] = []
		}
		return hands[p].shift() ?? null
	}

	const up: Pair<Card[]> = [[], []]
	const down: Pair<number> = [0, 0]
	const potBy: Pair<Card[]> = [[], []]
	let wars = 0
	let winner: Player | null

	for (;;) {
		const a = take(0)
		const b = take(1)
		if (a) {
			up[0].push(a)
			potBy[0].push(a)
		}
		if (b) {
			up[1].push(b)
			potBy[1].push(b)
		}
		if (!a || !b) {
			// Someone couldn't answer: the other takes the pot, or it goes back if neither could.
			winner = a ? 0 : b ? 1 : null
			break
		}
		const diff = rankValue(a) - rankValue(b)
		if (diff !== 0) {
			winner = diff > 0 ? 0 : 1
			break
		}
		wars++
		// Up to three face down each, keeping one back to flip if they can.
		for (const p of [0, 1] as const) {
			const n = Math.min(WAR_DOWN, available(p) - 1)
			for (let i = 0; i < n; i++) {
				const c = take(p)
				if (!c) break
				potBy[p].push(c)
				down[p]++
			}
		}
	}

	const pot = potBy[0].length + potBy[1].length
	if (winner === null) {
		won[0].push(...potBy[0])
		won[1].push(...potBy[1])
	} else {
		won[winner].push(...shuffle([...potBy[0], ...potBy[1]], random))
	}

	const next: WarState = {
		...s,
		hands,
		won,
		flipped: [false, false],
		battles: s.battles + 1,
		last: { up, down, winner, wars, pot }
	}
	next.winner = result(next)
	return next
}

/** The game's result once it is decided, or null while it goes on. */
const result = (s: WarState): Player | "draw" | null => {
	const counts: Pair<number> = [total(s, 0), total(s, 1)]
	const byCount = () => (counts[0] === counts[1] ? "draw" : counts[0] > counts[1] ? 0 : 1)
	if (s.mode === "quick") return s.hands[0].length && s.hands[1].length ? null : byCount()
	if (!counts[0]) return 1
	if (!counts[1]) return 0
	return s.battles >= MAX_BATTLES ? byCount() : null
}

/**
 * A player flips. Once both have, the battle is played. Returns null if the flip isn't allowed (the
 * game is over, or they already flipped).
 */
export const flip = (s: WarState, p: Player, random: () => number = Math.random): WarState | null => {
	if (s.winner !== null || s.flipped[p]) return null
	const flipped: Pair<boolean> = [s.flipped[0], s.flipped[1]]
	flipped[p] = true
	const next = { ...s, flipped }
	return flipped[0] && flipped[1] ? battle(next, random) : next
}

/** Gives the game up: the other player wins. */
export const forfeitWar = (s: WarState, p: Player): WarState | null =>
	s.winner !== null ? null : { ...s, winner: other(p), forfeit: p }
