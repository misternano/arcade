<script lang="ts">
	import "../../app.css";
	interface Props {
		children?: import('svelte').Snippet;
	}

	let { children }: Props = $props();
</script>

<svelte:head>
	<title>BKCLB Arcade | Achievements</title>
	<link rel="icon" href="https://nanos.club/flash.png" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="arcade.bkclb.dev" />
	<meta property="og:title" content="ARCADE | Achievements" />
	<meta property="og:description" content="Track your local BKCLB Arcade achievements." />
</svelte:head>

{@render children?.()}
