/**
 * The arcade's one currency: chips. Every game draws on the same balance, kept in localStorage (and in
 * step across open tabs): Blackjack and Horse Racing take bets, the other games charge an entry fee and
 * pay out for a win. Anyone who goes broke can claim a free refill, so nobody is ever locked out.
 */
import { browser } from "$app/env"
import { writable } from "svelte/store"
import { readNumberStorage, STORAGE_KEYS, writeNumberStorage } from "./storage"

/** What a new player starts with. */
export const STARTING_CHIPS = 1000
/** Below this a player counts as broke and may claim a refill... */
export const BROKE_BELOW = 25
/** ...which tops them back up to this. */
export const REFILL_TO = 500

/** A change to the balance, for the badge to show as a floating +/- tag. */
export type WalletEvent = { id: number; delta: number; label: string }

const read = (): number => {
	if (!browser) return STARTING_CHIPS
	const stored = readNumberStorage(STORAGE_KEYS.arcade.chips, Number.NaN, { min: 0 })
	if (Number.isFinite(stored)) return Math.floor(stored)
	// First visit since chips went arcade-wide: carry over a Blackjack bankroll if there is one.
	const legacy = readNumberStorage(STORAGE_KEYS.games.blackjack.chips, STARTING_CHIPS, { min: 0 })
	writeNumberStorage(STORAGE_KEYS.arcade.chips, Math.floor(legacy))
	return Math.floor(legacy)
}

/** The balance, live. Its first value on the server is a placeholder: show it only once mounted. */
export const chips = writable(STARTING_CHIPS, (set) => {
	set(read())
	if (!browser) return
	const onStorage = (e: StorageEvent) => {
		if (e.key === STORAGE_KEYS.arcade.chips) set(read())
	}
	window.addEventListener("storage", onStorage)
	return () => window.removeEventListener("storage", onStorage)
})

/** Recent changes to the balance, newest last. */
export const walletEvents = writable<WalletEvent[]>([])

let eventId = 0
const write = (next: number, delta: number, label: string) => {
	const value = Math.max(0, Math.floor(next))
	writeNumberStorage(STORAGE_KEYS.arcade.chips, value)
	chips.set(value)
	if (!delta) return
	const event = { id: ++eventId, delta, label }
	walletEvents.update((list) => [...list.slice(-3), event])
	setTimeout(() => walletEvents.update((list) => list.filter((e) => e.id !== event.id)), 1800)
}

/** The balance right now, straight from storage. */
export const balance = (): number => read()

export const canAfford = (amount: number): boolean => read() >= amount

/** Takes `amount` chips if the player has them; false (and nothing taken) if not. */
export const spend = (amount: number, label: string): boolean => {
	const amountInt = Math.floor(amount)
	if (amountInt <= 0) return true
	const now = read()
	if (now < amountInt) return false
	write(now - amountInt, -amountInt, label)
	return true
}

/** Pays the player `amount` chips. */
export const earn = (amount: number, label: string): void => {
	const amountInt = Math.floor(amount)
	if (amountInt <= 0) return
	write(read() + amountInt, amountInt, label)
}

export const isBroke = (): boolean => read() < BROKE_BELOW

/** Tops a broke player back up to {@link REFILL_TO}; returns the chips given (0 when not broke). */
export const claimRefill = (): number => {
	const now = read()
	if (now >= BROKE_BELOW) return 0
	write(REFILL_TO, REFILL_TO - now, "Free refill")
	return REFILL_TO - now
}

/** Sets the balance outright (debug only). */
export const setBalance = (value: number): void => {
	const now = read()
	write(value, Math.floor(value) - now, "Debug")
}
