---
version: "alpha"
name: "Space - Visual Ideation Workspace"
description: "Space Visual Feature Section is designed for highlighting product capabilities and value points. Key features include reusable structure, responsive behavior, and production-ready presentation. It is suitable for component libraries and responsive product interfaces."
colors:
  primary: "#13A8FF"
  secondary: "#A8EFCF"
  tertiary: "#FFC4A6"
  neutral: "#F1F5F9"
  background: "#000000"
  surface: "#18181B"
  text-primary: "#F1F5F9"
  text-secondary: "#050505"
  border: "#27272A"
  accent: "#13A8FF"
typography:
  display-lg:
    fontFamily: "Chewy"
    fontSize: "42px"
    fontWeight: 400
    lineHeight: "42px"
  body-md:
    fontFamily: "System Font"
  label-md:
    fontFamily: "Patrick Hand"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: "30px"
    letterSpacing: "0.4px"
    textTransform: "uppercase"
rounded:
  md: "0px"
spacing:
  base: "12px"
  sm: "12px"
  md: "14px"
  lg: "14.33px"
  xl: "18px"
  gap: "12px"
  card-padding: "25px"
  section-padding: "61px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#09090B"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: "0px"
  button-secondary:
    textColor: "{colors.neutral}"
    rounded: "{rounded.md}"
    padding: "0px"
  button-link:
    textColor: "{colors.neutral}"
    rounded: "{rounded.md}"
    padding: "0px"
  card:
    rounded: "{rounded.md}"
    padding: "12px"
---

## Overview

- **Composition cues:**
  - Layout: Grid
  - Content Width: Bounded
  - Framing: Glassy
  - Grid: Strong

## Colors

The color system uses light mode with #13A8FF as the main accent and #F1F5F9 as the neutral foundation.

- **Primary (#13A8FF):** Main accent and emphasis color.
- **Secondary (#A8EFCF):** Supporting accent for secondary emphasis.
- **Tertiary (#FFC4A6):** Reserved accent for supporting contrast moments.
- **Neutral (#F1F5F9):** Neutral foundation for backgrounds, surfaces, and supporting chrome.

- **Usage:** Background: #000000; Surface: #18181B; Text Primary: #F1F5F9; Text Secondary: #050505; Border: #27272A; Accent: #13A8FF

## Typography

Typography pairs Chewy for display hierarchy with System Font for supporting content and interface copy.

- **Display (`display-lg`):** Chewy, 42px, weight 400, line-height 42px.
- **Body (`body-md`):** System Font.
- **Labels (`label-md`):** Patrick Hand, 20px, weight 700, line-height 30px, letter-spacing 0.4px, uppercase.

## Layout

Layout follows a grid composition with reusable spacing tokens. Preserve the grid, bounded structural frame before changing ornament or component styling. Use 12px as the base rhythm and let larger gaps step up from that cadence instead of introducing unrelated spacing values.

Treat the page as a grid / bounded composition, and keep that framing stable when adding or remixing sections.

- **Layout type:** Grid
- **Content width:** Bounded
- **Base unit:** 12px
- **Scale:** 12px, 14px, 14.33px, 18px, 22px, 24px, 28px, 36px
- **Section padding:** 61px
- **Card padding:** 25px
- **Gaps:** 12px, 16px, 28px

## Elevation & Depth

Depth is communicated through glass, border contrast, and reusable shadow or blur treatments. Keep those recipes consistent across hero panels, cards, and controls so the page reads as one material system.

Surfaces should read as glass first, with borders, shadows, and blur only reinforcing that material choice.

- **Surface style:** Glass
- **Borders:** 0.67px #27272A
- **Shadows:** rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.4) 0px 8px 18px 0px; rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.4) 0px 8px 30px 0px; rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.5) 0px 6px 18px 0px, rgba(255, 255, 255, 0.1) 0px 0px 0px 1px inset
- **Blur:** 18px, 12px

## Shapes

Shapes rely on a tight radius system anchored by 4px and scaled across cards, buttons, and supporting surfaces. Icon geometry should stay compatible with that soft-to-controlled silhouette.

Use the radius family intentionally: larger surfaces can open up, but controls and badges should stay within the same rounded DNA instead of inventing sharper or pill-only exceptions.

- **Corner radii:** 4px, 5px, 10px, 12px, 9999px
- **Icon treatment:** Linear
- **Icon sets:** Solar

## Components

Anchor interactions to the detected button styles. Reuse the existing card surface recipe for content blocks.

### Buttons
- **Primary:** background #13A8FF, text #09090B, radius 0px, padding 0px, border 0px 0.666667px 0px 0px solid #27272A.
- **Secondary:** text #F1F5F9, radius 0px, padding 0px, border 0px 0.666667px 0px 0px solid #27272A.
- **Links:** text #F1F5F9, radius 0px, padding 0px, border 0px solid rgb(229, 231, 235).

### Cards and Surfaces
- **Card surface:** radius 0px, padding 12px, shadow none.
- **Card surface:** background #13A8FF, radius 0px, padding 12px, shadow none.
- **Card surface:** background #A8EFCF, border 0px solid rgb(229, 231, 235), radius 0px, padding 25px, shadow rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.4) 0px 8px 18px 0px.

### Iconography
- **Treatment:** Linear.
- **Sets:** Solar.

## Do's and Don'ts

Use these constraints to keep future generations aligned with the current system instead of drifting into adjacent styles.

### Do
- Do use the primary palette as the main accent for emphasis and action states.
- Do keep spacing aligned to the detected 12px rhythm.
- Do reuse the Glass surface treatment consistently across cards and controls.
- Do keep corner radii within the detected 4px, 5px, 10px, 12px, 9999px family.

### Don't
- Don't introduce extra accent colors outside the core palette roles unless the page needs a new semantic state.
- Don't mix unrelated shadow or blur recipes that break the current depth system.
- Don't exceed the detected minimal motion intensity without a deliberate reason.

## Motion

Motion stays restrained and interface-led across text, layout, and scroll transitions. Easing favors ease. Scroll choreography uses GSAP ScrollTrigger for section reveals and pacing.

**Motion Level:** minimal

**Easings:** ease

**Scroll Patterns:** gsap-scrolltrigger
