<script lang="ts">
	interface Props {
		object: string | null;
		isHead?: boolean;
	}

	let { object, isHead = false }: Props = $props();
</script>

<div
	class={`w-[19px] md:w-[25px] aspect-square border-[0.5px] border-white/10
		${isHead
			? "bg-linear-to-b from-emerald-600 to-emerald-800 rounded-lg scale-110 scale-110 z-10"
			: object === "S"
			? "bg-linear-to-br from-green-400 to-green-600 rounded-md"
			: object === "A"
			? "bg-linear-to-br from-red-500 to-red-800 rounded-lg"
			: ""}`}
></div>
