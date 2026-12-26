<script lang="ts">
	import { ArrowBigRight, Check, Copy, Flag, LoaderCircle, LogOut } from "@lucide/svelte"
	import { ROOM_CODE_LENGTH, normalizeRoomCode, type RoomControls } from "#lib/gameRoom.svelte.ts"

	/** Opening, joining and leaving an online room. */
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
	let copied = $state(false)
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
			copied = true
			setTimeout(() => (copied = false), 1200)
		} catch {}
	}
</script>

<div class="flex w-full flex-wrap gap-2 sm:gap-3" data-room-panel>
	{#if inMatch && confirming}
		<div class="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2" role="group" aria-label="Forfeit the match">
			<p class="grow text-xl leading-tight text-phosphor">Give up? {room.opponent?.name ?? "Your opponent"} wins.</p>
			<div class="flex grow gap-2 sm:gap-3">
				<button
					type="button"
					class="arc-btn tone-red h-10 grow py-0"
					onclick={() => {
						confirming = false
						room.forfeit()
					}}
					data-forfeit-confirm
				>
					<Flag size={13} strokeWidth={2.5} /> Forfeit
				</button>
				<button type="button" class="arc-btn arc-btn-ghost h-10 grow py-0" onclick={() => (confirming = false)}>Keep playing</button>
			</div>
		</div>
	{:else if room.code}
		<button type="button" class="arc-btn arc-btn-ghost h-10 grow py-0" onclick={copy} title="Copy room code">
			<span class="text-sm tracking-[0.3em]" data-room-code>{room.code}</span>
			{#if copied}<Check size={14} strokeWidth={3} />{:else}<Copy size={14} strokeWidth={2.5} />{/if}
		</button>
		{#if inMatch}
			<button type="button" class="arc-btn arc-btn-ghost tone-red h-10 grow py-0" onclick={() => (confirming = true)} data-forfeit>
				<Flag size={13} strokeWidth={2.5} /> Forfeit
			</button>
		{:else}
			<button type="button" class="arc-btn arc-btn-ghost tone-red h-10 grow py-0" onclick={() => room.leave()}>
				<LogOut size={13} strokeWidth={2.5} /> Leave
			</button>
		{/if}
	{:else}
		<button type="button" class="arc-btn h-10 grow py-0" onclick={create} disabled={room.connecting}>
			{#if room.connecting}<LoaderCircle size="13" class="animate-spin" />{/if}
			Create room
		</button>
		<form
			class="flex h-10 grow gap-2"
			onsubmit={(e) => {
				e.preventDefault()
				void room.join(joinCode)
			}}
		>
			<input
				class="arc-input w-30 min-w-0 grow px-3 text-center tracking-[0.35em] uppercase"
				placeholder="CODE"
				aria-label="Room code"
				value={joinCode}
				oninput={(e) => (joinCode = normalizeRoomCode(e.currentTarget.value))}
				maxlength={ROOM_CODE_LENGTH}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck={false}
			/>
			<button type="submit" class="arc-btn px-3 py-0" disabled={joinCode.length !== ROOM_CODE_LENGTH || room.connecting} aria-label="Join room">
				<ArrowBigRight size={16} strokeWidth={2.5} />
			</button>
		</form>
	{/if}

	{#if room.error}
		<p class="w-full text-center text-xl leading-tight text-neon-red" role="alert">&gt; {room.error}</p>
	{/if}
</div>
