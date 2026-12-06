<script lang="ts">
	interface Props {
		object: string | null;
		isHead?: boolean;
		/** True while the 3D layer draws the snake and apple, so this square stays empty. */
		solid?: boolean;
		id?: string;
	}

	let { object, isHead = false, solid = false, id }: Props = $props();
</script>

<div data-sq={id} data-object={object ?? undefined} class="grid aspect-square w-[16px] place-items-center border-[0.5px] border-line/25 min-[400px]:w-[17px] sm:w-[19px] md:w-[25px]">
	{#if solid}
		{#if isHead}<span data-head class="hidden"></span>{/if}
	{:else if isHead}
		<div data-head class="relative z-10 size-full border-2 border-black bg-[#d6ffbf] shadow-[0_0_10px_rgb(140_255_90/0.7)]">
			<span class="absolute top-[22%] left-[22%] size-[18%] bg-ink"></span>
			<span class="absolute top-[22%] right-[22%] size-[18%] bg-ink"></span>
		</div>
	{:else if object === "S"}
		<div class="size-[88%] bg-neon-lime shadow-[inset_-3px_-3px_0_rgb(0_0_0/0.3),inset_2px_2px_0_rgb(255_255_255/0.35)]"></div>
	{:else if object === "A"}
		<div class="size-[78%] animate-pulse bg-neon-red shadow-[inset_-3px_-3px_0_rgb(0_0_0/0.3),inset_2px_2px_0_rgb(255_255_255/0.4),0_0_10px_rgb(255_77_94/0.7)]"></div>
	{/if}
</div>
