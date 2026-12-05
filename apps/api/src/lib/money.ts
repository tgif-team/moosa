// Money in words, the way the app shows it (docs/DESIGN.md): "5 332 Ft", a
// space between thousands, "Ft" for HUF, other currencies with their code.
// A plain space, so the numbers-in-text guard and the AI's echo of it agree.
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export function formatMoney(units: number, currency: string): string {
	const sign = units < 0 ? "-" : "";
	const abs = Math.abs(units);
	if (currency === "HUF") return `${sign}${group(String(Math.round(abs)))} Ft`;
	const [int = "0", dec = "00"] = abs.toFixed(2).split(".");
	return `${sign}${group(int)}.${dec} ${currency}`;
}
