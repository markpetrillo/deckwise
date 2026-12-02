# Deckwise

A small, mobile-first Mnemonica practice app. Browse all 52 cards and spend five minutes building quicker recall, with practice that adapts to your answers.

**Live app:** https://deckwise-sigma.vercel.app · **Repository:** https://github.com/markpetrillo/deckwise

## Features

- Full-deck browsing in Cards, free-scrolling Ribbon, and Grid views, with touch navigation, arrow keys, and a position slider.
- Sequence and position quizzes together in Practice, with Multiple choice and Direct recall.
- Multiple choice retains five options; Direct recall uses ranks/suits or a digit keypad.
- First-answer grading, retries, neighbor hints, reveal, pause, and 1/3/5/10-minute sessions.
- Independent scheduling for the 104 directional associations; errors and slow answers increase practice priority.
- Accuracy, median response time, speed-target results, daily trends, per-card breakdowns, session history, and raw-attempt details.
- Device-local history and review dates, validated backup/restore, and CSV export.
- Installable PWA, versioned offline cache, CC0 classic English SVG card images, accessible controls, and reduced-motion support.

There is no account or cloud sync. Progress belongs to the browser/device where you practice. Export a backup before clearing browser data or changing devices. Hosting-provider request logs are outside the app; Deckwise includes no analytics SDK or tracking pixels.

## Development

Requires Node 22+ and npm.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

`npm run build` type-checks the application and tests, bundles the app, and writes a content-versioned service worker. Offline behavior requires the production build on HTTPS or localhost; the development server intentionally does not register a service worker.

## Documentation

- [Product requirements and release scope](docs/PRD.md)
- [Grading, timing, scheduling, and statistics](docs/LEARNING.md)
- [Deployment, installation, and maintenance](docs/DEPLOYMENT.md)
- [Verification evidence](docs/VERIFICATION.md)

## Learning model

Deckwise uses a transparent heuristic scheduler, not FSRS or a validated memory-probability model. It combines persistent due dates with a weighted random practice queue. Recognition from five choices is not equivalent to free recall, and fast guesses cannot be identified reliably from timing alone. See [LEARNING.md](docs/LEARNING.md) for the exact rules.

## Credits

Mnemonica was created by Juan Tamariz. This is an independent practice companion, not an official or endorsed product. Card order checked against [MemDeck’s lookup](https://memdeck.org/toolbox/) and the independently maintained [StackDrill order](https://github.com/n3urs/MnemonicaStack#the-stack). Card artwork is by Adrian Kennard, released under [CC0](https://www.me.uk/cards/), distributed through [letele/playing-cards](https://github.com/letele/playing-cards). The license is included in public/cards/LICENSE.txt.

Personal interface: navy palette, minimal deck/practice labels, and a clean Ace of Spades without the source artwork’s promotional QR/text. CC0 attribution and license remain in Settings and the repository.

Deckwise install icon: cobalt spade mark in a 5:7 playing-card silhouette, matching the header logo. SVG, 192 px, 512 px, maskable 512 px, and Apple 180 px assets.

Correct answers advance immediately. Pause freezes active timing; revealed answers wait for Next. Delete individual completed sessions from Progress using the trash control. Deletion removes their attempts from reports and rebuilds adaptive memory from the remaining history using the current settings.

Practice → Sequence quiz drills the next or previous card with five card choices. Start from the first/last card or a random position. A run ends after 52 answers, covering every card once (wrapping as needed). Raw active time excludes pauses; scored time adds 5 seconds per wrong selection or reveal. Partial runs stay in history but do not qualify for full-deck personal bests. Pause, reveal, early finish, and immediate advancement work like position practice. Progress has separate sequence filters; these answers never change position-practice statistics or its adaptive schedule.
Install assets use versioned filenames to avoid cached older icons; the app identity and local progress storage stay the same.

Progress → Sequence quiz shows separate forward/backward personal bests and the last 20 completed runs with raw time, scored time, and accuracy. Existing countdown-based sequence sessions remain available as legacy history; they are excluded from full-deck records.

New installs open on Practice → Position practice with Mixed selected. Deck is dedicated to browsing in Cards, Ribbon, and Grid views. Later reloads restore the current screen and selections. Each run begins with an empty prompt: choose its starting position first (Four of Clubs for forward, Nine of Diamonds for backward), then the neighboring cards. Forward beginning runs end at the Nine of Diamonds after exactly 52 answers. Random starts also test the chosen start first and cover the deck once. The main menu reads Practice, Progress, Deck, Settings. Progress remembers its quiz type, direction, answer format, time window, and card sorting.

Position-practice session history and detail views show the selected session length in minutes. Deleted sessions are kept in Progress → Recently deleted, excluded from statistics until restored. Restore recovers answers, full-deck scores, and the review schedule; recovery survives reload and is included in backups. Clearing/resetting browser data removes the recovery history too. Sessions permanently deleted before this feature cannot be recovered without an older backup.

Position-practice Progress uses every eligible general-practice answer on each local calendar day, including late-night practice. Focused drills stay in totals/history and the learning model but are excluded from this curve. Short regular sessions and balanced benchmarks contribute to daily totals. Faint points flag limited samples without dropping their answers. All formats shows separate charts; the target line and exact daily counts remain available.

Position reports have Combined, Card → number, and Number → card tabs; mixed sessions are split by actual answer direction. The comparison panel shows each direction’s latest 100 eligible answers in the selected period, plus Practice shortcuts. Focus cues compare shared cards after at least 20 eligible answers and two sessions per direction across 10 shared cards. Accuracy gaps of 10 points take priority; otherwise speed gaps require 10 timed correct answers per direction, a 1-second difference, and a 25% slowdown. Accuracy/speed tradeoffs are identified without declaring statistical significance.

Practice contains setup controls and current due counts. Results are in Progress, whose 7-day (default), 30-day, or All-time toggle filters the statistics and per-card table. Due counts remain current scheduling information scoped to the selected direction.

Position practice now derives independent per-direction recall scores from recent weighted accuracy, median/P75 speed, occasional searches, and sample confidence. Adaptive selection includes 15% exploration, four-position cooldown, review age, and coverage protection. Progress adds recall labels, timed counts, sorting, recent/lifetime detail, and explanatory focus cues. New attempts preserve raw interruption time and final correction/reveal outcomes; legacy backup values remain unknown where never recorded. See [LEARNING.md](docs/LEARNING.md) for the exact rules and formulas.


Position practice now offers **Multiple choice** or **Direct recall**. Direct recall uses all 13 rank tiles plus four suits for number → card, and a 0–9 keypad for card → number (07 and 7 both work). Selecting a suit immediately submits a card answer after choosing its rank. Numeric answers retain Check answer; incomplete entries and rank edits are not graded. First misses, retries, hints, reveals, and interruptions retain the established rules. Statistics and adaptive practice are separated by answer format, with legacy history classified as multiple choice and preserved. Sequence quizzes also offer Direct recall with the same rank/suit controls, preserving the 52-card run, pause/reveal, and five-second penalty rules.

Sequence drills show the two most recently answered cards to the left of a numbered target card. Context fills as the run advances and follows run order in either direction, including random-start wraps. Both Multiple choice and Direct recall use this layout. Position-number cards use centered, responsive tabular numerals in all quiz formats.

Practice offers a short Drill weakest five, six or eight using its direction and answer format, with recent-weighted evidence from retained history. Each selected mapping appears once per shuffled round. The saved plan spaces repeats and survives a session pause or reload. The full card table and session history are collapsible and remember their state. Deck and Practice use the same compact selector controls as Progress, and reloads retain their selections.

Practice now offers balanced random-access benchmarks: all 52 mappings once for one direction, or 104 for Mixed. Completed intensive drills offer one-pass rechecks after 30 minutes and 24 hours. Progress → Confusions records new wrong submissions and offers pair practice. Drill size can be 5, 6, or 8. Settings → How learning works explains every learning rule in plain English; the same guide is saved in [LEARNING-EXPLAINED.md](docs/LEARNING-EXPLAINED.md). Existing history and backups remain compatible.

Practice offers one recommended start button and a Choose another exercise menu for manual practice, weakest drills, delayed rechecks and benchmarks. Leaving Practice pauses the current session. Return to the same question with Resume session. Position Progress shows how many cards are Automatic in both directions for each format. Recheck results and history show fresh first-try recalls and how many were within the speed target. Ready checks come first; supported difficulties, recurring confusions, baseline coverage and recent intensive work determine the next suggestion. All manual choices remain available. Completing an exercise offers Continue practice; reports and full history remain in Progress. See the English learning guide for exact transparent thresholds.
