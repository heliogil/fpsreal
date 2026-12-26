---
name: Rei do FPS
description: Wind-Tunnel Monograph & Price-per-Frame Ledger
colors:
  aero-blue: "#38BDF8"
  aero-blue-light: "#7DD3FC"
  aero-blue-deep: "#0277B6"
  crown-gold: "#F5C451"
  mint-emerald: "#34D399"
  slate-canvas: "#0D1117"
  graphite-plane: "#131A24"
  titanium-control: "#1B2432"
  porcelain-canvas: "#F7F9FC"
  glacier-plane: "#EDF2F8"
  ink-primary: "#E8EEF6"
  ink-secondary: "#9FB0C6"
typography:
  display:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.026em"
  headline:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.026em"
  body:
    fontFamily: "Familjen Grotesk, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  telemetry:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.25
    fontFeature: "tnum"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "28px"
  xl: "64px"
components:
  button-primary:
    backgroundColor: "{colors.aero-blue}"
    textColor: "{colors.slate-canvas}"
    rounded: "{rounded.md}"
    padding: "12px 22px"
  button-secondary:
    backgroundColor: "{colors.graphite-plane}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "11px 18px"
---

# Design System: Rei do FPS

## Overview
**Creative North Star: "The Wind-Tunnel Monograph"**

Rei do FPS combines an aerospace wind-tunnel plate with a comparative consumer hardware ledger. Instead of trapping data inside grids of bordered dark cards, neon gamer badges, or numbered SaaS kickers (`01 / 02`), the interface alternates flat architectural planes (`#111317` and `#171B21` in dark; `#F5F3EE` and `#ECE9E1` in light) divided by crisp `1px` hairlines so comparisons happen across shared baselines.

The 1:100 mm 3D CAD case and Navier-Stokes airflow simulation sit unobstructed in a dedicated specimen stage, with controls and telemetry docked cleanly in top and bottom rails rather than floating over the model.

**Key Characteristics:**
- Flat architectural tonal planes instead of nested card grids
- Shared horizontal baselines for comparing FPS and `R$/FPS` across tiers
- Single warm Signal Gold accent (`#E5B84B`) reserved for the Crown and primary action
- Minimum `12px` functional UI floor and WCAG AA+ (`≥5.0:1`) secondary text contrast

## Colors
Restrained two-plane graphite/paper neutrals with one warm signal accent and semantic telemetry hues.

### Primary
- **Signal Gold** (`#E5B84B` dark / `#8A6100` light): Reserved exclusively for the Crown mark, primary action button, and leading efficiency bar.
- **Signal Gold Light** (`#F0CA6D` dark / `#725000` light): Inline links and active tabular readouts.

### Secondary
- **Anodized Teal** (`#4FD1C5` dark / `#0F766E` light): Safe thermal clearance, cool intake airflow, verified store freshness, and historical price lows.

### Neutral
- **Slate Canvas** (`#111317`) & **Graphite Plane** (`#171B21`): Alternating full-width dark surfaces without radial brown haze.
- **Paper Canvas** (`#F5F3EE`) & **Warm Vellum** (`#ECE9E1`): Light theme surfaces.
- **Ink Primary** (`#EDF0F5`) & **Ink Secondary** (`#B0B8C7`, `7.6:1` contrast): High-legibility reading hierarchy.

## Typography
**Display Font:** `Bricolage Grotesque` (600, 700, 800) gives headlines unmistakable optical character.
**Body & Menu Font:** `Familjen Grotesk` (400–700) keeps menus (`15.5px`) and explanations crisp and uncrowded.
**Telemetry Font:** `JetBrains Mono` (`tabular-nums`) is strictly reserved for measurements (`R$`, `FPS`, `mm`, `W`, `dBA`, `Hz`), never uppercase decorative eyebrows.

### Hierarchy
- **Display** (`800`, `clamp(38px, 5.2vw, 62px)`, `1.01`, `-0.026em`): Primary page thesis.
- **Headline** (`700`, `clamp(26px, 3.3vw, 38px)`, `1.08`, `text-wrap: balance`): Section anchors without kickers or section numbers.
- **Body** (`400`, `16px`, `1.55`, `60ch` max measure, `text-wrap: pretty`): Plain-language explanations.
- **Label & Telemetry** (`500–700`, `12.5px–15px`): Controls, specifications, and tabular metrics.

## Layout
Max container width `1380px` with `clamp(18px, 4vw, 48px)` inline gutters. Related records align in open hairline tables (`.arena-ledger`, `.monitor-matrix`, `.workbench-split`) rather than isolated cards.

## Elevation & Depth
Flat tonal layering (`--bg-0` vs `--bg-1`) carries section pacing. Shadows (`0 20px 52px rgba(0, 0, 0, 0.46)`) appear only on temporary drawers and the expandable header tools tray.

## Shapes
Restrained `6px–12px` radii on interactive controls and the 3D viewport frame; `1px` full hairlines (`rgba(237, 240, 245, 0.13)`) divide ledger rows.

## Components
- **Architectural Header (`.arch-header`)**: Single `66px` bar with isolated wordmark, `15.5px` borderless underlined links (`Builds`, `Montar 3D`, `Upgrade`, `Monitores`, `Jogos`), one `Ferramentas` horizontal tray toggle, and one primary CTA.
- **3D Specimen Stage (`HeroGabinete`)**: Unobstructed 3D canvas flanked by docked top scenario tabs and bottom 4-column physics telemetry strip.
- **Connected Budget Ruler (`.budget-ruler`)**: Segmented horizontal scale for direct budget jumps without pill clutter.
- **Arena & Monitor Ledgers (`.arena-row`, `.monitor-row`)**: Full-width interactive rows plotting metrics on shared horizontal tracks.

## Do's and Don'ts
- **Do** always pair every FPS estimate with its resolution (`1080p`, `1440p`, `4K`) and public confidence band (`±15–20%`).
- **Do** separate dense sections with full-bleed tonal plane shifts (`.plane-band-alt`) and `1px` hairlines.
- **Don't** place numbered labels (`01 ·`, `02 ·`) or uppercase monospace eyebrows above headings.
- **Don't** nest cards inside cards, scatter pill badges in navigation, or set functional UI text below `12px`.
