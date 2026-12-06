<script lang="ts">
	import { Bomb, Flag } from "@lucide/svelte";
	import type { Cell } from "../lib/util";


	interface Props {
		cell: Cell;
		status: "ready" | "playing" | "won" | "lost";
		onReveal: () => void;
		onFlag: () => void;
		onChord: () => void;
		onHover?: (() => void) | undefined;
		onLeave?: (() => void) | undefined;
		/** True while the 3D layer draws the blocks, flags and mines over this square. */
		solid?: boolean;
	}

	let {
		cell,
		status,
		onReveal,
		onFlag,
		onChord,
		onHover = undefined,
		onLeave = undefined,
		solid = false
	}: Props = $props();

	const numberClass = (n: number) => {
		switch (n) {
			case 1: return "text-neon-cyan";
			case 2: return "text-neon-lime";
			case 3: return "text-neon-red";
			case 4: return "text-neon-violet";
			case 5: return "text-neon-orange";
			case 6: return "text-neon-pink";
			case 7: return "text-neon-yellow";
			default: return "text-phosphor";
		}
	};

	const handleClick = () => {
		if (cell.revealed) {
			onChord();
			return;
		}
		onReveal();
	};

	const handleContextMenu = (e: MouseEvent) => {
		e.preventDefault();
		onFlag();
	};
</script>

<button
	type="button"
	aria-label={`Cell ${cell.row + 1}, ${cell.col + 1}`}
	onclick={handleClick}
	oncontextmenu={handleContextMenu}
	data-cell={`${cell.row}-${cell.col}`}
	onmouseenter={() => onHover?.()}
	onmouseleave={() => onLeave?.()}
	onfocus={() => onHover?.()}
	onblur={() => onLeave?.()}
	class={[
		"grid size-8 place-items-center select-none md:size-9",
		cell.revealed
			? status === "lost" && cell.mine
				? "bg-neon-red/30"
				: "bg-ink"
			: "bg-panel-2 shadow-[inset_2px_2px_0_rgb(255_255_255/0.14),inset_-2px_-2px_0_rgb(0_0_0/0.45)] hover:bg-line active:shadow-none",
		!cell.revealed && status === "lost" && cell.mine ? "bg-neon-red/20" : ""
	].join(" ")}
	disabled={status === "won" || status === "lost"}
>
	{#if cell.revealed}
		{#if cell.mine && solid}
			<span class="opacity-0">*</span>
		{:else if cell.mine}
			<Bomb size={18} strokeWidth={2.5} class="text-neon-red arc-glow" />
		{:else if cell.adj > 0}
			<span class={["font-pixel text-xs leading-none md:text-sm", numberClass(cell.adj)].join(" ")}>{cell.adj}</span>
		{:else}
			<span class="opacity-0">0</span>
		{/if}
	{:else}
		{#if cell.flagged && !solid}
			<Flag size={16} strokeWidth={2.5} class="fill-neon-yellow/40 text-neon-yellow" />
		{:else}
			<span class="opacity-0">.</span>
		{/if}
	{/if}
</button>
