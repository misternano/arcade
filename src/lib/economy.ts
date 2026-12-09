/**
 * What each game costs and pays, in tokens, in one place so the arcade's economy can be tuned together.
 * A "prize" is everything handed back for a win, the entry fee included: entry 10, prize 30 is +20 net.
 * Local two-player games are free and pay nothing; an online win pays a flat bonus.
 */
export type Stakes = Readonly<{ fee: number; prize: number; draw?: number }>

export const ECONOMY = {
	snake: { fee: 10, perApple: 2 },
	minesweeper: {
		beginner: { fee: 10, prize: 30 },
		intermediate: { fee: 25, prize: 100 },
		expert: { fee: 50, prize: 300 }
	} satisfies Record<string, Stakes>,
	sudoku: { fee: 20, prize: 80 } satisfies Stakes,
	tictactoe: {
		easy: { fee: 5, prize: 12, draw: 5 },
		// The hard CPU never loses, so holding it to a draw is the payday.
		hard: { fee: 10, prize: 50, draw: 18 }
	} satisfies Record<string, Stakes>,
	dotsboxes: {
		easy: { fee: 10, prize: 25, draw: 10 },
		hard: { fee: 30, prize: 100, draw: 30 }
	} satisfies Record<string, Stakes>,
	battleship: {
		easy: { fee: 10, prize: 25 },
		hard: { fee: 30, prize: 100 }
	} satisfies Record<string, Stakes>,
	bricks: { fee: 10, bricksPerToken: 4, perLevel: 15 },
	fourinarow: {
		easy: { fee: 10, prize: 25, draw: 10 },
		hard: { fee: 30, prize: 120, draw: 40 }
	} satisfies Record<string, Stakes>,
	reversi: {
		easy: { fee: 10, prize: 25, draw: 10 },
		hard: { fee: 30, prize: 120, draw: 40 }
	} satisfies Record<string, Stakes>,
	checkers: {
		easy: { fee: 10, prize: 25, draw: 10 },
		hard: { fee: 30, prize: 120, draw: 40 }
	} satisfies Record<string, Stakes>,
	chess: {
		easy: { fee: 10, prize: 30, draw: 10 },
		hard: { fee: 40, prize: 160, draw: 50 }
	} satisfies Record<string, Stakes>,
	/** By how many CPUs are at the table: more opponents, longer odds, bigger pot. */
	crazyeights: {
		1: { fee: 10, prize: 25 },
		2: { fee: 15, prize: 50 },
		3: { fee: 20, prize: 80 }
	} satisfies Record<number, Stakes>,
	/** Paid for beating a real person online; online games have no entry fee. */
	onlineWin: 20
} as const
