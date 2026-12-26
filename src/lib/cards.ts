/**
 * A standard 52-card deck for the card games (Crazy Eights). A card is a short code: its rank
 * (A, 2–10, J, Q, K) then its suit (S, H, D, C), such as "QH" or "10S". The arcade worker uses the same
 * codes, so a card means the same on both ends.
 */

export const SUITS = ["S", "H", "D", "C"] as const
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const
export type Suit = (typeof SUITS)[number]
export type Rank = (typeof RANKS)[number]
export type Card = string

/** \uFE0E after each keeps phones from drawing it as an emoji. */
export const SUIT_SYMBOL: Record<Suit, string> = { S: "♠\uFE0E", H: "♥\uFE0E", D: "♦\uFE0E", C: "♣\uFE0E" }
export const SUIT_NAME: Record<Suit, string> = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" }

export const rankOf = (card: Card) => card.slice(0, -1) as Rank
export const suitOf = (card: Card) => card.slice(-1) as Suit
export const isRed = (card: Card) => suitOf(card) === "H" || suitOf(card) === "D"

/** 2 low, ace high. */
export const rankValue = (card: Card) => {
	const r = rankOf(card)
	return r === "A" ? 14 : r === "K" ? 13 : r === "Q" ? 12 : r === "J" ? 11 : Number(r)
}

/** "Q♥", for status lines. */
export const cardLabel = (card: Card) => `${rankOf(card)}${SUIT_SYMBOL[suitOf(card)]}`

export const isCard = (v: unknown): v is Card =>
	typeof v === "string" && (RANKS as readonly string[]).includes(v.slice(0, -1)) && (SUITS as readonly string[]).includes(v.slice(-1))

export const fullDeck = (): Card[] => SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}`))

/** A shuffled copy (Fisher–Yates). */
export const shuffle = <T>(items: readonly T[], random: () => number = Math.random): T[] => {
	const out = items.slice()
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[out[i], out[j]] = [out[j]!, out[i]!]
	}
	return out
}
