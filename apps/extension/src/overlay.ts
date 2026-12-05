// The MoosPause overlay: breathe -> question -> one sentence -> Continue / Leave it.
// Rendered in a shadow root so the shop's CSS can't break it.

import type { PurchaseCheckResponse } from "./api/types";
import {
	BREATH_MS,
	FALLBACK_QUESTION,
	LEAVE_CONFIRMATION_MS,
	MIN_REASON_LENGTH,
} from "./config";
import css from "./overlay.css";

declare const MOOSPAUSE_SHADOW_MODE: ShadowRootMode;

export type OverlayResult = { decision: "continued" | "left"; reason: string };

export type OverlayOptions = {
	/** Resolves with the server's question, or null to use the fallback. */
	question: Promise<PurchaseCheckResponse | null>;
	summary: { items: string[]; total: string | null };
	showReasons?: boolean;
};

function chip(label: string, total: boolean): HTMLSpanElement {
	const el = document.createElement("span");
	el.className = total ? "chip total" : "chip";
	el.textContent = label;
	return el;
}

const TEMPLATE = `
<div class="scrim" part="scrim">
	<div class="card" role="dialog" aria-modal="true" aria-labelledby="mp-title" aria-describedby="mp-cue" tabindex="-1">
		<p class="brand" aria-hidden="true">MoosPause</p>

		<section class="breath">
			<div class="orb-wrap" aria-hidden="true">
				<svg class="ring" viewBox="0 0 168 168">
					<circle class="track" cx="84" cy="84" r="80"></circle>
					<circle class="progress" cx="84" cy="84" r="80"></circle>
				</svg>
				<div class="orb"></div>
			</div>
			<h2 class="title" id="mp-title">Take a breath.</h2>
			<p class="cue" id="mp-cue">Breathe in…</p>
		</section>

		<section class="ask" aria-live="polite">
			<div class="loading" role="status">
				<div class="shimmer" style="width: 82%"></div>
				<div class="shimmer" style="width: 58%"></div>
				<p>Looking at your goals…</p>
			</div>
			<div class="answer" hidden>
				<span class="pill" hidden></span>
				<h2 class="question" id="mp-question"></h2>
				<p class="room" hidden></p>
				<p class="last" hidden></p>
				<div class="chips item"></div>
				<div class="field">
					<label for="mp-reason">Why do you want this? One sentence is enough.</label>
					<textarea id="mp-reason" rows="3" maxlength="500" placeholder="Because…" autocomplete="off" spellcheck="true"></textarea>
					<p class="hint" id="mp-hint" aria-live="polite"></p>
				</div>
			</div>
		</section>

		<section class="done" role="status">
			<div class="check" aria-hidden="true">
				<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
			</div>
			<h2 class="title" id="mp-done">Leaving it for now.</h2>
			<p class="kept">Nice pause. It will still be here if you change your mind.</p>
		</section>

		<div class="actions">
			<button type="button" class="leave">Leave it</button>
			<button type="button" class="continue" disabled aria-describedby="mp-hint">Continue</button>
		</div>
	</div>
</div>`;

let openCount = 0;

export function isOverlayOpen(): boolean {
	return openCount > 0;
}

export function openOverlay(options: OverlayOptions): Promise<OverlayResult> {
	openCount++;
	const host = document.createElement("moospause-overlay");
	host.setAttribute(
		"style",
		"all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; display: block !important;",
	);
	const shadow = host.attachShadow({ mode: MOOSPAUSE_SHADOW_MODE });
	shadow.innerHTML = `<style>${css}</style>${TEMPLATE}`;

	const $ = <T extends Element>(sel: string) => shadow.querySelector(sel) as T;
	const scrim = $<HTMLDivElement>(".scrim");
	const card = $<HTMLDivElement>(".card");
	const cue = $<HTMLParagraphElement>(".cue");
	const loading = $<HTMLDivElement>(".loading");
	const answer = $<HTMLDivElement>(".answer");
	const pill = $<HTMLSpanElement>(".pill");
	const question = $<HTMLHeadingElement>(".question");
	const item = $<HTMLDivElement>(".item");
	const room = $<HTMLParagraphElement>(".room");
	const last = $<HTMLParagraphElement>(".last");
	const kept = $<HTMLParagraphElement>(".kept");
	const reason = $<HTMLTextAreaElement>("textarea");
	const hint = $<HTMLParagraphElement>(".hint");
	const leaveBtn = $<HTMLButtonElement>(".leave");
	const continueBtn = $<HTMLButtonElement>(".continue");

	card.style.setProperty("--breath", `${BREATH_MS}ms`);
	for (const label of options.summary.items) item.append(chip(label, false));
	if (options.summary.total) item.append(chip(options.summary.total, true));

	const previousFocus = document.activeElement as HTMLElement | null;
	const previousOverflow = document.documentElement.style.overflow;
	document.documentElement.style.overflow = "hidden";
	document.documentElement.appendChild(host);
	card.focus();

	let breathDone = false;
	let questionShown = false;
	let finished = false;
	const timers: number[] = [];
	const later = (fn: () => void, ms: number) =>
		timers.push(window.setTimeout(fn, ms));

	later(() => {
		cue.textContent = "…and out.";
	}, BREATH_MS / 2);
	later(() => {
		breathDone = true;
		card.classList.add("asking");
		card.setAttribute("aria-labelledby", "mp-question");
		card.removeAttribute("aria-describedby");
		if (questionShown) reason.focus();
		else card.focus();
		update();
	}, BREATH_MS);

	options.question.then((res) => {
		if (finished) return;
		question.textContent = res?.question || FALLBACK_QUESTION;
		if (res?.alignment === "aligned") {
			pill.textContent = res.goalWords
				? `Fits ${res.goalWords}`
				: "Fits your goals";
			pill.className = "pill aligned";
			pill.hidden = false;
		} else if (res?.alignment === "off_goal") {
			pill.textContent = "Just checking in";
			pill.className = "pill off_goal";
			pill.hidden = false;
		}
		if (res?.roomLine) {
			room.textContent = res.roomLine;
			room.hidden = false;
		}
		const earlier =
			options.showReasons === false ? undefined : res?.lastReasons?.[0];
		if (earlier?.reason) {
			last.textContent = `Last time you wrote: “${earlier.reason}” (you ${earlier.decision === "left" ? "left it" : "went ahead"}).`;
			last.hidden = false;
		}
		if (res?.keptLine) kept.textContent = res.keptLine;
		loading.hidden = true;
		answer.hidden = false;
		questionShown = true;
		if (breathDone) reason.focus();
		update();
	});

	function reasonOk(): boolean {
		return reason.value.trim().length >= MIN_REASON_LENGTH;
	}

	function update(): void {
		continueBtn.disabled = !(breathDone && questionShown && reasonOk());
		if (!breathDone) hint.textContent = "";
		else if (!reasonOk())
			hint.textContent = reason.value.trim()
				? "A few more words, then you can continue."
				: "Write a short sentence to continue.";
		else hint.textContent = "";
	}

	reason.addEventListener("input", update);

	return new Promise<OverlayResult>((resolve) => {
		function close(): void {
			for (const t of timers) clearTimeout(t);
			scrim.classList.add("closing");
			window.setTimeout(() => {
				host.remove();
				document.documentElement.style.overflow = previousOverflow;
				openCount--;
			}, 180);
		}

		function onContinue(): void {
			if (finished || continueBtn.disabled) return;
			finished = true;
			// Remove immediately so the replayed click lands on the page.
			host.remove();
			document.documentElement.style.overflow = previousOverflow;
			for (const t of timers) clearTimeout(t);
			openCount--;
			resolve({ decision: "continued", reason: reason.value.trim() });
		}

		function onLeave(): void {
			if (finished) return;
			finished = true;
			for (const t of timers) clearTimeout(t);
			card.classList.remove("asking");
			card.classList.add("left");
			card.setAttribute("aria-labelledby", "mp-done");
			card.focus();
			resolve({ decision: "left", reason: reason.value.trim() });
			let dismissed = false;
			const auto = window.setTimeout(dismiss, LEAVE_CONFIRMATION_MS);
			function dismiss(): void {
				if (dismissed) return;
				dismissed = true;
				clearTimeout(auto);
				close();
				previousFocus?.focus?.({ preventScroll: true });
			}
			// Deferred so the click/key that chose "Leave it" doesn't also dismiss.
			window.setTimeout(() => {
				scrim.addEventListener("click", dismiss);
				card.addEventListener("keydown", (e) => {
					if (e.key === "Escape" || e.key === "Enter") dismiss();
				});
			}, 0);
		}

		continueBtn.addEventListener("click", onContinue);
		leaveBtn.addEventListener("click", onLeave);
		reason.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.shiftKey) {
				e.preventDefault();
				onContinue();
			}
		});

		card.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && !finished) {
				e.preventDefault();
				onLeave();
			} else if (e.key === "Tab") {
				trapFocus(e);
			}
		});

		// Keep keyboard and pointer events inside the overlay from reaching the shop.
		for (const type of [
			"keydown",
			"keyup",
			"keypress",
			"click",
			"mousedown",
			"pointerdown",
			"wheel",
			"touchmove",
		]) {
			shadow.addEventListener(type, (e) => e.stopPropagation());
		}
	});

	function trapFocus(e: KeyboardEvent): void {
		const focusables = [reason, leaveBtn, continueBtn].filter(
			(el) =>
				!(el as HTMLButtonElement).disabled && el.getClientRects().length > 0,
		);
		if (focusables.length === 0) {
			e.preventDefault();
			return;
		}
		const first = focusables[0] as HTMLElement;
		const last = focusables[focusables.length - 1] as HTMLElement;
		const active = shadow.activeElement;
		if (e.shiftKey && (active === first || active === card || !active)) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && (active === last || !active)) {
			e.preventDefault();
			first.focus();
		} else if (!e.shiftKey && active === card) {
			e.preventDefault();
			first.focus();
		}
	}
}
