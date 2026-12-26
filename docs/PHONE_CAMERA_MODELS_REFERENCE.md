<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./PHONE_CAMERA_MODELS_REFERENCE.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./PHONE_CAMERA_MODELS_REFERENCE.ar.md">العربية</a></sub>
</div>

---

# Official Phone Hardware, Camera & Button Specifications Matrix

This document is the canonical **Ground Truth** specification for Apple iPhone and Samsung Galaxy models, used when generating and QA-checking 3D phone-case renders with 100% hardware accuracy.

---

## 1. Side Buttons & Cutouts Ground Rules

### A. Mute Switch vs. Action Button
- **Open Physical Mute Switch Cutout:** All iPhone 6 through iPhone 14 series models, plus standard **iPhone 15** and **iPhone 15 Plus**. Case design uses an open oval cutout on the upper-left edge so the user can toggle the mechanical switch.
- **Solid Tactile Action Button Cover:** **iPhone 15 Pro / 15 Pro Max**, all **iPhone 16** models (16, 16 Plus, 16 Pro, 16 Pro Max), and all **iPhone 17** models (17, 17 Air/Slim, 17 Pro, 17 Pro Max). Case design uses a molded covered button, never a hollow cutout.

### B. Camera Control Button
- **Models:** Exclusive to all **iPhone 16** and **iPhone 17** models.
- **Placement:** Lower-right edge (~2 cm below the Side/Power button) for landscape index-finger control.
- **Case Design:** Smooth recessed beveled cutout or capacitive sapphire surface — never a raised mechanical button cap.

### C. Volume & Power Buttons
- **Left Edge:** Mute switch / Action button on top, two separate Volume Up / Down buttons below.
- **Right Edge:** Side / Power button in upper middle; Camera Control below on iPhone 16 and 17 series.

### D. Bottom Edge Ports
- **Lightning:** All iPhone 14 and older models.
- **USB-C:** All iPhone 15, 16, and 17 series models.

---

## 2. Apple iPhone Model Breakdown

### iPhone 17 Pro / iPhone 17 Pro Max (2025/2026 Flagship)
- **Display:** 6.3" (17 Pro) / 6.9" (17 Pro Max), ultra-thin bezels, titanium frame.
- **Camera Architecture:** Full-width horizontal **Camera Plateau** matching the exact titanium body color (Space Black, Cosmic Orange / Deep Copper, or Silver/White Titanium) — never unpainted raw metal.
- **Strict Sensor Layout:**
  - Left side: 3 large circular 48MP lenses in a triangle (Main top-left, Ultra-Wide bottom-left, Periscope Telephoto middle-right).
  - Right side: True Tone LED flash top-right, dark LiDAR sensor bottom-right, pinhole mic centered between them.
- **Case Cutouts:** Action button cover + separate volume buttons (left); Power button + recessed Camera Control cutout (right); USB-C port + speaker grilles (bottom).

### iPhone 16 Pro / iPhone 16 Pro Max
- **Display:** 6.3" (16 Pro) / 6.9" (16 Pro Max).
- **Camera Layout:** Rounded square bump, 3 triangular lenses, flash top-right, LiDAR bottom-right, mic centered.
- **Buttons/Ports:** Covered Action button + volume (left), Power + Camera Control cutout (right), USB-C (bottom).
- **Official Colors:** Desert Titanium, Natural Titanium, White Titanium, Black Titanium.

### iPhone 16 / iPhone 16 Plus
- **Display:** 6.1" (16) / 6.7" (16 Plus).
- **Camera Layout:** Vertical pill island (2 stacked lenses); flash sits **outside** the island on the rear glass to the right.
- **Buttons/Ports:** Covered Action button (left), Power + Camera Control cutout (right), USB-C (bottom).
- **Official Colors:** Black, White, Pink, Teal, Ultramarine.

### iPhone 15 Pro / iPhone 15 Pro Max
- **Display:** 6.1" (15 Pro) / 6.7" (15 Pro Max).
- **Camera Layout:** Rounded square, 3 triangular lenses + flash + LiDAR.
- **Buttons/Ports:** Covered Action button (first generation), Power only (NO Camera Control), USB-C.
- **Official Colors:** Natural, Blue, White, Black Titanium.

### iPhone 15 / iPhone 15 Plus
- **Camera Layout:** Rounded square, **diagonal** dual lenses (top-left, bottom-right).
- **Buttons/Ports:** Open **Mute Switch cutout** (no Action button), Power only, USB-C.
- **Official Colors:** Black, Light Blue, Pastel Green, Soft Yellow, Soft Pink.

### iPhone 14 Pro / iPhone 14 Pro Max
- **Camera Layout:** Large rounded square, 3 triangular lenses + flash + LiDAR.
- **Buttons/Ports:** Open Mute Switch cutout, Power, **Lightning**.
- **Official Colors:** Deep Purple, Space Black, Silver, Gold.

### iPhone 14 / 14 Plus & iPhone 13 / 13 mini
- **Camera Layout:** Square with diagonal dual lenses.
- **Buttons/Ports:** Open Mute Switch cutout, Lightning.

### iPhone 13 Pro / 13 Pro Max & iPhone 12 Pro / 12 Pro Max
- **Camera Layout:** Square, 3 triangular lenses + flash + LiDAR.
- **Buttons/Ports:** Open Mute Switch cutout, Lightning.

### iPhone 12 / 12 mini & iPhone 11
- **Camera Layout:** Square with vertical dual lenses + flash on the right inside the square.
- **Buttons/Ports:** Open Mute Switch cutout, Lightning.

### iPhone 11 Pro / 11 Pro Max
- **Camera Layout:** Square, 3 triangular lenses without LiDAR.
- **Buttons/Ports:** Open Mute Switch cutout, Lightning.

### iPhone 7 / 8 / SE (2nd & 3rd Gen)
- **Camera Layout:** Single raised round lens on the far left with flash beside it.
- **Buttons/Ports:** Open Mute Switch cutout, Lightning.

---

## 3. Samsung Galaxy Ultra Series

### Galaxy S24 Ultra / S25 Ultra / S26 Ultra
- **Design:** Sharp 90° boxy titanium chassis with flat sides.
- **Camera Layout:** Floating individual lens rings (no island):
  - Left column: 3 large rings (Ultra-Wide, 200MP Main, Periscope Telephoto).
  - Right column: Laser AF top, LED flash middle, 3x Telephoto bottom.
- **Buttons/Ports:**
  - **Right Edge:** ALL buttons (Power + unified Volume rocker).
  - **Left Edge:** Completely smooth — zero buttons or cutouts.
  - **Bottom Edge:** USB-C, mic, speaker grille, and dedicated **S-Pen slot** at bottom-left corner.
- **Official Colors:** Titanium Black, Titanium Gray, Titanium Violet, Titanium Yellow.

---

## 4. Physical Case Fidelity Protocol

Before generating or approving any case render from real store photos, strictly verify:
1. **Dual-Texture Partitioning:** Check if the case splits materials (e.g., perforated leather top + smooth leather bottom) — never flatten into a single texture.
2. **Dividing Line Scale & Order:** Match exact thickness (e.g., 2–3 mm pinstripe vs wide band), angle, start/end points, and stripe color sequence (e.g., BMW M: light blue, navy, red).
3. **Logo Placement & Margins:** Place logos inside the exact material zone with authentic breathing room and 3D material finish (raised chrome, enamel, silver ring).
4. **Edges & Construction:** Preserve seamless molded TPU edges without hallucinating stitching threads (and preserve genuine stitching when present).

---

## 5. Mandatory 10-Point Case Render QA Checklist

Every single item must pass **100%** before approval; failing any item equals **REJECTED**:

| # | Inspection Item | Acceptance Criteria | Instant Failure |
| :-: | :--- | :--- | :--- |
| 1 | **Flash Count & Position** | Single LED flash in canonical spot (top-right of plateau) | Two flashes appearing |
| 2 | **Rear Mic Hole** | Single pinhole mic between flash and LiDAR | Extra/random holes between lenses |
| 3 | **Lens Cluster Cleanliness** | Solid clean titanium between the 3 lenses | White dots, pits, or artifacts between lenses |
| 4 | **Device & Plateau Color** | Plateau matches body color (Space Black, Cosmic Orange, etc.) | Raw unpainted metal or random beige/gold |
| 5 | **Cutout Architecture** | Matches box model (wide plateau for 17 Pro) | Small square cutout or wrong generation |
| 6 | **Texture Partition** | Matches both textures accurately | Flattened to one uniform material |
| 7 | **Pinstripe Scale** | Accurate thin 2–3 mm diagonal line | Thick wide stripe dominating the back |
| 8 | **Logo Placement** | Correct zone below line with clean margins | Placed on wrong zone or clipped at edge |
| 9 | **Edges Construction** | Clean seamless molded TPU when original is seamless | Hallucinated stitching on smooth bumper |
| 10 | **Side Buttons & Cutouts** | Exact generation controls (Action cover, Camera Control) | Open mute switch on new generation or vice versa |
