/**
 * The casino warning: before a player's first casino game (Blackjack, Horse Racing), they agree that it
 * is simulated gambling with play money, or decline. Their answer is kept in localStorage; declining keeps
 * every casino game closed until they change it.
 */
import { browser } from "$app/env"
import { writable } from "svelte/store"
import { GAMES, normalizePathname, type GameMeta } from "./game"
import { readStorage, STORAGE_KEYS, writeStorage } from "./storage"

export type CasinoConsent = "agree" | "disagree"

const read = (): CasinoConsent | null => {
	const v = readStorage(STORAGE_KEYS.arcade.casinoConsent)
	return v === "agree" || v === "disagree" ? v : null
}

/** The player's answer, or null if they have not been asked yet. Read it only once mounted. */
export const casinoConsent = writable<CasinoConsent | null>(null, (set) => {
	set(read())
	if (!browser) return
	const onStorage = (e: StorageEvent) => {
		if (e.key === STORAGE_KEYS.arcade.casinoConsent) set(read())
	}
	window.addEventListener("storage", onStorage)
	return () => window.removeEventListener("storage", onStorage)
})

export const setCasinoConsent = (value: CasinoConsent) => {
	writeStorage(STORAGE_KEYS.arcade.casinoConsent, value)
	casinoConsent.set(value)
}

/** The casino game at this path, if it is one. */
export const casinoGameAt = (pathname: string): GameMeta | null => {
	const p = normalizePathname(pathname)
	return GAMES.find((g) => g.group === "casino" && g.path === p) ?? null
}

/** Every casino game's name, for the warning's wording. */
export const casinoNames = () => GAMES.filter((g) => g.group === "casino").map((g) => g.name)
