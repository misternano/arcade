<script lang="ts">
	import { ArrowBigRight, Copy, LoaderCircle, LogOut } from "@lucide/svelte"
	import { ROOM_CODE_LENGTH, normalizeRoomCode, type RoomControls } from "#lib/gameRoom.svelte.ts"

	interface Props {
		room: RoomControls
		/** Runs after this player opens a new room. */
		onCreated?: () => void
	}

	let { room, onCreated }: Props = $props()
	let joinCode = $state("")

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
			<span class="text-phosphor">{room.name || "You"}</span>
			<span>{room.opponent ? `vs ${room.opponent.name}` : "Waiting for opponent…"}</span>
		</p>
		<div class="flex flex-wrap items-center justify-center gap-3">
			<button type="button" class="arc-btn arc-btn-ghost" onclick={copy} title="Copy room code">
				<span class="text-sm tracking-[0.3em]" data-room-code>{room.code}</span>
				<Copy size={14} strokeWidth={2.5} />
			</button>
			<button type="button" class="arc-btn arc-btn-ghost tone-red" onclick={() => room.leave()}>
				<LogOut size={14} strokeWidth={2.5} /> Leave
			</button>
		</div>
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
