<script lang="ts">
	import { ArrowBigRight, Copy, Flag, LoaderCircle, LogOut } from "@lucide/svelte"
	import { ROOM_CODE_LENGTH, normalizeRoomCode, type RoomControls } from "#lib/gameRoom.svelte.ts"
	import { playerName } from "#lib/profile.ts"

	interface Props {
		room: RoomControls
		/** Runs after this player opens a new room. */
		onCreated?: () => void
		/**
		 * True while a match is under way against the opponent. Leaving is swapped for a forfeit, and the
		 * page should keep its other options shut until the match ends.
		 */
		inMatch?: boolean
	}

	let { room, onCreated, inMatch = false }: Props = $props()
	let joinCode = $state("")
	/** Forfeiting asks once more before giving the match away. */
	let confirming = $state(false)
	$effect(() => {
		if (!inMatch) confirming = false
	})

	const create = async () => {
		if (await room.create()) onCreated?.()
	}

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(room.code)
		} catch {}
	}
</script>

<div class="flex w-full flex-col items-center gap-4" data-room-panel>
	{#if room.code}
		<p class="text-center text-xl leading-tight text-dim">
			<span class="text-phosphor">{$playerName || room.name || "You"}</span>
			<span>{room.opponent ? `vs ${room.opponent.name}` : "Waiting for opponent…"}</span>
		</p>
		<div class="flex flex-wrap items-center justify-center gap-3">
			<button type="button" class="arc-btn arc-btn-ghost" onclick={copy} title="Copy room code">
				<span class="text-sm tracking-[0.3em]" data-room-code>{room.code}</span>
				<Copy size={14} strokeWidth={2.5} />
			</button>
			{#if !inMatch}
				<button type="button" class="arc-btn arc-btn-ghost tone-red" onclick={() => room.leave()}>
					<LogOut size={14} strokeWidth={2.5} /> Leave
				</button>
			{:else if !confirming}
				<button type="button" class="arc-btn arc-btn-ghost tone-red" onclick={() => (confirming = true)} data-forfeit>
					<Flag size={14} strokeWidth={2.5} /> Forfeit
				</button>
			{/if}
		</div>
		{#if inMatch && confirming}
			<div class="arc-panel tone-red animate-pop-in flex flex-col items-center gap-3 p-4 text-center" role="group" aria-label="Forfeit the match">
				<p class="text-xl leading-tight text-phosphor">Give up this match? {room.opponent?.name ?? "Your opponent"} wins.</p>
				<div class="flex flex-wrap justify-center gap-2.5">
					<button
						type="button"
						class="arc-btn tone-red"
						onclick={() => {
							confirming = false
							room.forfeit()
						}}
						data-forfeit-confirm
					>
						<Flag size={14} strokeWidth={2.5} /> Forfeit
					</button>
					<button type="button" class="arc-btn arc-btn-ghost tone-violet" onclick={() => (confirming = false)}>Keep playing</button>
				</div>
			</div>
		{:else if inMatch}
			<p class="font-pixel-label text-center text-[0.5rem] leading-loose text-faint">Match in progress · forfeit to change the game or leave</p>
		{/if}
		{#if !room.opponent}
			<p class="font-pixel-label text-center text-[0.5rem] text-faint">Share the code with a friend</p>
		{/if}
	{:else}
		<div class="flex flex-col flex-wrap items-center justify-center gap-4 sm:flex-row">
			<button type="button" class="arc-btn" onclick={create} disabled={room.connecting}>
				{#if room.connecting}<LoaderCircle size="14" class="animate-spin" />{/if}
				Create Room
			</button>
			<span class="font-pixel-label text-[0.5rem] text-faint">— or —</span>
			<form
				class="flex items-stretch gap-2"
				onsubmit={(e) => {
					e.preventDefault()
					void room.join(joinCode)
				}}
			>
				<input
					class="arc-input w-40 px-3 py-1.5 text-center tracking-[0.35em] uppercase"
					placeholder="CODE"
					aria-label="Room code"
					value={joinCode}
					oninput={(e) => (joinCode = normalizeRoomCode(e.currentTarget.value))}
					maxlength={ROOM_CODE_LENGTH}
					autocomplete="off"
					autocapitalize="characters"
					spellcheck={false}
				/>
				<button type="submit" class="arc-btn px-3" disabled={joinCode.length !== ROOM_CODE_LENGTH || room.connecting} aria-label="Join room">
					<ArrowBigRight size={16} strokeWidth={2.5} />
				</button>
			</form>
		</div>
	{/if}

	{#if room.error}
		<p class="text-center text-xl leading-tight text-neon-red" role="alert">&gt; {room.error}</p>
	{/if}
</div>
