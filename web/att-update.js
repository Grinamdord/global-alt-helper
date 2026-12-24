// att-update.js — how much the newest ATT update changed a character's overall total (PRD-002, issue #13).
//
// WHAT: Pure module (no DOM): the shown characters (in model order) with their histories, plus the newest ATT version,
//       in; null or { from, to, character, delta, percent } out, for the newest version only. noteText turns that
//       result into the older-ATT note's sentence ("ATT 5.5.9 changed Humaan-Paladin's total by +27 (+0.2%)").
// WHY:  An older-ATT alt's totals may be slightly off until its next login; showing how big the update was on a
//       character scanned on both versions tells the player whether that matters. Standalone with plain inputs and
//       outputs, like estimate.js, so node tests cover it without a browser or the game. The size is shown only; it is
//       never applied to any total (PRD-002 out of scope).

(function (root) {
	'use strict';

	// WHAT: One character's update size, or null when it doesn't qualify.
	//       `history` = time-sorted points { t, progress, total, percent, attVersion? } (model.js historyOf), where
	//       attVersion is present only where the addon recorded a version change; a point without it is on the same
	//       version as the nearest earlier point that has one, and before any such point the version is unknown.
	// WHY:  The size is the change between the last snapshot before the newest version and the first one on it. That
	//       earlier snapshot must be on a known, different version: with an unknown version there it could already have
	//       been on the newest one, and the difference would be ordinary collecting rather than the update.
	function sizeOf(history, newest) {
		// WHAT: The version carried forward through the history (undefined until the first recorded one).
		let version;
		// WHAT: The previous point and the version it was on. WHY: The pair straddling the change is what's measured.
		let prev = null, prevVersion;
		for (const point of history || []) {
			if (point && typeof point.attVersion === 'string') version = point.attVersion;
			if (version === newest) {
				// WHAT: First point on the newest version: qualifies only when the point before it had a known, other version.
				// WHY:  Only the first point on the newest version is measured; later ones include collecting since then.
				if (!prev || prevVersion === undefined) return null;
				const delta = point.total - prev.total;
				// WHAT: Percent of the old total; null when the old total is 0. WHY: Avoids dividing by zero.
				const percent = prev.total ? delta / prev.total * 100 : null;
				return { from: prevVersion, to: newest, delta, percent };
			}
			prev = point;
			prevVersion = version;
		}
		return null;
	}

	// WHAT: The newest ATT update's size: the first character (in the given order) whose history qualifies (sizeOf),
	//       as { from, to, character, delta, percent }; null without a newest version or a qualifying character.
	//       `chars` = [{ name, history }] (model.js characters; only shown ones should be passed).
	// WHY:  PRD-002: when several characters qualify, one is chosen predictably (the first by character order) and the
	//       rest are ignored, so the note never jumps between characters on a redraw.
	function updateSize(chars, newest) {
		if (!newest) return null;
		for (const ch of chars || []) {
			const size = sizeOf(ch && ch.history, newest);
			if (size) return { from: size.from, to: size.to, character: ch.name, delta: size.delta, percent: size.percent };
		}
		return null;
	}

	// WHAT: "ATT 5.5.9 changed Humaan-Paladin's total by +27 (+0.2%)" from updateSize's result; '' when it is null.
	//       The count is signed with thousands separators (toLocaleString, as elsewhere on the dashboard); the percent is
	//       signed with one decimal, taking the count's sign so "-1 (-0.0%)" never reads as a gain. No percent part when
	//       the old total was 0.
	// WHY:  One place builds the sentence, so the note and its tests read the same; zero reads "by 0 (0.0%)".
	function noteText(size) {
		if (!size) return '';
		const sign = size.delta > 0 ? '+' : size.delta < 0 ? '-' : '';
		const count = sign + Math.abs(size.delta).toLocaleString();
		const pct = size.percent == null ? '' : ` (${sign}${Math.abs(size.percent).toFixed(1)}%)`;
		return `ATT ${size.to} changed ${size.character}'s total by ${count}${pct}`;
	}

	const api = { updateSize, noteText };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttUpdate = api;
})(typeof window !== 'undefined' ? window : globalThis);
