# PathDSP-X design system: "Assay plate"

This file is the single source for how the PathDSP-X site looks, moves and speaks. `web/css/app.css` holds the same values as CSS variables. When the two disagree, fix the CSS.

## 1. Brand and thesis

PathDSP-X predicts how strongly a cancer cell line responds to a drug, from pathway scores, and says how sure it is.

Thesis of the site: **a model is only worth showing if it was tested on data it never saw, and the page should make that test visible.** Every screen therefore leads with a held-out number, its uncertainty and where it came from (run ID, dataset, number of pairs).

The look comes from the lab, not from software. A drug screen is run on a 384-well plate: a grid of small round wells, each holding one cell line, each ending up paler or deeper in colour depending on the response. That plate is the brand.

## 2. Audience and the one job

The site has two modes. **Everyone** sees Home, Predict and Results, with the baseline (PathDSP as published) and the enhanced models (Model A, Model B) and the scores that matter. **Admin mode** (the switch in the footer, remembered in the browser) adds Train, Live, the machine status, every run and every training detail.


- **Who:** project reviewers and examiners, the mentor, and classmates who train models. They are technical, short on time, and check claims.
- **The one job:** let a visitor run one prediction and trust or distrust it within a minute.
- **Primary action everywhere:** "Run a prediction". Secondary: "Read the results".

## 3. Palette (OKLCH only, named roles)

No hex, no pure black, no pure white. Every neutral is tinted towards a cool blue-grey (hue 250 to 258); violet and lavender are not used for grounds or tints. One saturated accent.

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--bg` | `oklch(0.966 0.008 250)` | `oklch(0.2 0.028 258)` | page ground (about 60 % of any screen) |
| `--surface` | `oklch(0.988 0.004 250)` | `oklch(0.24 0.032 258)` | inputs, tables, menus |
| `--sunken` | `oklch(0.938 0.012 250)` | `oklch(0.175 0.025 258)` | tinted bands, chips, segmented controls |
| `--ink` | `oklch(0.26 0.06 258)` | `oklch(0.94 0.012 250)` | text, primary lines in charts (about 30 %) |
| `--ink-2` | `oklch(0.45 0.04 256)` | `oklch(0.77 0.022 252)` | secondary text, axis labels |
| `--ink-3` | `oklch(0.58 0.03 255)` | `oklch(0.63 0.026 254)` | hints, disabled |
| `--line`, `--line-2` | `oklch(0.885 0.014 252)`, `oklch(0.81 0.02 252)` | `oklch(0.33 0.032 258)`, `oklch(0.41 0.036 258)` | hairlines, control borders |
| `--accent` | `oklch(0.6 0.23 355)` | `oklch(0.7 0.2 355)` | the one saturated colour: primary button, active state, the response (about 10 %) |
| `--accent-ink` | `oklch(0.5 0.21 355)` | `oklch(0.8 0.15 355)` | accent used as text or focus ring |
| `--accent-wash` | `oklch(0.93 0.045 350)` | `oklch(0.32 0.09 350)` | selected backgrounds |
| `--on-accent` | `oklch(0.985 0.01 350)` | `oklch(0.2 0.04 350)` | text on the accent |
| `--warn`, `--warn-wash` | `oklch(0.52 0.13 60)`, `oklch(0.94 0.05 80)` | `oklch(0.82 0.12 80)`, `oklch(0.32 0.06 70)` | problems that need an action |
| `--well-0 / -1 / -2` | `oklch(0.9 0.02 250)` to `oklch(0.56 0.24 355)` | `oklch(0.34 0.04 256)` to `oklch(0.78 0.18 355)` | the well scale: pale = weak response, deep pink = strong |

**Chart series** (`--s1` to `--s5`), used only when a chart must tell categories apart (feature blocks CHEM, DG, EXP, MUT, CNV; the five studies). The order is fixed and was checked with a colour-blindness validator in both themes: pink, indigo, amber, blue, green. A series keeps its colour everywhere.

**Light or dark:** light is the default because the plate metaphor is a pale plastic plate under lab light. Dark is a full second theme, not an inversion: its values were chosen separately and the 3-D scenes read the theme. The switch is in the top bar and is remembered.

## 4. Type

| Role | Family | Notes |
| --- | --- | --- |
| Display | **Bricolage Grotesque** (variable) | headings and big figures; weight 640, tracking −0.022em, line height 1.04 |
| Body | **Public Sans** (variable) | 16 px, line height 1.55; lines kept under about 76 characters |
| Data | **JetBrains Mono** | run IDs, model tags, step numbers only |

Scale: hero title `clamp(2.1rem, 3.6vw, 3.45rem)` with the one-line claim below it in the accent, page title `clamp(2.1rem, 4.6vw, 3.3rem)`, section 1.42rem, figure title 0.93rem, body 1rem, note 0.86rem. Sentence case everywhere. No all-caps labels, no letter-spaced eyebrows, no gradient text, no single coloured word inside a headline. Numbers use tabular figures in tables and tiles. Fonts are served from `web/fonts/` (OFL), so the site works offline.

## 5. Layout and spacing

- Max width 1280 px, side padding `clamp(18px, 4vw, 56px)`. Content is left aligned; nothing is centred except the plate itself.
- Spacing steps: 4, 8, 12, 16, 22, 26, 34, 46, 70 px, and section gaps of `clamp(70px, 11vw, 150px)` on Home.
- **Whitespace over boxes.** Groups are separated by space and hairlines. Cards are not the default container. Metrics sit in a "band": one row split by hairlines, the first figure larger.
- Radius: 10 px on inputs and tables, full round on buttons, chips and wells. Shadows are not used for hierarchy.
- Tool pages (Predict, Results, Train, Live) share one skeleton: title, one-sentence purpose, the picker, then the content. Train numbers its sections 1 to 5 because they are a real sequence.
- Breakpoints: 980 px (two columns become one), 820 px (nav collapses to a menu button). Nothing scrolls sideways at 390 px; wide tables scroll inside their own frame.

## 6. Signature element

**The well.** A circle that fills with colour in proportion to a response.

- Home hero: a 384-well plate in 3-D, filled with the *measured* responses of three real drugs across about 300 cell lines each, ordered by tissue. Switching the drug re-dyes the plate.
- Predict: the answer is one large well, coloured on the same scale.
- Live: one well per model, filling as models finish.
- Small uses: the brand mark, the status dot, list markers.

The second 3-D piece is the pathway graph on Home: the real 196 PID pathways and 3,342 gene-overlap links the graph model uses. It can be turned and clicked.

Rule: a well always encodes data. It is never used as decoration.

## 7. Motion

Libraries: GSAP 3 with ScrollTrigger, Lenis for scrolling, Three.js for the two scenes. All are local copies in `web/vendor/`.

**Structural motion (carries meaning)**
- Load-in on Home: headline lines rise, then the plate fills well by well in a wave from one corner. This is the one orchestrated moment.
- Plate re-dye when the drug changes; node highlight when a pathway is picked.
- Nothing fades in on scroll. The only scroll-driven motion is the step highlight beside the pathway graph and the plate's parallax.
- The nav starts open over the hero and settles into a bar after the first screen.

**Polish**
- Lenis smooth scrolling (fine pointers only), hero parallax on the plate, a still film grain over the page at 5 % opacity, a dot-and-ring cursor on Home, a magnetic pull on the primary action.
- Micro-interactions: buttons lift 1 px on hover and press on click, nav links draw their underline, switches slide, segmented controls move their pill, progress bars ease. Touch targets are at least 44 px.

**Timing:** ease `cubic-bezier(0.22, 0.8, 0.24, 1)`; 0.2 to 0.3 s for controls, 0.6 to 0.9 s for reveals, 1.4 s for the plate fill.

**Restraint rule:** one moving thing at a time, and motion only where it explains a change. After the polish pass one effect was removed on purpose: the grain does not animate, and the custom cursor is limited to Home so it never gets in the way of forms and tables.

**Reduced motion and touch:** with `prefers-reduced-motion`, there is no smooth scroll, parallax, cursor, magnet, grain or reveal; the plate and graph render as still images. On touch screens the cursor, magnet, grain and smooth scroll are off.

## 8. Components

- **Buttons:** pill shape. `primary` (accent fill) appears once per view. Default is outlined. `quiet` is text only. Labels name the action: "Predict the response", "Start training", "Delete this run".
- **Band:** a row of figures split by hairlines; the key figure is larger, an accent figure is pink.
- **Facts:** a wrapped row of small sunken chips for settings and provenance.
- **Table:** sticky header, click a heading to sort, numbers right aligned, own scroll frame.
- **Tabs, segmented control, switch, select, number input, searchable picker** (type any words, every word must match).
- **Fold:** a disclosure row for long or secondary content (per-fold table, console log).
- **Message:** `warn` for problems with a way out, `plain` for neutral notices. Empty states say what will appear and link to the page that creates it.
- **Charts (SVG):** density scatter, lines, dots with mean, horizontal and stacked bars, matrix, strip. Thin marks, hairline grid, direct labels where there is room, a legend for two or more series, tooltips on hover.
- **Status pill:** GPU in use, idle or none, and the run that is training.
- **Toast and dialog:** confirmations and anything destructive.

## 9. Copy rules

- Plain words first. Say what something is, then the term: "how sure (90 % range)".
- Every claim carries its number and its source. No adjectives doing a number's job.
- Sentence case. No em dashes. No emoji. No exclamation marks. No "seamless", "powerful", "unlock", "revolutionary".
- Buttons name the action and keep the same word through the flow ("Start training" then "Training started").
- Errors say what happened and what to do next. They do not apologise.
- Limits are stated on the page ("What it does not do"), not hidden.
- Research use only. Predictions are for cell lines in the laboratory and are not medical advice.

## 10. Assets plan

No photographs, no stock images, no generated illustrations. Every visual is drawn from the project's own data:

| Visual | Source |
| --- | --- |
| 3-D plate | `web/data/plate.json`, measured responses from `input.txt` (Dabrafenib, Nutlin-3a, Lapatinib) |
| 3-D pathway graph | `web/data/graph.json`, the PID gene sets in `refs/` at Jaccard ≥ 0.05 |
| Charts | the run files in `runs/` through `/api` |
| Grain | an inline SVG noise filter |

Both data files are rebuilt with `python tools/build_web_data.py`. If WebGL is missing, the plate falls back to a flat SVG grid and the graph to its text readout.

## 11. Conversion essentials

- The first screen answers three questions without scrolling: what this is, why it can be believed, what to do next.
- One primary action per view, in the accent colour.
- Proof sits next to the claim: each result on Home links to the run that produced it.
- The tool is one click from anywhere through the top bar, and the status pill shows whether the machine is busy.
- Trust items are always visible in the footer: team, mentor, base paper, code and data links, the research-use line.

## 12. Anti-patterns (do not ship)

- Pure `#000` or `#fff`, hex colours, grey that is not tinted.
- A second saturated colour used as decoration.
- Gradient text, glass blur, glowing shadows, neon on black.
- A grid of identical rounded cards, or a hero made of one big number and three small stats.
- Inter or system-default body type; all-caps tracked labels; emoji as bullets.
- Em dashes, filler headings above every block, arrows glued to link text.
- Motion on every element, scroll-jacking, anything that moves under reduced motion.
- A well, a 3-D scene or a chart that does not show real data.

## 13. References

- The object itself: a 384-well microplate after a viability assay.
- Lab instrument panels and printed assay reports: dense, labelled, calm.
- Scientific figure style: thin marks, direct labels, one highlight colour.
- Base paper: Tang and Gottlieb, Scientific Reports 11, 3128 (2021). Benchmark: IMPROVE cross-study analysis.
