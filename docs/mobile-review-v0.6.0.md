# Mobile review quality pass v0.6.0

- Original question IDs, answer keys, stages and curriculum mappings preserved. No storage migration.
- Desktop-only items remain in the bank and in history statistics, but are excluded from daily, wrong-answer, section, unit, chapter, preview and remediation selection. Desktop panel is read-only and contains original questions and solutions. Legacy C++ cross-subject preview questions are parked there rather than deleted.
- Daily/preview/wrong/section sessions use at most five questions; full-bank sampling at most ten; unit/chapter remediation at most two.
- Estimated seconds are heuristic metadata, not measured timings. Semantic spot edits and rule-based classification do not constitute a proof of all answer keys.
- New engineering scenarios preserve existing IDs and add four per subject.

- cpp: 351 original, 23 targeted rewrites, 15 desktop, 340 mobile, 355 total.
- python: 76 original, 19 targeted rewrites, 5 desktop, 75 mobile, 80 total.
- ai: 84 original, 24 targeted rewrites, 5 desktop, 83 mobile, 88 total.
- english: 60 original, 60 targeted rewrites, 0 desktop, 64 mobile, 64 total.
