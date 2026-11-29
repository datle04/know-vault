# KnowVault Design System — "Vigil" (v2)

> Source of truth for every KnowVault UI. **Supersedes v1 "Quest" (pixel).**
> Companion files: `tokens.css` (variables, grounds, motion), `components.css` (component classes), `scene-art.tsx` (backdrop, Wraith, owl mark, candle).
> Reference screens: design canvas page **KnowVault — Dark Fantasy**, frames **B3** (Archive), **B3′** (banner), **B4** (Trial), **B5** (Study), **B6** (Rune Atlas), plus the scroll-highlight prototype.
> Backend counterpart: `docs/adr/0014-gamification-layer.md` + Addendum 1.

---

## 1. Concept

A learning tool for developers, dressed as a vigil kept by candlelight in a sunken library: you bind tomes, learn their runes, and each night face a Wraith made of the trials you owe. Inspired by how _Elden Ring / Dark Souls_, _Skyrim_ and _The Witcher 3_ handle UI: **the world carries the atmosphere; the interface is almost invisible.**

### Principles (in priority order)

1. **World over chrome.** Atmosphere comes from one backdrop scene per screen (arches, shelves, mist, candlelight, a distant Wraith). The UI is type, hairlines and light — never boxes, frames or materials.
2. **Readable first — calm zones.** Study (reading) and the question area of Trial never animate, use the highest contrast, and have the least theme.
3. **Lore beside numbers.** Fantasy language may _name_ things but must never _replace_ them: every lore line sits next to the plain value — "Its seal holds firm · **78%** · review 03 Dec".
4. **Never punish.** No lives, no losing streaks, no red failure screens. A missed day: the Wraith sleeps. A failed card: it returns tomorrow.
5. **Specific over generic.** Hoot and the Oracle speak from your data ("The pgvector tome grows faint… 41 parts remain"), never stock encouragement.
6. **One moment per event.** Big feedback (tome inscribed, Wraith banished, level up) appears once, centred, and fades. Nothing loops for attention except the gentle backdrop.

---

## 2. Vocabulary (display only — backend names unchanged, see ADR-0014 Addendum 1 · N3)

| Domain / code                    | UI term                                                         | Notes                                                            |
| -------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Article                          | **Tome**                                                        | "Inscribe tome", "The Archive"                                   |
| Concept                          | **Rune**                                                        | lavender (`--kv-rune`)                                           |
| Question + Review                | **Trial**                                                       | "Trial III of VIII"                                              |
| Mastery / retention              | **Seal**                                                        | always with % : "seal 78%"                                       |
| XP                               | **Knowledge**                                                   | "+5 knowledge", "Knowledge held 2,340"                           |
| Streak                           | **Vigil**                                                       | Roman numeral: "Vigil XI"                                        |
| Level + title                    | **Level 7 · Byte Mage**                                         | titles: Apprentice · Scribe · Byte Mage · Rune Weaver · Archmage |
| Daily due set                    | **The night's trial** / the **Hydration Wraith**                | boss HP = today's snapshot (D6)                                  |
| AI evaluation                    | **The Oracle**                                                  | suggests, never decides (D4)                                     |
| Mascot                           | **Hoot**, the owl familiar                                      | speaks as NPC subtitles                                          |
| AI cost                          | **mana**                                                        | always a real `$` value                                          |
| Library / Notes / Search / Graph | **Archive / Grimoire / Scrying / Runes (Atlas)**                |                                                                  |
| Side quests                      | **Oaths of the day**                                            |                                                                  |
| Processing failed                | **"the ink failed at stage N"** + real reason · **Re-inscribe** |                                                                  |

Grades keep the MVP scale 0–5 (ADR-0014 · D3): **Blackout · Wrong · Almost · Hard · Good · Perfect**.

---

## 3. Voice

- **Hoot**: calm, slightly archaic, specific, never exclamatory. One or two sentences. _"This passage will return as a trial on the thirtieth. A note in your own words will hold it longer."_
- **The Oracle**: what was right → "Yet half the answer is missing —" → what was missing → the suggestion, then hands the decision back: _"…I would call this Good — but the judgement is yours."_
- **Item lore** (tomes, runes): one short paragraph composed from data with i18n templates, no AI (Addendum 1 · N5). Always followed by the plain numbers.
- **Errors**: say what broke in plain technical words, then one action. _"The ink failed at stage 3 — Gemini timed out after 30s · Re-inscribe."_
- Labels and nav: short English nouns in Cinzel caps. Everything a person reads at length, including all Vietnamese text: EB Garamond.
- No emoji. Glyphs allowed: `◆ ◇ ◈ ✓ ✕ ★ ·  ⏎ ←`.

---

## 4. Colour (`tokens.css`)

Moonlit slate ground, bone and ash ink, and accents that each mean exactly one thing.

| Token                                           | Value                             | Meaning                                      |
| ----------------------------------------------- | --------------------------------- | -------------------------------------------- |
| `--kv-ground(-hi/-lo)`                          | `#1c1f24` / `#22262b` / `#15171a` | default ground (scenes)                      |
| `--kv-study(-hi/-lo)`                           | `#17191c` …                       | reading screens (calmer, static)             |
| `--kv-sky(-hi/-lo)`                             | `#141722` …                       | Rune Atlas                                   |
| `--kv-bone-hi` / `--kv-bone` / `--kv-bone-soft` | `#f3efe6` / `#e9e5dc` / `#d6d2c9` | titles · text · lore                         |
| `--kv-ash` / `--kv-ash-2`                       | `#a6a299` / `#9a968e`             | labels · tertiary (the darkest text allowed) |
| `--kv-ember`                                    | `#e2866a`                         | urgency: fading, failed, due count, overlap  |
| `--kv-blood-hi/-lo`                             | `#a3362a` → `#6e1f17`             | boss bar fill only                           |
| `--kv-frost`                                    | `#a9cfe0`                         | in progress, schedule, new                   |
| `--kv-rune`                                     | `#b4a8dc`                         | runes                                        |
| `--kv-moss`                                     | `#9fd0b4`                         | matched / correct / done                     |
| `--kv-flame`                                    | `#ffb562`                         | candle flame and bokeh only — never text     |
| `--kv-seal-line/-wash`                          | warm gold, low alpha              | sealed highlight                             |

Rules: never pure black or white; no neon glow (the only glow is a faint warm text-shadow on the selected item and banners); colour never carries meaning alone — pair it with a glyph or word (✓ / ✕, "fading").

---

## 5. Typography

| Role  | Font                            | Use                                                                                           |
| ----- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| Serif | **EB Garamond** 400/500, italic | all reading, lists, panels, lore, answers, Vietnamese                                         |
| Caps  | **Cinzel** 500                  | uppercase labels (12px, tracking .26–.32em), nav (13px, .24em), brand, banners — English only |
| Mono  | **JetBrains Mono**              | code blocks only                                                                              |

Numbers: `font-variant-numeric: lining-nums tabular-nums` (`.kv-num`). Scale: 12 · 14 · 16 · 17 · 19 (answers) · **21 (reading, lh 1.7, ≤66ch)** · 22 · 34 (questions) · 52 (banner).

---

## 6. Surfaces & layout

There are only four surfaces. Stacking boxes is how this system dies.

| Surface                 | How                                                                                       | Where                        |
| ----------------------- | ----------------------------------------------------------------------------------------- | ---------------------------- |
| **Scene**               | `<Backdrop/>` + a veil (`.kv-veil-sides`, `.kv-veil-focus`)                               | Archive, Trial (receded)     |
| **Bare text on ground** | type + `.kv-rule`                                                                         | everything by default        |
| **Plate**               | horizontal black fade + top/bottom hairlines (`.kv-prompt`, `.kv-actionbar`, code blocks) | actions, toolbars            |
| **Sheet**               | faint light translucent band (`.kv-sheet`)                                                | Trial answer comparison only |

Layout habits: 64px gutters; content in columns at the screen edges with the scene visible in the middle (Archive); centred single column for focus (Trial); 660px reading column with margins for chapters and notes (Study). Square corners everywhere; circles only for key glyphs.

---

## 7. Components (`components.css`)

| Component                  | Class                                                                       | Notes                                                                    |
| -------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Hairline rule with diamond | `.kv-rule > i`                                                              | the signature ornament; `.is-plain` without diamond                      |
| Nav                        | `.kv-nav`                                                                   | caps; current item gets a soft glow + fading underline                   |
| Key glyph                  | `.kv-key`                                                                   | circled key: ⏎, Esc, 0–5, N, B, C                                        |
| Prompt (the only button)   | `.kv-prompt` (+`.is-primary`)                                               | key glyph + verb: "⏎ Face the trial"                                     |
| Selection band             | `.kv-item`, `.kv-option` + `.is-selected` / `aria-current` / `aria-pressed` | light band fading at both ends, hairlines above/below                    |
| Stat list                  | `.kv-stat`                                                                  | label left in ash, value right in bone                                   |
| Bars                       | `.kv-bar` (knowledge, seal, strength) · `.kv-boss` (boss HP)                | thin; boss bar is the long red one                                       |
| Answer sheet               | `.kv-sheet`, `.kv-hit`, `.kv-point.is-matched/.is-missing`                  | your answer ↔ what the tome says, key points ✓/✕ (Addendum 1 · N1)       |
| Grade                      | `.kv-grade`                                                                 | six buttons 0–5; label, description, **next interval + ease delta** (N2) |
| NPC subtitle               | `.kv-subtitle` (`.is-margin` in Study)                                      | speaker in caps, line in serif                                           |
| Banner                     | `.kv-banner-band`, `.kv-banner`                                             | "TOME INSCRIBED" — once, centred, fades                                  |
| Reading                    | `.kv-read`, `.kv-hl`, `.kv-sup`, `.kv-code`                                 | sealed highlight = warm underline + faint wash                           |
| Scroll highlight           | `.kv-scroll-band`, `.kv-rod(.is-rolled)`, `.kv-actionbar`                   | see §9                                                                   |
| Veils                      | `.kv-veil-sides`, `.kv-veil-focus`                                          | fade the scene where text sits                                           |

---

## 8. Screen patterns

**Archive (B3).** Brand · caps nav · "Vigil XI" + "N Inscribe tome" across the top. Left column: Scholar status (name, title, Level / Knowledge held / Needed, knowledge bar, Tomes / Runes / Trials won / Mana), Oaths of the day. Right column: the Archive as an inventory list (tome · seal %), selected tome's lore paragraph + runes. Centre: the scene with the Wraith; "⏎ Face the trial" prompt; boss bar along the bottom; Hoot as a subtitle under it.

**Trial (B4).** Scene recedes (`variant="trial"`). "Esc Leave the trial" · "TRIAL III OF VIII" · Vigil. Boss bar under the header. Source tome + runes in caps, the question centred (34px). Sheet: your answer (matched spans underlined) ↔ what the tome says + key points ✓/✕. Oracle line. Six grades with interval + ease preview. Footer: session ◆◆◈◇…, "⏎ Strike & continue", ease/reps. **Quota fallback:** no Oracle line, key points shown as an unchecked self-check list.

**Study (B5).** `.kv-study`, no scene, no motion (`.kv-calm`). Thin progress line at the very top. Chapters as a list with ✓ and the current item banded; session stats below. Reading column 21px. Notes as marginalia (italic, superscript numerals) aligned to their highlights. Chapter-end checkpoint between two `.kv-rule`s (out of scope until 6.3 — the slot stays empty without it). Code blocks as plates. Hoot in the right margin.

**Rune Atlas (B6).** `.kv-sky` star chart: runes are stars (size = tomes, brightness = seal; ember + breathing = fading; frost = new; dotted ring = unread). Edges: solid = co-occurrence, dotted = vector, bright = bound by you (provenance already returned by the API, ADR-0009/0010). Constellation names need regions (6.2, out of scope) — without them, omit the labels. Right panel: rune name, counts, lore + strength %, bound-to list, prompts.

**Banner (B3′).** "TOME INSCRIBED", "THE WRAITH IS BANISHED", "LEVEL VIII". Black band, caps, warm faint glow, 3s, once.

---

## 9. Scroll highlight

Drawing across text unrolls a vellum scroll **behind** the words; the start rod stays put, the rolled rod follows the pointer.

- Touching an existing mark turns band and rod ember while dragging. Releasing over an overlap rolls the scroll back to the start (eased, length-proportional ≤ 0.9s) and gently shakes the old mark. Releasing on clear text: the vellum settles into a sealed mark, "+5 knowledge" rises once, the action bar appears (N Note · B Bind rune · C Copy).
- Dragging from the edge of an existing mark extends it.
- Backend: `409 HIGHLIGHT_OVERLAP`, `PATCH /highlights/:id` to extend; offsets on rendered text + stored quote for re-anchoring (Addendum 1 · N4, AQ2).
- Keyboard: select with Shift+arrows, press H. Touch: long-press to start. Reduced motion: no animation, instant result.
- Implementation: keep native selection (made transparent via `::selection`) so copy and screen readers still work; draw the band and rods in overlay layers from `Range.getClientRects()`.

---

## 10. Motion

Slow, eased, organic — the opposite of v1's stepped pixel motion.

| Class         | Where                                             |
| ------------- | ------------------------------------------------- |
| `.kv-drift`   | the Wraith, distant shapes                        |
| `.kv-breathe` | Wraith eyes, fading stars, current session marker |
| `.kv-flame`   | candle beside Vigil                               |
| `.kv-rise`    | "+5 knowledge" — once per event                   |
| `kv-banner`   | notification banner — once                        |
| `kv-shake`    | an existing mark refusing an overlap — once       |

Calm zones (`.kv-calm`) and `prefers-reduced-motion` disable all of it. Expose a Motion toggle in settings (`reducedMotion`, ADR-0014 · D9).

---

## 11. Accessibility

- Text contrast ≥ 4.5:1: `--kv-ash-2` is the darkest permitted text colour; never place body text on the unveiled scene.
- Real `<button>` / `<a href>`; every prompt and grade is keyboard-reachable; keys: 0–5 grade, ⏎ continue, Esc leave, N/B/C on a mark, H to mark a selection.
- Bars carry `role="meter"` + values; the star chart has a text alternative and a list view of the selected rune.
- Focus: `1px solid --kv-bone-hi`, offset 3px — never removed.
- Colour is never the only signal.

---

## 12. Anti-slop checklist

- [ ] No boxes inside boxes; at most one `.kv-sheet` per screen.
- [ ] No staged materials: no brick walls, stone slabs, wax seals, wooden frames, parchment cards as UI.
- [ ] No neon, no saturated glows, no glassmorphism, no rounded cards, no confetti.
- [ ] Every lore line has its plain number next to it.
- [ ] Calm zones are still: nothing moves behind the text being read or answered.
- [ ] One accent per meaning; ember only for urgency.
- [ ] Hoot / Oracle lines quote real data.
- [ ] Caps only for short English labels; Vietnamese always in EB Garamond.
- [ ] The scene is visible somewhere (Archive, Trial) — but text never sits on it without a veil.

---

## 13. Implementation (apps/web, Next.js 14 + Tailwind)

**Files**

```
apps/web/src/styles/tokens.css
apps/web/src/styles/components.css
apps/web/src/components/vigil/scene-art.tsx      # Backdrop, Wraith, OwlMark, CandleFlame
apps/web/src/components/vigil/*                  # thin wrappers: Prompt, Rule, Stat, Grade, Subtitle, Banner, AnswerSheet…
docs/DESIGN_SYSTEM.md
```

**Fonts** (`app/layout.tsx`):

```tsx
import { EB_Garamond, Cinzel, JetBrains_Mono } from 'next/font/google';
const serif = EB_Garamond({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500'],
  style: ['normal', 'italic'],
  variable: '--font-serif',
});
const caps = Cinzel({ subsets: ['latin'], weight: ['500'], variable: '--font-caps' });
const mono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400'],
  variable: '--font-mono',
});
// <html className={`${serif.variable} ${caps.variable} ${mono.variable}`}><body className="kv kv-type kv-ground">
```

Point the font tokens at those variables: `--kv-font-serif: var(--font-serif), Georgia, serif;` (same for caps, mono).

**Tailwind** — map tokens, never duplicate values: colours `kv.bone`, `kv.ash`, `kv.ember`, `kv.frost`, `kv.rune`, `kv.moss`, `kv.ground`; fonts `serif`, `caps`, `mono`; `borderRadius: { DEFAULT: '0', none: '0', full: '9999px' }`. Keep `components.css` in `@layer components`.

**Backdrop**: `scene-art.tsx` is the code fallback. The design reaches its intended quality with a painted or AI-generated background image (sunken library arcade, mist, candlelight); keep the image ≤ 250 KB (AVIF/WebP), render `<Wraith/>` and veils on top, and fall back to `<Backdrop/>` if the image fails.

**Rules for agents**

1. Never hard-code a colour, font or easing — use `var(--kv-*)` or the mapped Tailwind class.
2. Reuse `components.css` / `components/vigil/*`; do not create parallel button, card or badge styles.
3. Calm zones: wrap Study and the Trial question area in `.kv-calm`.
4. Copy comes from next-intl keys (`vigil.*`, `hoot.*`, `oracle.*`, `lore.*`); lore templates take numeric params and render the number alongside.
5. One-shot effects (`kv-rise`, banner, shake) are triggered by state (re-mount via `key`), never left looping.
6. Run the checklist in §12 on every new screen.
