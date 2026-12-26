import { DEBUG_KEYS, isDebugEnabled, writeStorage, type DebugGameId } from "./storage";

export type StopWatchingDebug = () => void;

const watching = new Set<() => void>();

export const watchDebugFlag = (
	game: DebugGameId,
	onChange: (enabled: boolean) => void,
	intervalMs = 1000
): StopWatchingDebug => {
	const sync = () => onChange(isDebugEnabled(game));
	sync();

	watching.add(sync);
	const timer = setInterval(sync, intervalMs);
	return () => {
		watching.delete(sync);
		clearInterval(timer);
	};
};

/** Puts every debug key back to "0", and tells the open page at once rather than at its next look. */
export const turnDebugOff = () => {
	for (const key of DEBUG_KEYS) writeStorage(key, "0");
	for (const sync of watching) sync();
};
