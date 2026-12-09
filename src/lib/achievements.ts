import { browser } from "$app/env";
import { writable } from "svelte/store";
import { GAMES, type GameId } from "./game";
import { achievementProgressStorageKey, achievementStorageKey, readJsonStorage, readStorage, writeJsonStorage } from "./storage";

export type AchievementCategory =
	| "arcade"
	| "tictactoe"
	| "sudoku"
	| "snake"
	| "blackjack"
	| "minesweeper"
	| "dotsboxes"
	| "battleship"
	| "horseracing"
	| "bricks"
	| "fourinarow"
	| "crazyeights"
	| "reversi"
	| "checkers"
	| "chess";

export type Achievement = Readonly<{
	id: string;
	title: string;
	description: string;
	category: AchievementCategory;
}>;

export type AchievementUnlock = Readonly<{
	id: string;
	unlockedAt: number;
}>;

export type AchievementView = Achievement & Readonly<{
	unlocked: boolean;
	unlockedAt: number | null;
}>;

export type AchievementToast = Readonly<{
	id: string;
	achievementId: string;
	title: string;
	description: string;
	category: AchievementCategory;
}>;

const openGameAchievements = GAMES.map((game) => ({
	id: `open-${game.slug}`,
	title: `Open ${game.name}`,
	description: `Visit ${game.name} for the first time.`,
	category: game.slug as AchievementCategory
}));

export const ACHIEVEMENTS: Achievement[] = [
	{
		id: "first-steps",
		title: "First Steps",
		description: "Open any game.",
		category: "arcade"
	},
	{
		id: "sampler-platter",
		title: "Sampler Platter",
		description: "Open every game.",
		category: "arcade"
	},
	{
		id: "arcade-regular",
		title: "Arcade Regular",
		description: "Open the arcade on 3 different days.",
		category: "arcade"
	},
	{
		id: "full-cabinet",
		title: "Full Cabinet",
		description: "Unlock one achievement in every game.",
		category: "arcade"
	},
	{
		id: "completionist",
		title: "Completionist",
		description: "Unlock every achievement.",
		category: "arcade"
	},
	...openGameAchievements,
	{
		id: "open-faq",
		title: "Read the Fine Print",
		description: "Open an FAQ item.",
		category: "arcade"
	},
	{
		id: "open-achievements",
		title: "Trophy Case",
		description: "Open the achievements page.",
		category: "arcade"
	},
	{
		id: "win-tictactoe",
		title: "Three in a Row",
		description: "Win a game of Tic-Tac-Toe.",
		category: "tictactoe"
	},
	{
		id: "draw-tictactoe",
		title: "No Easy Squares",
		description: "Play Tic-Tac-Toe to a draw.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-center-stage",
		title: "Center Stage",
		description: "Start a Tic-Tac-Toe game by taking the center.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-corner-pocket",
		title: "Corner Pocket",
		description: "Win Tic-Tac-Toe after opening from a corner.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-block-party",
		title: "Block Party",
		description: "Block an opponent's immediate Tic-Tac-Toe win.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-forklift",
		title: "Forklift Certified",
		description: "Create two winning threats at once in Tic-Tac-Toe.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-comeback-line",
		title: "Comeback Line",
		description: "Win Tic-Tac-Toe after your opponent had two in a row.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-hard-draw",
		title: "Stalemate Machine",
		description: "Hold the Hard CPU to a draw in Tic-Tac-Toe.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-hot-seat",
		title: "Couch Clash",
		description: "Finish a two-player Tic-Tac-Toe game on one screen.",
		category: "tictactoe"
	},
	{
		id: "tictactoe-cats-game-3",
		title: "Cat's Game",
		description: "Draw 3 Tic-Tac-Toe games.",
		category: "tictactoe"
	},
	{
		id: "win-sudoku",
		title: "Grid Whisperer",
		description: "Complete a Sudoku board without conflicts.",
		category: "sudoku"
	},
	{
		id: "sudoku-first-fill",
		title: "First Fill",
		description: "Enter your first correct Sudoku number.",
		category: "sudoku"
	},
	{
		id: "sudoku-clean-board",
		title: "Clean Board",
		description: "Solve a Sudoku without ever creating a conflict.",
		category: "sudoku"
	},
	{
		id: "sudoku-pencil-brain",
		title: "Pencil Brain",
		description: "Use Sudoku notes.",
		category: "sudoku"
	},
	{
		id: "sudoku-fast-logic",
		title: "Fast Logic",
		description: "Solve a Sudoku under 10 minutes.",
		category: "sudoku"
	},
	{
		id: "sudoku-last-square",
		title: "Last Square",
		description: "Complete a Sudoku by filling the final empty cell.",
		category: "sudoku"
	},
	{
		id: "sudoku-no-eraser",
		title: "No Eraser",
		description: "Solve a Sudoku without clearing a cell.",
		category: "sudoku"
	},
	{
		id: "win-minesweeper",
		title: "Clean Sweep",
		description: "Win a game of Minesweeper.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-first-flag",
		title: "First Flag",
		description: "Place your first Minesweeper flag.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-no-flags",
		title: "No Flags Needed",
		description: "Win Minesweeper without manually placing a flag.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-speed-sweep",
		title: "Speed Sweep",
		description: "Win Beginner Minesweeper in under 60 seconds.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-one-left",
		title: "One Left",
		description: "Win Minesweeper with one mine remaining unflagged before the final reveal.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-brave-click",
		title: "Brave Click",
		description: "Reveal a safe Minesweeper tile adjacent to 3 or more mines.",
		category: "minesweeper"
	},
	{
		id: "minesweeper-perfect-sweep",
		title: "Perfect Sweep",
		description: "Win Minesweeper without resetting the board.",
		category: "minesweeper"
	},
	{
		id: "win-blackjack",
		title: "Beat the House",
		description: "Win a Blackjack round.",
		category: "blackjack"
	},
	{
		id: "blackjack-natural",
		title: "Natural 21",
		description: "Win a round with a blackjack.",
		category: "blackjack"
	},
	{
		id: "blackjack-push-it",
		title: "Push It",
		description: "Tie the dealer in Blackjack.",
		category: "blackjack"
	},
	{
		id: "blackjack-bust-proof",
		title: "Bust Proof",
		description: "Win 3 Blackjack rounds in a row without busting.",
		category: "blackjack"
	},
	{
		id: "blackjack-double-trouble",
		title: "Double Trouble",
		description: "Win a Blackjack round after doubling down.",
		category: "blackjack"
	},
	{
		id: "blackjack-hard-stop",
		title: "Hard Stop",
		description: "Stand on 17 and win in Blackjack.",
		category: "blackjack"
	},
	{
		id: "blackjack-comeback-kid",
		title: "Comeback Kid",
		description: "Drop below 500 tokens, then recover above 1,500.",
		category: "blackjack"
	},
	{
		id: "blackjack-dealer-problem",
		title: "Dealer's Problem",
		description: "Make the dealer bust 5 times total.",
		category: "blackjack"
	},
	{
		id: "win-snake",
		title: "Snake Charmer",
		description: "Reach 30 points in Snake.",
		category: "snake"
	},
	{
		id: "snake-close-call",
		title: "Close Call",
		description: "Survive a turn within one tile of yourself in Snake.",
		category: "snake"
	},
	{
		id: "snake-perfect-start",
		title: "Perfect Start",
		description: "Eat 5 food in Snake without dying.",
		category: "snake"
	},
	{
		id: "snake-tiny-appetite",
		title: "Tiny Appetite",
		description: "Score exactly 1 in Snake and lose.",
		category: "snake"
	},
	{
		id: "snake-no-brakes",
		title: "No Brakes",
		description: "Reach 30 in Snake without pausing or restarting.",
		category: "snake"
	},
	{
		id: "snake-centipede-energy",
		title: "Centipede Energy",
		description: "Reach 150 points in Snake.",
		category: "snake"
	},
	{
		id: "snake-score-50",
		title: "Snack Run",
		description: "Reach 50 points in Snake.",
		category: "snake"
	},
	{
		id: "snake-score-75",
		title: "Long Game",
		description: "Reach 75 points in Snake.",
		category: "snake"
	},
	{
		id: "snake-score-100",
		title: "Snake Master",
		description: "Reach 100 points in Snake.",
		category: "snake"
	},
	{
		id: "blackjack-chips-1500",
		title: "House Money",
		description: "Reach 1,500 tokens in Blackjack.",
		category: "blackjack"
	},
	{
		id: "blackjack-chips-5000",
		title: "Hot Table",
		description: "Reach 5,000 tokens in Blackjack.",
		category: "blackjack"
	},
	{
		id: "blackjack-chips-10000",
		title: "Whale Mode",
		description: "Reach 10,000 tokens in Blackjack.",
		category: "blackjack"
	},
	{
		id: "win-dotsboxes",
		title: "Boxed In",
		description: "Beat the CPU at Dots & Boxes.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-double",
		title: "Two for One",
		description: "Close two boxes with a single line.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-chain",
		title: "Chain Reaction",
		description: "Close 4 or more boxes in one turn.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-landslide",
		title: "Landslide",
		description: "Beat the Hard CPU by 5 or more boxes.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-big-board",
		title: "Big Board",
		description: "Beat the Hard CPU on the 5×5 board.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-even-split",
		title: "Even Split",
		description: "Finish a Dots & Boxes game in a tie.",
		category: "dotsboxes"
	},
	{
		id: "dotsboxes-hot-seat",
		title: "Hot Seat",
		description: "Finish a two-player Dots & Boxes game.",
		category: "dotsboxes"
	},
	{
		id: "win-battleship",
		title: "Admiral",
		description: "Sink the CPU's whole fleet.",
		category: "battleship"
	},
	{
		id: "battleship-first-blood",
		title: "First Blood",
		description: "Land your first Battleship hit.",
		category: "battleship"
	},
	{
		id: "battleship-hot-streak",
		title: "Hot Streak",
		description: "Land 3 hits in a row.",
		category: "battleship"
	},
	{
		id: "battleship-sharpshooter",
		title: "Sharpshooter",
		description: "Win with 60% accuracy or better.",
		category: "battleship"
	},
	{
		id: "battleship-untouchable",
		title: "Untouchable",
		description: "Beat the CPU without losing a ship.",
		category: "battleship"
	},
	{
		id: "battleship-last-ship",
		title: "Last Ship Standing",
		description: "Beat the CPU with only one ship afloat.",
		category: "battleship"
	},
	{
		id: "battleship-hard",
		title: "Fleet Admiral",
		description: "Beat the Hard CPU.",
		category: "battleship"
	},
	{
		id: "battleship-architect",
		title: "Fleet Architect",
		description: "Start a battle with a fleet you placed by hand.",
		category: "battleship"
	},
	{
		id: "battleship-pass-and-play",
		title: "Pass & Play",
		description: "Finish a two-player Battleship game.",
		category: "battleship"
	},
	{
		id: "win-horseracing",
		title: "Winner's Circle",
		description: "Win a bet on a horse race.",
		category: "horseracing"
	},
	{
		id: "horseracing-longshot",
		title: "Long Shot",
		description: "Win a Win bet at odds of 8× or more.",
		category: "horseracing"
	},
	{
		id: "horseracing-photo",
		title: "Photo Finish",
		description: "Watch a race won by a nose.",
		category: "horseracing"
	},
	{
		id: "horseracing-high-roller",
		title: "High Roller",
		description: "Stake 500 tokens or more on one race.",
		category: "horseracing"
	},
	{
		id: "horseracing-spread",
		title: "Spread the Love",
		description: "Back three different horses in one race.",
		category: "horseracing"
	},
	{
		id: "horseracing-hot-tip",
		title: "Hot Tip",
		description: "Win bets on three races in a row.",
		category: "horseracing"
	},
	{
		id: "win-bricks",
		title: "Through the Wall",
		description: "Clear a Brick Breaker level.",
		category: "bricks"
	},
	{
		id: "bricks-three",
		title: "Demolition Derby",
		description: "Clear three levels in one game.",
		category: "bricks"
	},
	{
		id: "bricks-flawless",
		title: "Not a Scratch",
		description: "Clear a level without losing a ball.",
		category: "bricks"
	},
	{
		id: "bricks-last-life",
		title: "Clutch",
		description: "Clear a level on your last ball.",
		category: "bricks"
	},
	{
		id: "bricks-multiball",
		title: "Ball Pit",
		description: "Have five balls in play at once.",
		category: "bricks"
	},
	{
		id: "bricks-century",
		title: "Century",
		description: "Break 100 bricks in one game.",
		category: "bricks"
	},
	{
		id: "bricks-demolition",
		title: "Wrecking Crew",
		description: "Break 500 bricks in all.",
		category: "bricks"
	},
	{
		id: "win-fourinarow",
		title: "Four Down",
		description: "Win a game of Four in a Row.",
		category: "fourinarow"
	},
	{
		id: "fourinarow-hard",
		title: "Gravity Wins",
		description: "Beat the hard CPU at Four in a Row.",
		category: "fourinarow"
	},
	{
		id: "fourinarow-quick",
		title: "Fast Four",
		description: "Win using six discs or fewer.",
		category: "fourinarow"
	},
	{
		id: "fourinarow-diagonal",
		title: "On the Slant",
		description: "Win with a diagonal line.",
		category: "fourinarow"
	},
	{
		id: "fourinarow-full",
		title: "Packed House",
		description: "Fill the whole rack without a winner.",
		category: "fourinarow"
	},
	{
		id: "fourinarow-hot-seat",
		title: "Stacked Deck",
		description: "Finish a two-player game on one screen.",
		category: "fourinarow"
	},
	{
		id: "win-crazyeights",
		title: "Out of Cards",
		description: "Win a game of Crazy Eights.",
		category: "crazyeights"
	},
	{
		id: "crazyeights-table",
		title: "Full Table",
		description: "Beat three CPUs at once.",
		category: "crazyeights"
	},
	{
		id: "crazyeights-wild-finish",
		title: "Wild Finish",
		description: "Go out on an eight.",
		category: "crazyeights"
	},
	{
		id: "crazyeights-pile-on",
		title: "Pile On",
		description: "Make someone draw two.",
		category: "crazyeights"
	},
	{
		id: "crazyeights-no-draw",
		title: "Clean Hands",
		description: "Win without drawing a single card.",
		category: "crazyeights"
	},
	{
		id: "win-reversi",
		title: "Flipped Out",
		description: "Win a game of Reversi.",
		category: "reversi"
	},
	{
		id: "reversi-hard",
		title: "Disc Jockey",
		description: "Beat the hard CPU at Reversi.",
		category: "reversi"
	},
	{
		id: "reversi-corners",
		title: "Four Corners",
		description: "Win holding all four corners.",
		category: "reversi"
	},
	{
		id: "reversi-wipeout",
		title: "Wipeout",
		description: "Win with none of their discs left on the board.",
		category: "reversi"
	},
	{
		id: "reversi-avalanche",
		title: "Avalanche",
		description: "Flip 8 or more discs in one move.",
		category: "reversi"
	},
	{
		id: "reversi-hot-seat",
		title: "Table for Two",
		description: "Finish a two-player game of Reversi on one screen.",
		category: "reversi"
	},
	{
		id: "win-checkers",
		title: "King Me",
		description: "Win a game of Checkers.",
		category: "checkers"
	},
	{
		id: "checkers-hard",
		title: "Board Boss",
		description: "Beat the hard CPU at Checkers.",
		category: "checkers"
	},
	{
		id: "checkers-crown",
		title: "Crowned",
		description: "Get one of your pieces crowned.",
		category: "checkers"
	},
	{
		id: "checkers-double",
		title: "Double Jump",
		description: "Take two pieces in one move.",
		category: "checkers"
	},
	{
		id: "checkers-triple",
		title: "Hat Trick",
		description: "Take three or more pieces in one move.",
		category: "checkers"
	},
	{
		id: "checkers-flawless",
		title: "Clean Slate",
		description: "Win without losing a single piece.",
		category: "checkers"
	},
	{
		id: "checkers-hot-seat",
		title: "Kitchen Table",
		description: "Finish a two-player game of Checkers on one screen.",
		category: "checkers"
	},
	{
		id: "win-chess",
		title: "Checkmate",
		description: "Win a game of Chess.",
		category: "chess"
	},
	{
		id: "chess-hard",
		title: "Grandmaster",
		description: "Beat the hard CPU at Chess.",
		category: "chess"
	},
	{
		id: "chess-castle",
		title: "Castle Keep",
		description: "Castle your king.",
		category: "chess"
	},
	{
		id: "chess-en-passant",
		title: "En Passant",
		description: "Take a pawn en passant.",
		category: "chess"
	},
	{
		id: "chess-promote",
		title: "Promotion",
		description: "Promote a pawn.",
		category: "chess"
	},
	{
		id: "chess-knight-promo",
		title: "Knight Time",
		description: "Promote a pawn to a knight.",
		category: "chess"
	},
	{
		id: "chess-blitz",
		title: "Blitz",
		description: "Win a game of Chess in 25 moves or fewer.",
		category: "chess"
	},
	{
		id: "chess-hot-seat",
		title: "Over the Board",
		description: "Finish a two-player game of Chess on one screen.",
		category: "chess"
	}
];

const byId = new Map(ACHIEVEMENTS.map((achievement) => [achievement.id, achievement]));
const gameCategories: AchievementCategory[] = ["tictactoe", "sudoku", "snake", "blackjack", "minesweeper", "dotsboxes", "battleship", "horseracing", "bricks", "fourinarow", "crazyeights", "reversi", "checkers", "chess"];

export const readAchievement = (id: string): AchievementUnlock | null => {
	return readJsonStorage<AchievementUnlock | null>(achievementStorageKey(id), null);
};

const readProgress = <T>(id: string, fallback: T): T => {
	return readJsonStorage<T>(achievementProgressStorageKey(id), fallback);
};

const writeProgress = (id: string, value: unknown): boolean => {
	return writeJsonStorage(achievementProgressStorageKey(id), value);
};

const isUnlocked = (id: string): boolean => {
	return Boolean(readStorage(achievementStorageKey(id)));
};

const checkMetaAchievements = (): void => {
	if (!isUnlocked("sampler-platter") && GAMES.every((game) => isUnlocked(`open-${game.slug}`))) {
		unlockAchievement("sampler-platter");
	}

	if (
		!isUnlocked("full-cabinet") &&
		gameCategories.every((category) =>
			ACHIEVEMENTS.some((achievement) => achievement.category === category && isUnlocked(achievement.id))
		)
	) {
		unlockAchievement("full-cabinet");
	}

	if (
		!isUnlocked("completionist") &&
		ACHIEVEMENTS.every((achievement) => achievement.id === "completionist" || isUnlocked(achievement.id))
	) {
		unlockAchievement("completionist");
	}
};

export const achievementViews = (): AchievementView[] => {
	return ACHIEVEMENTS.map((achievement) => {
		const unlock = readAchievement(achievement.id);
		return {
			...achievement,
			unlocked: Boolean(unlock),
			unlockedAt: unlock?.unlockedAt ?? null
		};
	});
};

export const achievements = writable<AchievementView[]>(
	browser
		? achievementViews()
		: ACHIEVEMENTS.map((achievement) => ({ ...achievement, unlocked: false, unlockedAt: null }))
);

export const achievementToasts = writable<AchievementToast[]>([]);

export const refreshAchievements = (): void => {
	achievements.set(achievementViews());
};

export const dismissAchievementToast = (id: string): void => {
	achievementToasts.update((toasts) => toasts.filter((toast) => toast.id !== id));
};

const queueAchievementToast = (achievement: Achievement): void => {
	if (!browser) return;
	const id = `${achievement.id}:${Date.now()}`;
	achievementToasts.update((toasts) => [
		...toasts.slice(-2),
		{
			id,
			achievementId: achievement.id,
			title: achievement.title,
			description: achievement.description,
			category: achievement.category
		}
	]);
	setTimeout(() => dismissAchievementToast(id), 4200);
};

export const unlockAchievement = (id: string): boolean => {
	const achievement = byId.get(id);
	if (!achievement) return false;
	if (readStorage(achievementStorageKey(id))) return false;

	const unlocked = writeJsonStorage(achievementStorageKey(id), { id, unlockedAt: Date.now() });
	if (unlocked) {
		refreshAchievements();
		queueAchievementToast(achievement);
		if (id !== "completionist") checkMetaAchievements();
	}
	return unlocked;
};

export const unlockGameOpened = (game: GameId): boolean => {
	unlockAchievement("first-steps");
	return unlockAchievement(`open-${game}`);
};

export const recordArcadeVisit = (date = new Date()): void => {
	if (!browser) return;
	const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
	const days = readProgress<string[]>("arcade-visit-days", []);
	if (!days.includes(day)) writeProgress("arcade-visit-days", [...days, day]);
	if (readProgress<string[]>("arcade-visit-days", []).length >= 3) unlockAchievement("arcade-regular");
};

export const unlockSnakeScoreAchievements = (score: number): void => {
	if (score >= 5) unlockAchievement("snake-perfect-start");
	if (score >= 30) unlockAchievement("win-snake");
	if (score >= 50) unlockAchievement("snake-score-50");
	if (score >= 75) unlockAchievement("snake-score-75");
	if (score >= 100) unlockAchievement("snake-score-100");
	if (score >= 150) unlockAchievement("snake-centipede-energy");
};

export const unlockBlackjackTokenAchievements = (tokens: number): void => {
	if (tokens >= 1500) unlockAchievement("blackjack-chips-1500");
	if (tokens >= 5000) unlockAchievement("blackjack-chips-5000");
	if (tokens >= 10000) unlockAchievement("blackjack-chips-10000");
};

export const incrementAchievementProgress = (id: string, target: number, achievementId: string): number => {
	const next = readProgress<number>(id, 0) + 1;
	writeProgress(id, next);
	if (next >= target) unlockAchievement(achievementId);
	return next;
};

export const markAchievementProgress = (id: string, value = true): void => {
	writeProgress(id, value);
};

export const readAchievementProgress = <T>(id: string, fallback: T): T => {
	return readProgress<T>(id, fallback);
};

export const unlockedCount = (): number => {
	return ACHIEVEMENTS.reduce((count, achievement) => count + (readStorage(achievementStorageKey(achievement.id)) ? 1 : 0), 0);
};
