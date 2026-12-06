/** How one cell of a sea should be drawn. */
export type CellLook = Readonly<{
	ship?: boolean;
	hit?: boolean;
	miss?: boolean;
	sunk?: boolean;
	preview?: "ok" | "bad" | null;
	last?: boolean;
}>;
