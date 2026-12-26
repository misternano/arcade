<script lang="ts" module>
	import { Cpu, Globe, Users } from "@lucide/svelte"
	import type { Option } from "./Choice.svelte"

	export type Mode = "cpu" | "local" | "online"
	export type Level = "easy" | "hard"

	/** The usual people to play: the CPU, someone on the same screen, someone online. */
	export const OPPONENTS = {
		cpu: { value: "cpu", label: "vs CPU", icon: Cpu },
		local: { value: "local", label: "2 Players", icon: Users },
		online: { value: "online", label: "Online", icon: Globe }
	} as const satisfies Record<Mode, Option<Mode>>

	const LEVELS = [
		{ value: "easy", label: "Easy" },
		{ value: "hard", label: "Hard" }
	] as const
</script>

<script lang="ts" generics="M extends string | number">
	import type { Snippet } from "svelte"
	import { RotateCcw } from "@lucide/svelte"
	import type { RoomControls } from "#lib/gameRoom.svelte.ts"
	import Choice from "./Choice.svelte"
	import RoomPanel from "./RoomPanel.svelte"

	/** The controls of a game against someone: who, how good, anything of the game's own, and a new game. */
	interface Props {
		mode: M
		/** Who there is to play, from OPPONENTS or the game's own; "online" brings up the room panel. */
		modes: ReadonlyArray<Option<M>>
		onmode: (mode: M) => void
		level?: Level
		onlevel?: (level: Level) => void
		onnew: () => void
		room: RoomControls
		/** Runs after this player opens a new room. */
		oncreated?: () => void
		/** An online match is under way: these stay shut until it ends (or is forfeited, in the room panel). */
		inMatch?: boolean
		/** More choices, between the level and the new game. */
		children?: Snippet
	}

	let { mode, modes, onmode, level, onlevel, onnew, room, oncreated, inMatch = false, children }: Props = $props()
</script>

<div class="flex flex-wrap gap-2 sm:gap-3">
	<fieldset class="contents" disabled={inMatch}>
		<Choice label="Opponent" options={modes} value={mode} onpick={onmode} class="grow basis-full sm:basis-auto" />
		{#if mode === "cpu" && level && onlevel}
			<Choice label="CPU level" options={LEVELS} value={level} onpick={onlevel} class="grow" />
		{/if}
		{@render children?.()}
		{#if mode !== "online" || room.code}
			<button type="button" class="arc-btn tone-yellow h-10 grow py-0" onclick={onnew}>
				<RotateCcw size={13} strokeWidth={2.5} /> New game
			</button>
		{/if}
	</fieldset>
	{#if mode === "online"}
		<RoomPanel {room} {inMatch} onCreated={oncreated} />
	{/if}
</div>
