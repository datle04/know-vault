# KnowVault Design System — "Quest"

> Source of truth for every KnowVault UI: product screens, mockups, marketing pages and code.
> Companion files: `tokens.css` (variables + motion), `components.css` (component classes), `pixel-sprites.tsx` (mascot & icons).
> Reference mockup: the **KnowVault — Quest** page in the "Knowvault giao diện học tập" design canvas.

---

## 1. Concept

KnowVault is a learning tool **for developers**: save articles, let AI extract concepts and questions, review with spaced repetition. The UI treats that loop as a light RPG — a night-time arcane library guarded by Hoot the owl, with a daily boss made of the cards you owe.

**The game sits around the learning, never on top of it.** Reading text stays plain, readable sans. Pixel type, sprites and XP live in chrome, margins, headers and feedback moments.

Design principles, in priority order:

1. **Readable first.** Article body, questions and answers are never set in pixel type, never animated and never placed on busy backgrounds.
2. **Honest numbers.** Real data (cost in $, SM-2 interval/EF, pipeline stage, confidence) is always visible somewhere. Fantasy words are allowed to _name_ things, not to hide them ("$0.41 mana", not "41 mana").
3. **Never punish.** No lives, no "you failed", no losing streak shame. A wrong answer means the boss comes back sooner.
4. **Specific over generic.** Every friendly line quotes the user's own data ("pgvector indexes is fading — 41%"), never stock tips ("Keep learning!").
5. **Alive, not noisy.** Small, stepped, looping motion in a few places; one big moment per event.

---

## 2. Vocabulary

Use these words consistently in UI copy, routes may keep technical names.

| Domain term (code / DB) | UI word                  | Notes                                                                         |
| ----------------------- | ------------------------ | ----------------------------------------------------------------------------- |
| Article                 | **Tome**                 | "Add tome", "Your tomes"                                                      |
| Concept                 | **Rune**                 | Purple, with a ◆                                                              |
| Generated question      | **Trial**                | "7 trials"                                                                    |
| Daily review session    | **Daily quest / trial**  | The boss is the set of due cards                                              |
| Review grade 1–5        | **Strike**               | Buttons: Blank / Wrong / Hard / Good / Easy (VN: Trắng / Sai / Khó / Ổn / Dễ) |
| AI processing pipeline  | **The Scribe**           | "Scribe is copying · stage 4/6"                                               |
| Pipeline job failed     | **Fizzled** → **Recast** | Always show the real reason after it ("Gemini timeout after 30s")             |
| Low retention / overdue | **Fading**               | Ember colour + pulse                                                          |
| AI grader               | **Oracle**               | Speaks through Hoot's bubble                                                  |
| AI cost                 | **Mana**                 | Always a real `$` amount                                                      |
| Notes                   | **Grimoire**             |                                                                               |
| Search                  | **Scry**                 |                                                                               |
| Library                 | **Archive**              |                                                                               |
| Gems                    | **Gems**                 | Soft currency for cosmetics only, never gates learning                        |

**Rarity** of a tome (proposal — tune with real data): by number of runes extracted
`common ≤ 1` · `rare 2–3` · `epic 4–5` · `legendary ≥ 6`.

**Player titles** by level: 1–2 Apprentice · 3–4 Scribe · 5–7 Byte Mage · 8–10 Rune Weaver · 11+ Archmage. A level-up can unlock a cosmetic or a feature view (e.g. "Scry hybrid").

**XP table** (starting values):

| Event                                   | XP                             |
| --------------------------------------- | ------------------------------ |
| Highlight a passage                     | +5                             |
| Rune picked up (AI extraction finished) | +10                            |
| Finish reading a tome                   | +25                            |
| Strike 3 / 4 / 5                        | +20 / +40 / +60 (5 = **CRIT**) |
| Daily quest complete                    | +120, +15 gems                 |
| Side quest                              | +15 to +30                     |

Combos multiply nothing; they are display-only (`×3 combo`). Keep the economy boring and predictable.

---

## 3. Voice & copy

- **Hoot** is a slightly chatty librarian. Short sentences, second person, concrete, a little dry. Vietnamese or English following the user's locale.
  - ✅ "Psst. _A visual guide to pgvector indexes_ đang phai dần — 41%. Hai trial nữa là cứu được."
  - ✅ "Câu bôi vàng này sẽ quay lại trong trial ngày 30/11."
  - ❌ "Great job! Keep up the momentum! 🚀"
- **Oracle** feedback: what you got right, then **"Hụt một nửa:" / "Missing half:"**, then the suggested grade. Never a lecture longer than 3 sentences.
- **Errors** say what broke in plain technical terms, then offer one action (Recast / Retry).
- Headlines can be playful ("The Hydration Wraith is leaking into the Archive"); buttons are plain verbs ("Begin trial", "Recast", "Next").
- No emoji in UI. Use sprites or the glyphs `◆ ★ ✓ ▲ ▸ ❯ !`.

---

## 4. Colour

All values live in `tokens.css`. Dark ground, warm text, **each game colour has exactly one meaning**.

| Token        | Hex       | Meaning — use it for this and nothing else                 |
| ------------ | --------- | ---------------------------------------------------------- |
| `--kv-gold`  | `#f2c14e` | Primary action, current/selected item, legendary, mastered |
| `--kv-ember` | `#ff7a45` | Streak, boss HP, fading, failures, urgency badges          |
| `--kv-xp`    | `#8fe26e` | XP, success, completed                                     |
| `--kv-mana`  | `#62e0cf` | Gems, AI work in progress, scheduling ("in 6 days")        |
| `--kv-rune`  | `#b9a2ff` | Runes (concepts), epic, levels                             |
| `--kv-rare`  | `#6cb8ff` | Rare rarity only                                           |
| `--kv-water` | `#4fa8f0` | The Hydration Wraith only                                  |
| `--kv-parch` | `#efe3c4` | Paper surfaces: trial question, Hoot bubbles, user notes   |

Surfaces: `--kv-bg #14121c` → `--kv-panel #221f2e` → `--kv-panel-2 #2b2739`. Outlines and shadows: `--kv-edge #0b0a10`.
Text: `--kv-text` (14.9:1), `--kv-muted` (7.5:1), `--kv-faint` (5.2:1 on ground — **use `--kv-muted` for text on panels**).

Rules:

- Never pure `#000` / `#fff`.
- No glows, no `box-shadow` blur, no neon. Depth = 2px outline + hard offset shadow.
- Gradients only inside **scenes** (sky behind shelves) and the ground's top light. Never on buttons, cards or text.
- Don't tell states apart by hue alone: pair colour with a glyph or a word (`✓`, `!`, "fading").

---

## 5. Typography

| Role  | Font                           | Where                                                                                                                   |
| ----- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Pixel | **Pixelify Sans** 400/500/600  | Logo, nav, section titles, buttons, big numbers, banners. **English / ASCII only** (no reliable Vietnamese diacritics). |
| Sans  | **Be Vietnam Pro** 400/500/600 | Article body, questions, Hoot/Oracle text, all Vietnamese copy, list titles                                             |
| Mono  | **JetBrains Mono** 400/500     | Metadata, numbers in tables, runes, terminal answers, keycaps, costs                                                    |

Scale (`--kv-text-*`): 11 · 12.5 · 14 · 15 · **18 (reading, line-height 1.72, max 66–70ch)** · 20 · 26 · 34 · 48.
Pixel headings get `text-shadow: 3px 3px 0 var(--kv-edge)` only on scene banners and victory screens.

---

## 6. Shape, space, depth

- `border-radius: 0` everywhere. Outline `2px solid var(--kv-edge)`.
- Shadows: `3px 3px 0` (small controls), `4px 4px 0` (panels, scenes), `8px 8px 0` (frames/modals). No blur.
- Raised panel = `background: --kv-panel` + `inset 0 0 0 2px --kv-bevel` + hard shadow (`.kv-panel`).
- Spacing on a 4px grid: 4 · 8 · 12 · 16 · 22 · 28 · 36 · 48. Page gutter 28px; columns gap 28–36px.
- Pressed controls move `translate(2px, 2px)` and lose their shadow; hovered ones lift `-1px`.

---

## 7. Surfaces — mix them, don't stack identical boxes

The fastest way back to "AI slop" is a grid of identical bordered cards. Each screen should combine **different** surfaces:

| Surface             | Class                         | Use for                                                   |
| ------------------- | ----------------------------- | --------------------------------------------------------- |
| Bare ground + rules | `.kv-row`                     | Lists (tomes, notes, battle log). No outer box.           |
| Raised panel        | `.kv-panel`                   | At most 2–3 per screen: toasts, toolbars, character sheet |
| Scene               | (custom)                      | One per screen max: quest banner, trial arena             |
| Parchment           | `.kv-parchment`, `.kv-bubble` | The question being asked, Hoot/Oracle speech, user notes  |
| Terminal            | `.kv-terminal`                | Anything the user types as an answer; code                |

---

## 8. Components

All available as classes in `components.css`.

- **Button** — `.kv-btn.kv-btn--gold` (one per screen: the primary action) / `.kv-btn--stone` (everything else) / `.kv-btn--sm`. Pixel font, inset bevel, hard shadow. Keyboard focus = 2px mana outline.
- **Segmented bar** — `.kv-seg` + modifier `--xp | --gold | --rune | --hp | --mana | --fading`. 5, 6, 8 or 10 segments; give it `role="meter"` + `aria-valuenow/max`. Add `.kv-shine` to the XP bar only.
- **Rune** — `.kv-rune`: mono text with a ◆, links to the rune page. Never put runes in boxed chips. Unconfirmed AI runes (< 0.60 confidence): `.kv-rune--unsure` inside a dashed box with **Keep / Banish**.
- **Speech bubble** — `.kv-bubble--left` (next to a small Hoot) / `--down` (above a standing Hoot).
- **Grade buttons** — `.kv-btn.kv-btn--stone.kv-grade[data-grade="1..5"]`; colour is only the 3px top edge; the selected one becomes gold and pressed. Each shows a `.kv-key` with its number.
- **Keycap** — `.kv-key` for shortcuts (`1–5`, `⏎`, `esc`).
- **Tome row** — rarity book sprite · title (sans 15/500) + mono meta (rarity word coloured) · runes · mastery `.kv-seg` (5 segments) · date. States: scribing (crawling mana icon + blinking caret), fizzled (wobbling grey book + reason + Recast), fading (ember pulsing bar).
- **Quest-log heatmap** — `.kv-heatmap`, 20 weeks × 5 rows, levels `lv1–lv3`; **today is gold and pulses until reviewed**.
- **Toast** — `.kv-toast` bottom-right: "Rune mới nhặt được! · Serialization boundary .78 · +10 XP".
- **Session track** — 8 small squares: done ✓ (xp), crit ★ (gold), current (gold outline, pulse), remaining (empty), returning-from-yesterday ! (ember).

---

## 9. Mascot, boss & sprites

- **Hoot** — owl librarian in a purple wizard hat. Always present but small: header logo (scale 2), character avatar (4), hero/empty states (6). Blinks every ~4.6s.
- **The Hydration Wraith** — today's boss, a water drop with eyes. HP = number of due cards. Bobs idle; flashes white + shakes on each answered card (`.kv-hit`, once). Different bosses can be themed by the dominant rune of the day later; keep one for v1.
- Other sprites: flame (streak), gem, chest (victory), sword (in "Begin trial"), scroll, torch, candle (reading timer), books in 4 rarity colours.
- All sprites are code (`pixel-sprites.tsx`), drawn as SVG rect runs with `shape-rendering: crispEdges`. Use **integer** scales only. Decorative → `aria-hidden`; meaningful → `label`.
- These are original characters. Don't copy mascots or art from other products (boot.dev, Duolingo, etc.).

---

## 10. Motion

Defined in `tokens.css`. Always `steps()` timing — never smooth easing curves.

| Class                    | Where                                                            |
| ------------------------ | ---------------------------------------------------------------- |
| `.kv-blink`              | Hoot's eyelid layer (built into the sprite)                      |
| `.kv-bob` + `.kv-shadow` | Idle boss, victory chest                                         |
| `.kv-flick`              | Torches, candle, streak flame                                    |
| `.kv-mote`               | 10–15 gold dust motes rising inside a scene                      |
| `.kv-shine`              | XP bar only                                                      |
| `.kv-float`              | "+40 XP" after an event — **plays once**                         |
| `.kv-pulse`              | Needs attention: due badge, today cell, current card, fading bar |
| `.kv-crawl`              | AI pipeline working                                              |
| `.kv-wobble`             | Failed item                                                      |
| `.kv-hit`                | Boss takes a hit — **once per answer**                           |
| `.kv-caret`              | Terminal / scribing cursor                                       |

Rules: loops stay small (≤ 8px movement). Big moments (victory confetti, level up) happen once per event. Nothing animates inside the reading column. `prefers-reduced-motion` disables everything (already in `tokens.css`); also expose a "Motion" toggle in Settings.

---

## 11. Screen patterns

- **Archive (library)**: top bar (logo, pixel nav, streak, gems, gold "Add tome") · left 330px column = character sheet (avatar + level, XP bar, heatmap, side quests, Hoot bubble at the bottom) · main = quest banner scene (title, due count, top runes, "Begin trial", loot preview, boss on the right) + tome list with filters `All / Enchanted / Scribing / Fizzled / Fading`.
- **Study (reader)**: chapters left (✓ read, ▸ current) + candle timer · reading column centre (sans 18px, gold highlight with underline, small toolbar Note / Bind rune / Copy + "+5 XP") · right margin = Hoot whisper next to the relevant passage, runes with 5-step confidence bars, unsure rune box · rune pickup toast.
- **Trial (review)**: arena scene (Hoot left, boss right with HP bar) · question on parchment · answer in terminal · Oracle bubble · strike buttons 1–5 + Next · session track · right column: next encounter (interval, EF, reps as text + mini timeline), battle log, rune power, shortcuts.
- **Victory**: "Quest complete!" pixel 48px gold, bobbing chest, confetti once, +XP and level bar, loot list (gems, streak, runes strengthened), Hoot bubble naming the one weak card, cost line, "Back to Archive" / "5 more cards".

---

## 12. Accessibility

- Real `<button>`, `<a href>`, `<input>` + `<label>`; icon-only buttons get `aria-label`.
- Text contrast ≥ 4.5:1 (all text tokens pass on `--kv-bg`; on panels use `--kv-muted` or brighter).
- Every bar is a `role="meter"`; every heatmap/track has a text alternative.
- Focus ring: `2px solid var(--kv-mana)`, offset 3px — never removed.
- Keyboard: `1–5` strike, `⏎` next, `space` reveal, `esc` leave session.
- Colour is never the only signal (glyph or word alongside).

---

## 13. Anti-slop checklist

Before shipping a screen, check:

- [ ] Not a grid of identical bordered boxes — at least 3 different surface types.
- [ ] No blur shadows, glows, rounded corners, purple-to-blue gradients or glassmorphism.
- [ ] No uppercase letter-spaced micro-labels; labels are pixel 13px sentence case.
- [ ] No generic stat cards ("142 / Total articles") — numbers live in sentences or rows.
- [ ] Every friendly line references real user data.
- [ ] Each colour used only for its one meaning.
- [ ] Exactly one gold primary button.
- [ ] Something on screen is gently alive (blink, flicker, pulse) — and nothing in the reading area moves.
- [ ] Empty space has a purpose (Hoot, side quests, battle log) or is deliberate breathing room — not leftover.
- [ ] No emoji, no Phosphor/Lucide line icons mixed with pixel art.

---

## 14. Implementation (apps/web, Next.js)

**Files**

```
apps/web/src/styles/tokens.css          ← from this kit
apps/web/src/styles/components.css      ← from this kit
apps/web/src/components/quest/PixelSprite.tsx   ← pixel-sprites.tsx
apps/web/src/components/quest/*         ← Button, SegBar, Rune, Bubble, Toast… thin React wrappers over the classes
docs/DESIGN_SYSTEM.md                   ← this file
```

**Fonts** (`app/layout.tsx`):

```tsx
import { Pixelify_Sans, Be_Vietnam_Pro, JetBrains_Mono } from 'next/font/google';

const pixel = Pixelify_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-pixel',
});
const sans = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600'],
  variable: '--font-sans',
});
const mono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500'],
  variable: '--font-mono',
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${pixel.variable} ${sans.variable} ${mono.variable}`}>
      <body className="kv kv-ground">{children}</body>
    </html>
  );
}
```

Then in `tokens.css` point the font tokens at the next/font variables:
`--kv-font-pixel: var(--font-pixel), sans-serif;` (same for sans and mono).

**Tailwind (optional)** — map tokens, don't duplicate hex values.

Tailwind v4 (`globals.css`):

```css
@import 'tailwindcss';
@import '../styles/tokens.css';
@import '../styles/components.css' layer(components);

@theme inline {
  --color-kv-bg: var(--kv-bg);
  --color-kv-panel: var(--kv-panel);
  --color-kv-edge: var(--kv-edge);
  --color-kv-text: var(--kv-text);
  --color-kv-muted: var(--kv-muted);
  --color-kv-faint: var(--kv-faint);
  --color-kv-gold: var(--kv-gold);
  --color-kv-ember: var(--kv-ember);
  --color-kv-xp: var(--kv-xp);
  --color-kv-mana: var(--kv-mana);
  --color-kv-rune: var(--kv-rune);
  --color-kv-parch: var(--kv-parch);
  --font-pixel: var(--kv-font-pixel);
  --font-sans: var(--kv-font-sans);
  --font-mono: var(--kv-font-mono);
  --radius-*: initial;
  --shadow-kv-sm: var(--kv-shadow-sm);
  --shadow-kv-md: var(--kv-shadow-md);
}
```

Tailwind v3: same mapping under `theme.extend.colors.kv`, `fontFamily`, `boxShadow`, and set `borderRadius: { none: '0', DEFAULT: '0' }`.

**Code rules for agents**

1. Never hard-code a hex, font name or shadow — use `var(--kv-*)` or the mapped Tailwind class.
2. Reuse `components.css` classes / `components/quest/*`; don't create parallel button or badge styles.
3. Sprites only through `<PixelSprite>`; add new sprites to `SPRITES` as character maps.
4. Animations only from the `kv-*` keyframes; one-shot effects (`.kv-float`, `.kv-hit`, confetti) are triggered by state (re-mount via `key`), not left looping.
5. Pixel font never on Vietnamese strings or paragraphs.
6. Map domain → UI words via one dictionary (e.g. `messages/en.json`, `messages/vi.json`), not scattered literals.
7. Run the anti-slop checklist (§13) on every new screen.
