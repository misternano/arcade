/**
 * The arcade's move from arcade.bkclb.dev to arcade.nanos.club. Saves live in the browser, one set per
 * address, so a plain redirect would leave everyone's tokens and trophies behind. Instead the old address
 * (hooks.server.ts) sends visitors on with theirs packed into the link, after the # where no server sees
 * them, and this unpacks them on arrival.
 */
import { achievementProgressStorageKey, readStorage, STORAGE_KEYS, writeStorage, type StorageKey } from "./storage"

export const OLD_HOST = "arcade.bkclb.dev"
export const NEW_HOST = "arcade.nanos.club"

const { arcade, games } = STORAGE_KEYS
const KNOWN = new Set<string>([arcade, ...Object.values(games)].flatMap((keys) => Object.values(keys)))
const VISIT_DAYS = achievementProgressStorageKey("arcade-visit-days")

const parse = (raw: string): unknown => {
	try {
		return JSON.parse(raw)
	} catch {
		return null
	}
}

/** Whether the arcade could have saved this itself. Anyone can make up a link, so nothing else gets in. */
const genuine = (key: string, value: unknown): value is string => {
	if (typeof value !== "string") return false
	const v = parse(value) as { path?: unknown; unlockedAt?: unknown } | null
	if (key === arcade.lastGame) return typeof v?.path === "string" && /^\/[a-z]+$/.test(v.path)
	if (key.startsWith("achievement:")) return typeof v?.unlockedAt === "number" && v.unlockedAt > 0 && v.unlockedAt < 8.64e15
	if (key === VISIT_DAYS) return Array.isArray(v)
	return KNOWN.has(key) || key.startsWith("achievement-progress:")
}

/** For someone who has played at both addresses: scores and progress keep the best of the two, the rest stays as it is here. */
const better = (key: string, here: string, old: string): string => {
	if (key !== arcade.tokens && !key.endsWith(":hiScore") && !key.startsWith("achievement-progress:")) return here
	const [a, b] = [parse(here), parse(old)]
	if (typeof a === "number" && typeof b === "number") return b > a ? old : here
	if (Array.isArray(a) && Array.isArray(b)) return JSON.stringify([...new Set([...a, ...b])])
	return here
}

const unpack = (packed: string) => {
	const saves = JSON.parse(decodeURIComponent(packed)) as Record<string, unknown>
	// A balance not touched since tokens were called chips.
	saves[arcade.tokens] ??= saves[arcade.legacyChips] ?? saves[games.blackjack.chips]
	for (const [key, old] of Object.entries(saves)) {
		if (!genuine(key, old)) continue
		const here = readStorage(key as StorageKey)
		writeStorage(key as StorageKey, here === null ? old : better(key, here, old))
	}
}

let arrived = false

/** Whether this visit began at the old address. */
export const fromOldAddress = () => arrived

/** Runs before the app starts (hooks.client.ts), so everything that reads a save finds it in place. */
export const arrive = () => {
	const link = /^#moved(?:=(.*))?$/.exec(location.hash)
	if (!link) return
	arrived = true
	history.replaceState(history.state, "", location.pathname + location.search)
	// Once per browser: an old bookmark must not bring back tokens that have since been spent.
	if (!link[1] || readStorage(arcade.moved)) return
	writeStorage(arcade.moved, "1")
	try {
		unpack(link[1])
	} catch (e) {
		console.error("[Issue bringing saves over]: ", e)
	}
}
