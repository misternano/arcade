/**
 * One game's coin slot: whether the round on the board was paid for, played free, or not started yet,
 * and settling it once when the round ends. Pair it with the `CoinGate` overlay, which asks to insert a
 * coin (or play free) before a round starts.
 */
import { earn, spend } from "./wallet"

export type SlotState = "waiting" | "paid" | "practice"

export function coinSlot(label: string) {
	let state = $state<SlotState>("waiting")
	/** What the last round paid out, or null while it is still running (or was free). */
	let won = $state<number | null>(null)
	let settled = false
	let paidFee = 0
	/** How the previous round was played, so "play again" can repeat it in one click. */
	let last: SlotState = "waiting"

	return {
		get state() {
			return state
		},
		/** True until a coin goes in or free play is chosen. */
		get waiting() {
			return state === "waiting"
		},
		get paid() {
			return state === "paid"
		},
		get practice() {
			return state === "practice"
		},
		get won() {
			return won
		},

		/** Pays the fee and starts a paid round; false if the player cannot afford it. */
		insert(fee: number): boolean {
			if (!spend(fee, label)) return false
			paidFee = fee
			state = last = "paid"
			won = null
			settled = false
			return true
		},

		/** Starts a free round, which pays nothing. */
		free() {
			state = last = "practice"
			won = null
			settled = false
		},

		/**
		 * Ends a round, paying `amount` if it was paid for. Settles once: later calls for the same round
		 * do nothing. Returns what was paid.
		 */
		settle(amount: number): number {
			if (settled) return won ?? 0
			settled = true
			if (state !== "paid") return 0
			const paid = Math.max(0, Math.floor(amount))
			won = paid
			if (paid) earn(paid, label)
			return paid
		},

		/** Calls off a paid round that has not been played: hands the fee back and asks for a coin again. */
		cancel() {
			if (state === "paid" && !settled) earn(paidFee, `${label} refund`)
			this.reset()
		},

		/** Clears the slot for the next round, which will ask for a coin again. */
		reset() {
			state = "waiting"
			won = null
			settled = false
		},

		/**
		 * Starts the next round the way the last one was played: another coin if it was paid (and the
		 * player can still pay), free if it was free. Otherwise leaves the slot waiting.
		 */
		again(fee: number) {
			const previous = last
			this.reset()
			if (previous === "paid") this.insert(fee)
			else if (previous === "practice") this.free()
		}
	}
}

export type CoinSlot = ReturnType<typeof coinSlot>
