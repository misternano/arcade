<script lang="ts">
	import { NotebookPen } from "@lucide/svelte";

	interface Props {
		noteMode: boolean;
		toggleNoteMode: () => void;
		onNumberSelect: (n: number) => void;
	}

	let { noteMode, toggleNoteMode, onNumberSelect }: Props = $props();
</script>

<div class="max-w-[90vw] mx-auto flex flex-wrap justify-center gap-2 mt-6 font-anton">
	{#each Array(9) as _, i}
		<button
			type="button"
			class=" flex flex-row text-2xl items-center gap-2 px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
			onclick={() => onNumberSelect(i + 1)}
		>
			{i + 1}
		</button>
	{/each}
	<button
		type="button"
		class={`flex flex-row items-center gap-2 px-2.5 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60 ${noteMode && "bg-indigo-700 ring-3"}`}
		onclick={toggleNoteMode}
		aria-pressed={noteMode}
		aria-label="Toggle note mode"
	>
		<NotebookPen size="24" />
	</button>
</div>
