# Consolidated completion plan / EIKEN QUEST
Status: integration plan, not a release. The user's approved rarity names are recorded below. Threshold values are proposed, pending play-balance verification.

## Editorial completion status (2026-12-07)
All nine expansion JSON files now contain the required editorial fields and are marked editor-reviewed-pending-* rather than raw drafts. Chat has performed an editorial pass; independent linguistic quality assurance remains recommended. Merge the reviewed files instead of recreating them. A read-back structural check against the current Game.validateQuestions/validateReading/validateWriting field requirements verified 2,506 questions across all normal banks plus five mock forms and the final trial, including 2,574 distinct IDs (passage IDs included), zero duplicate IDs, zero exact matching content within corresponding modes and zero detected field/choice/word-count errors. This is a data-only check, not execution of node --test or an application/browser test.
- Reading: 50 passages / 134 questions, 17 notice, 16 email, 17 story.
- Writing: 50 email + 50 opinion; all model answers passed existing word-count rule.
- Contextual: 150; listening: 100 per part; mock03–05: each 62.
- New mock scenes have reserved IDs m03-01..10, m04-01..10, m05-01..10 and sceneDescription. Artwork is not created.
- drafts/equipment-balance.json records 53 proposed threshold changes against the existing equipment blob, full candidate item list and approved visible rarity labels. The candidate is not production data. Its probability estimates highlight perfect-score bottlenecks; they are not a play simulation.
Known editorial examples lx3-081, cvx099 and cvx127 have been revised. Review semantic ambiguity/near-duplicates and grading level in the final pass; no need to redo all basic JSON enrichment.

## Materials
Keep every existing production ID and content unless a concrete defect is documented. Use the new draft IDs for new items. Do not replace formal saves, erase obtained equipment, or publish incomplete materials.
- data/vocabulary.json: 1000 (800 words, 200 idioms), data/grammar.json: 300, data/conversation.json: 150: already expanded.
- drafts/contextual-expansion.json: +135 -> 150.
- drafts/reading-expansion.json: +39 passages / 104 questions -> 50 passages / 134 questions at draft count.
- drafts/writing-expansion.json: +36 email and +36 opinion -> 50 each.
- drafts/listening-part1-expansion.json, listening-part2-expansion.json, listening-part3-expansion.json: +85 each -> 100 each, 300 total.
- drafts/mock03-expansion.json, mock04-expansion.json, mock05-expansion.json: 62 questions each (15 contextual, 5 conversation, 10 reading across 2/3/5-question passages, 2 writing, 30 listening across 10/10/10).
- Preserve mock01, mock02, final-exam. Independent forms must not reuse normal bank items.

## Editorial gates
Add all missing grade/category/difficulty/choices/translations/explanations/checkpoints and verify English, Japanese, contextual answer uniqueness, distractor plausibility, answer-position distribution, level and passage lengths. Writing samples must use the existing Game.countWords rule: 15–25 email, 25–35 opinion. Do not copy official past exams. Retain whole reading passages. Exact duplicate scan across contextual, conversation, reading, writing, listening and 6 dedicated exam forms passed (1274 distinct IDs), but this is not a semantic or grammatical review.
The three previously identified draft issues have been revised. Treat all reviewed drafts as non-production until integrated and tested.

## Runtime / audio
Normal learning: retain existing priority-aware Fisher-Yates selection and shuffled choices; normal listening 4/3/3. Reading: keep a passage and its questions together. Practice exam: random 15 contextual, 5 conversation, reading 10, one email, one opinion, listening 10/10/10. Dedicated mocks and final: fixed forms. Add mock03–05 to app loading, launch UI, audio indexes, service worker and tests. Add 30 distinct meaningful Part 1 scene illustrations with stable IDs to mock-scenes.svg. Preserve all old scenes.
Existing normal Part 1 permutation implementation implies 680 additional normal MP3s, plus 90 new mock MP3s. Keep male rms/awb, rate 0.90, 96 kbps, dialogue gap 0.42s, offline and audio-stop behavior. Reuse existing audio only if exact source and playback order match. Consider deduplicated clips only if actual iPhone offline, audio timing, permutation correctness and continuous playback are fully validated; otherwise keep existing implementation. Report actual total download bytes and startup/offline readiness, not speculative performance.

## Rarity
Approved visible mapping: normal -> N / NORMAL; rare -> R / RARE; epic -> SR / Special Rare; legendary -> SSR / Super Special Rare; mythic -> UR / ULTIMATE Rare; ultimate -> GR / GOD Rare. Preserve internal keys, IDs, names, rarity distribution 30/30/20/15/5/1, sprites and unlocked records. Update all visible labels, filters, accessibility names and rewards consistently. Existing GR hidden until normal 100 achieved. No new spoilers.

## Balance
Only apply harder conditions after all required banks are available. Preserve earned items and actual historical counters. Keep first-session rewards frequent, no missed-day penalty, no forced 100% coverage. Previous proposed thresholds by ID, unchanged unless listed:
eq006=150,007=30,008=900,009=650,010=80;
eq012=20,014=60,015=15,017=150,018=50,020=300;
eq023=10,024=25,027=50,028=75,030=100;
eq034=10,036=20,038=35,040=50.
Now that contextual bank expands to 150, propose eq031=3,033=8,035=15,037=25,039=40 (new proposal, not user-approved individually).
eq043=10,044=15,045=15,047=40,048=10,050=75;
eq053=5,057=7,058=25,059=15,060=40;
eq065=4,066=4,067=7,068=7,069=10,070=10;
eq074=20,075=15,076=10,077=35,078=50,079=75,080=100;
eq087=14,088=18,089=21,090=25; eq093=5.
Keep final exam requirements (normal 100, reading/listening each >=27/30, both writing word count and self-check, time). No automatic English writing quality grade or official CSE claim.
Simulate progression with 30 minutes/day, reasonable accuracy and realistic timing for reading, listening and writing; assess reward frequency and bottlenecks for 25–40 active days. Do not pretend the proposed thresholds are validated. Tune if simulation shows excess grind; report changes and rationale. All ordinary conditions must be attainable without final trial or repeated impossible content.
 
## Release
Batch editorial and integration work by domain, perform consolidated verification once; update cache version on actual app/data change, README counts, automated tests and focused regression tests. Confirm old IDs/saves and already unlocked equipment, randomization, offline cache/audio, all five independent exams, hidden trial, collection and rarity labels. Retain iPhone portrait priority, 320–440 widths. Distinguish automated/browser verification from actual iPhone checks. Report blockers, incomplete or unreviewed content; never claim all tests pass without executing them. No paid service, new framework, or design rebuild.
