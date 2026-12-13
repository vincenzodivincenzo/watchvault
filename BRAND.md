# WatchVault: Brand Guidelines

**Concept: clay.** WatchVault is your private archive of everything you have
watched, and it should feel like a set of objects you can pick up: soft,
tactile, a little playful. Posters carry the colour; the interface around them
is lilac paper under a film grain, with one violet accent and one tangerine
counterpart.

The physical rule behind every component:

- **Raised** (soft highlight on top, soft shadow below) = something you press:
  buttons, chips, cards, the active nav pill.
- **Sunken** (inner shadow) = something you type into or that holds a value:
  inputs, date fields, progress tracks, chart tracks, count badges.
- **Pressed in** = a toggle that is on (Favorite, an active filter chip).
  On-state never looks like the primary button.

The component base is **shadcn/ui** (Radix + Tailwind 4, `src/components/ui`),
skinned by these tokens. Icons are **Lucide**; sheet buttons turn a leading
glyph in their label (`✓ ＋ ✕ ❤️ 🤍 ←`) into the matching Lucide icon, so
callers never import icons for actions.

---

## 1. Color

Light (**Clay**) is the default; dark (**Clay Night**) is its companion.

| Role | Clay (light) | Clay Night (dark) | Use |
|---|---|---|---|
| Page | `#ebe8f2` | `#14121f` | window background, with a violet glow top-left and a tangerine glow bottom-right |
| Surface | `#f8f7fc` | `#1d1a2c` | cards, panels, sheets |
| Surface-2 / 3 | `#efedf6` / `#e3e0ee` | `#262238` / `#312c47` | sunken wells, inputs |
| Ink | `#1c1a2e` | `#f3f1fb` | primary text |
| Ink-2 | `#4a4763` | `#c6c2da` | secondary text, overview prose |
| Muted | `#6c6985` | `#9894b0` | labels, hints (passes 4.5:1 on surface) |
| **Violet** (accent) | `#6a4cf5` | `#7a5cff` | primary buttons, active state, links; white text on it |
| Tangerine (accent-2) | `#ff7a45` | `#ff8a4c` | logo and page glow only, never a button |
| Good | `#12a179` | `#2fcf98` | watched checks |
| Danger | `#e5484d` | `#ff6b70` | destructive actions only |
| Star | `#f5a524` | `#ffb938` | rating stars only |

**Grain:** `--grain` is an SVG noise tile laid over the whole page
(`body::after`, 7% light, 9% dark) and inside every filled accent (primary
buttons, progress, bars, checks), so colour reads as a material.

### Chart colors

| Series | Light (`#f8f7fc`) | Dark (`#1d1a2c`) |
|---|---|---|
| Movies | `#6a4cf5` violet | `#8f78ff` |
| Episodes / TV | `#e8692e` tangerine | `#ff8a4c` |

Violet and tangerine stay apart under the common colour-vision deficiencies
and each clears 3:1 on its surface. Calendar heat ramp (sequential violet):
light `#e9e5f5 → #cfc3fb → #a993f8 → #7d5ff3 → #4f2fc9`;
dark `#262238 → #3b2f7a → #5a45c0 → #7d62f5 → #b8a8ff`.
Bars are rounded (7px), sit on faint 45px gridlines, carry a top highlight
and grain; horizontal bars sit in a sunken pill track.

**Rules:** violet = interaction, green = watched, red = destructive, gold =
stars. Text always wears ink tokens, never series colours.

## 2. Typography (all free, bundled via Fontsource)

| Font | Role | Rules |
|---|---|---|
| **Bricolage Grotesque** (variable) | Display: page titles, sheet titles, shelf headings, hero numbers, wordmark | 700 to 800, tight tracking (-0.02 to -0.04em). No italics anywhere. |
| **Plus Jakarta Sans** (variable) | Everything else | 14.5px body at 1.5 line-height; 600 to 650 for buttons and labels. Nothing below 11.5px. |
| **Geist Mono** (variable) | Metadata: episode codes, dates, axis labels, counts | Small sizes only. Never paragraphs, never tags. |

## 3. Shape & space

- Radius scale: 10px small controls, 14px buttons and inputs, 20px cards and
  panels, 26px sheets, pill for chips and tags.
- Depth comes from the clay shadows (`--card-shadow`, `--clay-hi`,
  `--clay-sink`), not from borders: raised surfaces have no border.
- Posters are sacred: 2:3, never cropped, never tinted. Badges sit on top as
  blurred pills: state top-left, heart top-right, ENDED bottom-right in the
  neutral scrim, never red.
- Motion: buttons lift 1px on hover and sink 1px on press; cards lift 4px
  with a slight tilt. All of it switches off under `prefers-reduced-motion`.

## 3a. Logo

Apple-style and flat: one white glyph (a ring around a rounded play
button) on a smooth violet tile with a warm tangerine corner. No grain,
no bevels, no extra detail, so it reads at 16px. One source: `src/logo.svg`.
The in-app mark (`VaultMark`) loads it directly; `scripts/make-icon.sh`
renders it onto a padded 1024 canvas and runs `tauri icon` for every app
icon size. Edit the SVG, run the script, rebuild.

## 3b. Sheets: one decision at a time

A title you do not own asks first whether you have seen it. The unseen state
offers **I've seen it / Add to watchlist / Not interested**. "I've seen it"
swaps in the date, stars and Favorite with **Log as watched**, and removes the
watchlist and dismiss options. Suggestions are filtered against the live
library at render, so anything you log or add elsewhere drops out of Home
straight away.

## 4. Voice

Labels are quiet and factual ("277 movies watched", "added Mar 6, 2026");
insight copy may be warm and personal ("that's your patience threshold").
Numbers get the display face when they're the point, mono when they're metadata.

## 5. Implementation

The single source of truth is `src/styles.css`: the token blocks at the top
define every value above for both themes (`:root` / `:root[data-theme="dark"]`),
and the **CLAY SKIN** block at the end of the file holds the component
treatment (raised, sunken, pressed). To restyle, change tokens first, then
the clay skin; leave the older component rules above it alone.
