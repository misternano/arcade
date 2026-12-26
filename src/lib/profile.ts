/**
 * The player's profile, kept in localStorage: the name shown in games instead of "You" or "User #1234",
 * and whether the screen has its CRT lines.
 */
import { browser } from "$app/env"
import { writable } from "svelte/store"
import { readStorage, STORAGE_KEYS, writeStorage } from "./storage"

export const NAME_MAX = 16

/** A typed name made fit to show: one line, single spaces, no invisible characters, not too long. */
export const cleanName = (raw: string): string => {
	const visible = raw.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trim()
	return Array.from(visible).slice(0, NAME_MAX).join("").trim()
}

/** A store that mirrors one storage key, in step across open tabs. */
const stored = <T>(key: typeof STORAGE_KEYS.arcade.name | typeof STORAGE_KEYS.arcade.crt, initial: T, read: () => T) =>
	writable<T>(initial, (set) => {
		set(read())
		if (!browser) return
		const onStorage = (e: StorageEvent) => {
			if (e.key === key) set(read())
		}
		window.addEventListener("storage", onStorage)
		return () => window.removeEventListener("storage", onStorage)
	})

const readName = () => cleanName(readStorage(STORAGE_KEYS.arcade.name) ?? "")

/** The player's chosen name, or "" if they have not set one. */
export const playerName = stored(STORAGE_KEYS.arcade.name, "", readName)

export const setPlayerName = (raw: string) => {
	const name = cleanName(raw)
	writeStorage(STORAGE_KEYS.arcade.name, name)
	playerName.set(name)
}

/** Whether the CRT lines are drawn. app.html reads the same key, to hide them before the first paint. */
export const crtLines = stored(STORAGE_KEYS.arcade.crt, true, () => readStorage(STORAGE_KEYS.arcade.crt) !== "off")

export const setCrtLines = (on: boolean) => {
	writeStorage(STORAGE_KEYS.arcade.crt, on ? "on" : "off")
	crtLines.set(on)
}
