# Reader: story tint at the opening and footer, "Aa" on the rail — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`)
> syntax for tracking.

**Goal:** In the immersive reader the story's colour paints only the hero fade and a footer band;
the body reads on the theme's neutral surface; the text sheet ("Aa") is a top-level rail button; the
end of a story offers Done and Next in the footer band.

**Architecture:** `deriveReaderTint` keeps computing the story palette, but the CSS applies it to
two regions (`.imm-hero` fade and a new `.imm-footer` band) instead of the whole `.imm-stage`. The
body takes the reader theme's own palette. A pure helper picks the body link colour. The rail order
helper gains `text`. A small footer component renders the end actions.

**Tech Stack:** React 19 + Arco, CSS custom properties, `node --test`, Playwright.

**Spec:** `DESIGN.md` section 4 (owner decisions of 2026-12-20) and section 2.2 (accent scope).
Detailed reader spec: `docs/design/immersive-reader.md` (update it in Task 4 to match).

## Global Constraints

- Story tint only in the hero fade and the footer band [owner]. The body uses the reader theme's
  neutral palette: dark, Black (`#000`), light, sepia, warm night, unchanged.
- Tint source: lead image; else the feed's existing `fallbackTint`; never the app accent.
- Contrast: hero and footer text, muted text and links ≥ 4.5:1 against the tint (existing clamps);
  body text and links ≥ 4.5:1 against the neutral body surface, in all five reader themes.
- Body links: story hue at the theme's link lightness when that passes 4.5:1 on the body surface,
  else the theme's own link colour. The app accent appears inside a story only on the progress line
  and the active rail control.
- Black theme: hero and footer show the tint as a glow; the body background stays `#000`.
- Rail: hides on downward scroll after about 32 px and returns after about 16 px upward or a tap on
  the text (keep the existing hook if it already does this; only align thresholds). At the end of
  the story the rail stays hidden.
- "Aa" opens the existing text/appearance sheet; it moves out of More in both immersive and classic
  readers. Rail order: next, star, status, fetch, summarize (when available), **text**, share|open,
  more.
- Footer band: "Done" (back to the list) and "Next" (the next item as displayed in the list it came
  from, with its headline; hidden when none). Pull-to-next stays. Nothing new marks read.
- Images in dark, Black and warm-night themes render at `brightness(0.92)`; full brightness in the
  full-screen image viewer.
- Strings: `reader.footer.done` "Done" / "Concluir", `reader.footer.next` "Next" / "Próxima",
  `reader.rail.text` "Text" / "Texto"; time-neutral; never ellipsized (headlines wrap).
- Targets ≥ 44 px; Duo 951×669: nothing interactive or textual in x 467–483.
- No new dependency; commits `LEFTHOOK=0`, author `jfsdias <133046491+jfsdias@users.noreply.github.com>`.

## Review Focus

1. A very bright or very dark lead image must not make hero or footer text fall under 4.5:1.
2. Switching the reader theme while a story is open must repaint the body neutral at once and keep
   links ≥ 4.5:1.
3. A story without image and without feed colour must show a neutral hero/footer, never a blank
   flash or a grey block.
4. The last story in a list shows Done only; Next never points to a story outside the list.
5. Reduced motion: the rail fades without sliding; the footer appears without animation.

---

### Task 1: Body link colour helper

**Files:** Modify `src/utils/immersive-reader.js`; Test `src/utils/immersive-reader.test.js`

**Interfaces:**

- Produces: `resolveBodyLinkColor({ storyHue: number|null, themeLink: string, bodyBg: string, themeLinkLightness: number }): string`
  (returns the story-hued colour at that OKLCH lightness when ≥ 4.5:1 on `bodyBg`, else `themeLink`).

- [ ] **Step 1: Failing tests** — for each reader theme's body background (dark, `#000`, light,
      sepia, warm night) and story hues 0, 60, 120, 240, 300, the result is ≥ 4.5:1 on that background;
      `storyHue: null` returns `themeLink`; a hue that fails at the given lightness returns `themeLink`.
- [ ] **Step 2–4:** `node --test src/utils/immersive-reader.test.js` FAIL, implement (reuse the
      file's existing OKLCH and contrast helpers), PASS.
- [ ] **Step 5:** Commit `feat(reader): body links take the story hue only when it passes AA`.

### Task 2: Tint confined to hero and footer

**Files:** Modify `src/components/Article/ImmersiveReader.css`, `src/components/Article/ArticleDetail.jsx`
(apply the body link variable), Create `src/components/Article/ReaderFooterBand.jsx` (+ CSS)

**Interfaces:**

- Consumes: Task 1; existing `--imm-*-dark` / `--imm-*-light` variables and reader theme variables.
- Produces: `.imm-stage` body background = the reader theme surface; `.imm-hero` fade and
  `.imm-footer` use `--imm-bg`; `<ReaderFooterBand onDone nextEntry onNext />` (renders "Done", and
  "Next" + headline when `nextEntry` exists).

- [ ] **Step 1: Failing e2e** in `e2e/reader-story-tint.spec.js`: at 430×932 and 951×669, dark and
      Black themes, en-US and pt-BR: computed body background equals the theme surface (Black: rgb(0,0,0));
      hero fade and footer background equal the tint; paragraph, muted and link contrast ≥ 4.5:1 in
      body, hero and footer (measured from painted colours like the existing immersive e2e); the last
      story shows Done only; Next opens the next displayed item.
- [ ] **Step 2–4:** run the spec, FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(reader): story tint at the opening and footer only`.

### Task 3: "Aa" on the rail, rail thresholds, image dimming

**Files:** Modify `src/utils/immersive-reader.js` (`resolveReaderRailOrder`), `src/components/Article/ReaderRail.jsx`,
the classic reader action bar that hosts More, `src/hooks/useReaderChromeVisibility.js` (thresholds
only if they differ), reader CSS for image dimming; locales.

**Interfaces:**

- Produces: `resolveReaderRailOrder({canShare, canSummarize})` returns the order in Global
  Constraints; the More sheet no longer lists Text.

- [ ] **Step 1: Failing tests** — unit: rail order includes `text` before share/open; e2e: tapping
      "Aa"/"Texto" opens the text sheet in immersive and classic readers at 430×932; More has no Text
      item; rail hides after a 40 px downward scroll and returns after a 20 px upward scroll; at the end
      of the story the rail is hidden; images report `brightness(0.92)` in dark and 1 in the viewer.
- [ ] **Step 2–4:** FAIL, implement, PASS; `npm run -s test:src`.
- [ ] **Step 5:** Commit `feat(reader): text sheet on the rail`.

### Task 4: Docs, contract and full checks

**Files:** Modify `docs/design/immersive-reader.md` (tint regions, body palette, footer, rail order),
`e2e/scenario-contract.js` and `scripts/e2e-stability.test.js` (new scenario ids, version +1, pinned
count; update any existing test that pins the old whole-stage tint or the old rail order, keeping
its id).

- [ ] **Step 1:** Update docs and contract.
- [ ] **Step 2:** `npm run -s test:src`, `npm run -s test:scripts`, `npm run -s lint` (0 errors),
      `npx knip` (empty), `npm run -s build`, and the reader e2e specs (`e2e/*reader*.spec.js`,
      `e2e/immersive*.spec.js`, the new spec) pass.
- [ ] **Step 3:** Commit `docs(reader): story tint regions, footer band, rail order`.
