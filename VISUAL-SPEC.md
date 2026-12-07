# EIKEN QUEST — 16bit RPG visual redesign

## Approved design reference
User approved the two generated concept images (home and equipment catalog) in the chat on 2026-12-06. They are design references, not screenshots of current implementation. Use attached images as primary visual references when available. This specification takes precedence over earlier visual layouts only; existing educational behavior remains unchanged.

## Visual system
- Classic original 16bit fantasy RPG aesthetic: midnight indigo/navy, violet stonework, luminous lavender/silver pixel-stepped frames, gold accents, cream/white text, lime selected/primary action. Use original art only.
- Create reusable original pixel-art assets for moonlit castle panorama, castle hall, stone borders, wizard/book emblem, quest icons, trophy, book, shield, chest, sparkles and section-specific decorative accents. Use local SVG/PNG/WebP and CSS; no external services, fonts, or libraries. Pixel-art decorations can be sharp; Japanese and English text must remain readable system-font HTML, not baked into artwork. Do not merely display the concept images as page backgrounds.
- Use the same design tokens, border components, buttons, cards, progress bars, rarity labels, icons, heading treatment and overlays on EVERY page. Prefer shared CSS and assets; minimize duplicated art.
- Maintain current 101 equipment IDs, item/achievement names, conditions, rarity distribution, storage schema and all learning data. Improve actual equipment pixel sprites as needed with more distinctive silhouettes, material/lighting and rarity effects while preserving IDs and atlas mapping. Image examples may contain different equipment names/numbers; actual JSON is authoritative.
- Main device iPhone portrait 320–440 CSS px. Compact layouts; no clipping, horizontal scrolling, tiny text, overlapping toolbar or controls. Preserve iPad landscape/portrait. Touch areas >=44 CSS px; reduced motion, keyboard focus, safe areas and iOS keyboard/viewport respected.

## Screen requirements
- Home: wizard/book brand, moonlit castle panorama, castle hall panel, fully visible equipment sprite, compact two-column quest buttons, countdown/level/collection metrics, current goal and real progress gauge, prominent catalog and achievements entrances; practice test and review/records remain accessible. Reference artwork is the visual direction, not a mandate to reproduce exact ordering when space is constrained.
- Catalog: compact two-column grid on iPhone (one column if necessary at narrow widths), vivid acquired sprites, locked silhouettes; name, ID, rarity, progress; detail panel on tap with actual condition, current/target, remaining. Filters and sorting remain functional. No hidden final equipment count, icon, hint, title or placeholder until all 100 ordinary achievements have been unlocked, despite the concept images showing a final counter.
- Achievements: trophy/medal motif, visible ordinary unlock conditions and progress, go-to-learning actions, compact cards.
- Vocabulary: magic book theme. Grammar/context/conversation: scroll theme. Listening: crystal/headphone theme. Reading: ancient library theme. Writing: quill/parchment motif with clear, high contrast English inputs. Mixed quest: temple theme. Use small decorative assets rather than heavy backgrounds behind question text.
- Questions and results: compact progress/status HUD, clear choices, correct/incorrect feedback, explanatory text, audio controls, next button; results use quest completion styling.
- Reward: original pixel-art treasure chest, visible newly acquired actual item sprite, rarity-based light effects and name, progress and skip/close. Keep animation short and nonblocking, honor sound setting and reduced motion.
- Review: training hall. Records/import/export: adventure log. Exam entry, questions, listening, results: consistent trial tower treatment, timer clear, no extra distraction. All dialogs and error/loading/empty states use same theme.
- Secret trial and ending: distinct celebratory gold treatment only after unlock. No hints about hidden content before ordinary completion. Preserve existing final trial eligibility and evaluation logic.

## Regression constraints and deliverables
- This is a visual redesign, not a learning-rule change. Preserve correct answer handling, question IDs, achievement conditions, 100 ordinary + hidden final, prior records and drafts, JSON import/export, exam timers, audio sequencing and existing male MP3 audio, service worker and update page. Keep HTML/CSS/Vanilla JS and zero additional services. Avoid unnecessary refactoring.
- Add local visual assets to offline cache and bump cache version. Do not regenerate listening audio unnecessarily.
- Run existing tests and browser regression in 320/375/390/402/414/440 widths plus iPad 820×1180 and 1180×820; WebKit if available. Check all actual screens, scrolling, safe area, keyboard, readability, audio, hidden secret trial visibility and persistence. Do not claim actual iPhone Safari tested if simulated.
- Capture actual rendered screenshots at 402×874 CSS px for home, catalog, achievements, question variants, reading, writing, rewards, results, review, records and mock exam; keep secret trial screenshots separate to avoid spoilers. Save as test artifacts or documentation, and report their locations. Clearly distinguish screenshots from AI mockups. Update README/AGENTS as appropriate, commit to main, confirm Pages deployment if possible. Batch implement/test/fix/retest without intermediate confirmation. 

## 獲得状態の視覚的区別（v17）
- 未獲得は単色シルエット、灰色カード、彩度を抑えたレア度ラベル。名称・条件・進捗は読みやすく保つ。
- 獲得済みは明るいフルカラー、レア度別の枠と光。実績画面のみ解除済み一覧・詳細に赤系の斜め「クリア」スタンプ。条件・進捗・操作に重ねず、状態の文字表示も維持する。最終試練の秘匿条件を変更しない。

- 新しく獲得した装備はホームにNEW件数、初回図鑑閲覧時に金色のNEW ✦ と新着優先表示。閲覧中は維持し、次回閲覧時に解除する。実績一覧の閲覧では消費しない。旧セーブで既に取得済みの装備は新着にしない。

- ホーム見出しはQUEST SELECTのピクセル英字（アクセシブルなテキストを維持）、日本語補助は他のUIと同じゴシック系。右側にはユーザー提供の紫と金の魔法の書を使用し、画像全体を表示。ホームの装備スプライトは廃止するが、図鑑の装備画像やアプリアイコンは変更しない。

- タイトルの風景左下の魔法使いを廃止し、承認済みのドラゴンのピクセル絵を空に配置する。城・夜空の既存SVGは変更しない。独立した透過WebPを使用し、アプリアイコンやホームの魔法の書は維持する。
