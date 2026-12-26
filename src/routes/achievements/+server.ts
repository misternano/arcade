/** The trophies live on the profile page now; old links still find them. */
export const GET = () => new Response(null, { status: 308, headers: { location: "/profile" } })
