export const deckLabel = (n: number) =>
	n === 0
		? "Open the questions"
		: n === 1
			? "Sort 1 question"
			: `Sort ${n} questions`;
