import type { Handle } from "@sveltejs/kit/hooks"
import { NEW_HOST, OLD_HOST } from "#lib/moved.ts"

/** What the old address serves: a page that packs up the browser's saves and moves on (see lib/moved.ts). */
const MOVED = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<title>Nanos Arcade</title>
		<style>html { background: #0b0916 }</style>
		<noscript><meta http-equiv="refresh" content="0; url=https://${NEW_HOST}" /></noscript>
		<script>
			let saves = ""
			try { saves = "=" + encodeURIComponent(JSON.stringify(localStorage)) } catch {}
			location.replace("https://${NEW_HOST}" + location.pathname + location.search + "#moved" + saves)
		</script>
	</head>
</html>
`

export const handle: Handle = ({ event, resolve }) => {
	if (event.url.hostname === OLD_HOST && !event.isDataRequest) {
		return new Response(MOVED, { headers: { "content-type": "text/html" } })
	}
	return resolve(event)
}
