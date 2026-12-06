import { watchDebugFlag } from "./debug"
import type { DebugGameId } from "./storage"

/**
 * The game's debug flag (`<game>:debug` or `arcade:debug` set to "1" in localStorage), kept in sync while
 * the page is open. Call it while a component is being set up.
 */
export const debugFlag = (game: DebugGameId) => {
	let on = $state(false)
	$effect(() => watchDebugFlag(game, (next) => (on = next)))
	return {
		get on() {
			return on
		}
	}
}
