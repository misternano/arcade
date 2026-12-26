/**
 * The arcade's one currency: tokens. Every game draws on the same balance, kept in localStorage (and in
 * step across open tabs): Blackjack and Horse Racing take bets, the other games charge an entry fee and
 * pay out for a win. Tokens are play money with no cash value. A player who runs low is topped up
 * automatically ({@link topUpIfLow}), so nobody is ever locked out.
 */
import { browser } from "$app/env"
import { writable } from "svelte/store"
import { readNumberStorage, STORAGE_KEYS, writeNumberStorage } from "./storage"

/** What a new player starts with. */
export const STARTING_TOKENS = 1000
/** Below this a player is running low and gets topped up... */
export const LOW_BELOW = 25
/** ...back to this. */
export const TOP_UP_TO = 1000

/** A change to the balance, for the badge to show as a floating +/- tag. */
export type WalletEvent = { id: number; delta: number; label: string }

const read = (): number => {
	if (!browser) return STARTING_TOKENS
	const stored = readNumberStorage(STORAGE_KEYS.arcade.tokens, Number.NaN, { min: 0 })
	if (Number.isFinite(stored)) return Math.floor(stored)
	// First visit since the rename: carry over the old chip balance (or, older still, a Blackjack bankroll).
	const chips = readNumberStorage(STORAGE_KEYS.arcade.legacyChips, Number.NaN, { min: 0 })
	const carried = Number.isFinite(chips) ? chips : readNumberStorage(STORAGE_KEYS.games.blackjack.chips, STARTING_TOKENS, { min: 0 })
	writeNumberStorage(STORAGE_KEYS.arcade.tokens, Math.floor(carried))
	return Math.floor(carried)
}

/** The balance, live. Its first value on the server is a placeholder: show it only once mounted. */
export const tokens = writable(STARTING_TOKENS, (set) => {
	set(read())
	if (!browser) return
	topUpIfLow()
	const onStorage = (e: StorageEvent) => {
		if (e.key === STORAGE_KEYS.arcade.tokens) set(read())
	}
	window.addEventListener("storage", onStorage)
	return () => window.removeEventListener("storage", onStorage)
})

/** Recent changes to the balance, newest last. */
export const walletEvents = writable<WalletEvent[]>([])

let eventId = 0
const write = (next: number, delta: number, label: string) => {
	const value = Math.max(0, Math.floor(next))
	writeNumberStorage(STORAGE_KEYS.arcade.tokens, value)
	tokens.set(value)
	if (!delta) return
	const event = { id: ++eventId, delta, label }
	walletEvents.update((list) => [...list.slice(-3), event])
	setTimeout(() => walletEvents.update((list) => list.filter((e) => e.id !== event.id)), 1800)
}

/** The balance right now, straight from storage. */
export const balance = (): number => read()

export const canAfford = (amount: number): boolean => read() >= amount

/** Takes `amount` tokens if the player has them; false (and nothing taken) if not. */
export const spend = (amount: number, label: string): boolean => {
	const amountInt = Math.floor(amount)
	if (amountInt <= 0) return true
	const now = read()
	if (now < amountInt) return false
	write(now - amountInt, -amountInt, label)
	return true
}

/** Pays the player `amount` tokens. */
export const earn = (amount: number, label: string): void => {
	const amountInt = Math.floor(amount)
	if (amountInt <= 0) return
	write(read() + amountInt, amountInt, label)
}

/** Counts automatic top-ups, so the badge can say why the balance jumped. */
export const topUps = writable(0)

/**
 * Tops a player who is running low (under {@link LOW_BELOW}) back up to {@link TOP_UP_TO}, for free.
 * Called at moments when nothing is riding on a round (the app opening, a page change, a coin slot or
 * betting table waiting for the next round), so a bet in play is never topped up mid-hand. Returns the
 * tokens given (0 when the balance was fine).
 */
export const topUpIfLow = (): number => {
	if (!browser) return 0
	const now = read()
	if (now >= LOW_BELOW) return 0
	write(TOP_UP_TO, TOP_UP_TO - now, "Top-up")
	topUps.update((n) => n + 1)
	return TOP_UP_TO - now
}

/** Sets the balance outright (debug only). */
export const setBalance = (value: number): void => {
	const now = read()
	write(value, Math.floor(value) - now, "Debug")
}
