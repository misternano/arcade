import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({
	GITHUB_TOKEN: {
		description: "Optional GitHub token for the home page's release notes (raises the API rate limit).",
		schema: (value) => value?.trim() || undefined
	}
});
