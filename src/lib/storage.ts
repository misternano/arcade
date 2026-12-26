import { browser } from "$app/env";

type ValueOf<T> = T[keyof T];

export const STORAGE_KEYS = {
	arcade: {
		tokens: "arcade:tokens",
		/** Where the balance lived before chips were renamed tokens; read once, to carry it over. */
		legacyChips: "arcade:chips",
		casinoConsent: "arcade:casinoConsent",
		debug: "arcade:debug",
		lastGame: "arcade:lastGame",
		menu: "arcade:menu",
		name: "arcade:name",
		/** "off" hides the CRT lines; also read by the inline script in app.html. */
		crt: "arcade:crt",
		/** Set once the saves from the arcade's old address have been brought in (moved.ts). */
		moved: "arcade:moved"
	},
	games: {
		blackjack: {
			chips: "blackjack:chips",
			debug: "blackjack:debug"
		},
		minesweeper: {
			debug: "minesweeper:debug"
		},
		snake: {
			debug: "snake:debug",
			hiScore: "snake:hiScore"
		},
		sudoku: {
			debug: "sudoku:debug"
		},
		dotsboxes: {
			debug: "dotsboxes:debug",
			settings: "dotsboxes:settings"
		},
		tictactoe: {
			debug: "tictactoe:debug",
			settings: "tictactoe:settings"
		},
		battleship: {
			debug: "battleship:debug",
			settings: "battleship:settings"
		},
		horseracing: {
			debug: "horseracing:debug"
		},
		bricks: {
			debug: "bricks:debug",
			hiScore: "bricks:hiScore"
		},
		fourinarow: {
			debug: "fourinarow:debug",
			settings: "fourinarow:settings"
		},
		crazyeights: {
			debug: "crazyeights:debug",
			settings: "crazyeights:settings"
		},
		reversi: {
			debug: "reversi:debug",
			settings: "reversi:settings"
		},
		checkers: {
			debug: "checkers:debug",
			settings: "checkers:settings"
		},
		chess: {
			debug: "chess:debug",
			settings: "chess:settings"
		}
	}
} as const;

type GameStorageMap = typeof STORAGE_KEYS.games;

export type ArcadeStorageKey = ValueOf<typeof STORAGE_KEYS.arcade>;
export type GameStorageKey = { [K in keyof GameStorageMap]: ValueOf<GameStorageMap[K]> }[keyof GameStorageMap];
export type AchievementStorageKey = `achievement:${string}`;
export type AchievementProgressStorageKey = `achievement-progress:${string}`;
export type StorageKey = ArcadeStorageKey | GameStorageKey | AchievementStorageKey | AchievementProgressStorageKey;
/** Games that have a per-game debug flag. */
export type DebugGameId = { [K in keyof GameStorageMap]: "debug" extends keyof GameStorageMap[K] ? K : never }[keyof GameStorageMap];

/** Every debug key: the arcade-wide one, then each game's. */
export const DEBUG_KEYS: ReadonlyArray<StorageKey> = [
	STORAGE_KEYS.arcade.debug,
	...Object.values(STORAGE_KEYS.games).map((game) => game.debug)
];

export const achievementStorageKey = (id: string): AchievementStorageKey => {
	return `achievement:${id}`;
};

export const achievementProgressStorageKey = (id: string): AchievementProgressStorageKey => {
	return `achievement-progress:${id}`;
};

export const readStorage = (key: StorageKey): string | null => {
	if (!browser) return null;
	try {
		return localStorage.getItem(key);
	} catch (_) {
		console.error(`[Issue reading ${key}]: `, _);
		return null;
	}
};

export const writeStorage = (key: StorageKey, value: string): boolean => {
	if (!browser) return false;
	try {
		localStorage.setItem(key, value);
		return true;
	} catch (_) {
		console.error(`[Issue writing ${key}]: `, _);
		return false;
	}
};

export const readJsonStorage = <T>(key: StorageKey, fallback: T): T => {
	const raw = readStorage(key);
	if (!raw) return fallback;
	try {
		return JSON.parse(raw) as T;
	} catch (_) {
		console.error(`[Issue parsing ${key}]: `, _);
		return fallback;
	}
};

export const writeJsonStorage = (key: StorageKey, value: unknown): boolean => {
	return writeStorage(key, JSON.stringify(value));
};

export const readNumberStorage = (
	key: StorageKey,
	fallback: number,
	options: { min?: number; max?: number } = {}
): number => {
	const raw = readStorage(key);
	if (raw == null) return fallback;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed)) return fallback;
	if (options.min != null && parsed < options.min) return fallback;
	if (options.max != null && parsed > options.max) return fallback;
	return parsed;
};

export const writeNumberStorage = (key: StorageKey, value: number): boolean => {
	return writeStorage(key, String(value));
};

export const readBooleanStorage = (key: StorageKey): boolean => {
	return readStorage(key) === "1";
};

export const isDebugEnabled = (game: DebugGameId): boolean => {
	return readBooleanStorage(STORAGE_KEYS.arcade.debug) || readBooleanStorage((STORAGE_KEYS.games[game] as { debug: GameStorageKey }).debug);
};
