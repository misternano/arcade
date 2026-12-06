<script lang="ts">
	import { NotebookPen } from "@lucide/svelte";

	interface Props {
		noteMode: boolean;
		toggleNoteMode: () => void;
		onNumberSelect: (n: number) => void;
	}

	let { noteMode, toggleNoteMode, onNumberSelect }: Props = $props();

	const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
</script>

<div class="mx-auto mt-8 grid w-fit grid-cols-5 gap-3 sm:grid-cols-10">
	{#each DIGITS as d (d)}
		<button
			type="button"
			class="arc-btn tone-violet size-12 p-0 text-sm"
			onclick={() => onNumberSelect(d)}
		>
			{d}
		</button>
	{/each}
	<button
		type="button"
		class={`arc-btn size-12 p-0 ${noteMode ? "tone-yellow" : "arc-btn-ghost tone-yellow"}`}
		onclick={toggleNoteMode}
		aria-pressed={noteMode}
		aria-label="Toggle note mode"
		title="Notes"
	>
		<NotebookPen size="20" strokeWidth={2.5} />
	</button>
</div>
