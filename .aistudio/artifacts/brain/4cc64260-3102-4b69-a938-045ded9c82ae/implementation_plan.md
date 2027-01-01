# Hexhaven Visual & 3D Graphics Overhaul (Pass 1: 3D Ocean World)

Transform Hexhaven's 3D world from a flat tabletop style into a lush, living Mediterranean island sitting directly in an open ocean stretching to the horizon—lit by a visible setting Mediterranean sun on one side, with carved dark-wood hex plinths, cliff skirts, rich instanced biome dioramas, and crisp tactile player pieces—while leaving all server logic, rules, bots, multiplayer rooms, Coach, diagnostics, and stress tests untouched.

## User Review & Critical Decisions

> [!IMPORTANT]
> Confirmed preferences from our design alignment are locked in below. Approve to begin the full modular 3D rebuild.

- **Open Mediterranean Ocean & Setting Sun (Confirmed):** The island sits directly on an expansive ocean reaching the horizon—never on a table—with a visible glowing setting Mediterranean sun sky dome on one side casting warm golden-amber sunlight, a glittering sun reflection path across the waves, and warm-to-cool twilight horizon haze on the opposite side.
- **Lush High-Detail Instanced Dioramas (Confirmed):** Every hex biome is densely populated with multi-part instanced miniatures (swaying pines and broadleafs, terraced clay brick hills, golden wheat fields with barn/windmill silhouettes, fenced sheep pastures, snow-capped mountain peaks with drifting mist, and sculpted desert dunes with an oasis palm) running smoothly at 60fps even on 30-hex 6P boards.
- **Carved Dark-Wood Plinths & Cliff Skirts (Confirmed):** Each tile sits on a thick beveled dark-walnut plinth with recessed borders where roads and settlements rest cleanly, wrapped around the outer island perimeter by rocky cliff and sandy beach skirts meeting animated shoreline seafoam.
- **Strict Pass 1 Scope Guard:** Zero files inside the backend engine are modified; all existing `Board3D` props, tooltips, `#1/#2/#3` Coach hover markers, overlays, Robber hop animation, `5px` orbit-vs-click guard, Animations ON/OFF toggle, 4P/6P layouts, and GPU cleanup remain intact. All textures, shaders, and geometry are 100% offline procedural (zero external image/model URLs).
- **4 WebGL Rendering Safeguards (Confirmed):**
  1. *Fixed-Size GLSL Seafoam Uniform Array:* `uHexCenters[30]` + `uHexCount` with explicit `0..29` bounded loop (`if (i >= uHexCount) break;`) so dynamic 4P/6P shoreline seafoam compiles reliably across all WebGL/ANGLE drivers.
  2. *Balanced Sunset Azimuth & Fill:* Setting sun placed ~35–45° off to one side in the far upper backdrop (~25–30° key elevation) paired with a soft warm front-quarter fill light and `OrbitControls` `maxPolarAngle` clamped at `0.44 * Math.PI` so the glowing horizon sun and glittering ocean path frame the island while front faces stay vividly lit.
  3. *Raycast Isolation & Anchored Center Tokens:* Decorative instanced props are strictly excluded from pointer raycasting (raycast ONLY against dedicated invisible vertex, edge, hex, and port hit meshes); number tokens stay anchored dead-center in their prop-free clearing, and the Robber pawn hops onto an adjacent clearing ledge without ever shifting the token.
  4. *Crisp ACES Filmic Token Contrast:* High-luminance ivory parchment face with calibrated low-gloss response and bold crimson `6`/`8` / dark ink numerals + pips so tokens never look muddy or washed out under golden-hour tone mapping.

## 1. Overview & Core Concept

- **What It Delivers:** A dramatic, warm, golden-hour Mediterranean strategy island surrounded by living sunlit water, animated shoreline foam, drifting mist and dust motes, bobbing merchant sailboat ports, and unmistakable handcrafted board-game pieces.
- **Target Experience:** Strategy players should feel immediate visual awe at the horizon sunset and island diorama while reading every resource biome, number token, port ratio, road, settlement, city, and legal move target effortlessly from any camera angle.
- **Performance Discipline:** High-detail 3D visuals stay responsive at 60fps through batched instanced rendering, zero allocations inside the render loop, software-WebGL pacing guards, and clean disposal on unmount or seed change.

## 2. User Experience & Visual Design

### Visual Identity & Atmosphere

- **Sky Dome & Horizon Sun:** A procedural gradient sky dome wraps the horizon from luminous golden-apricot and rose directly around the low setting sun disk (with a soft atmospheric halo and subtle warm cloud wisps) across warm amber-lavender at mid-sky to calm Aegean cerulean-indigo opposite the sun. Distance fog matches the horizon tone so ocean and sky blend seamlessly with no visible edge.
- **Living Mediterranean Ocean:** Custom lightweight GLSL ocean shader spanning far to the horizon, featuring:
  - Radial depth gradient shifting from translucent turquoise shallows hugging the island perimeter to deep cerulean and twilight sapphire toward the horizon.
  - Multi-layered animated wave normals with warm golden sunset specular glitter trailing toward the camera from the setting sun direction.
  - Dynamic animated white shoreline seafoam hugging the true perimeter of the island (computed automatically from the island's hex centers for both 4P and 6P maps).
  - Clean instant pause whenever the Animations toggle is switched off.
- **Lighting & Reflections:**
  - Low-angle golden-hour directional sunlight positioned off to one side (~35–45° azimuth in the far upper backdrop, ~25–30° light elevation) aligned with the visible sky sun disk, casting crisp soft `2048×2048` shadows across the island without muddying front-facing terrain.
  - Soft warm front-quarter fill light paired with a sky/ocean hemisphere fill keeping shadowed valleys, painted pieces, and carved dark-wood plinths vividly lit and readable.
  - Subtle procedural studio environment reflections for metallic ore glints, satin painted wood, and bright water highlights, tuned with ACES Filmic tone mapping.
- **Camera Framing:** Default isometric view frames the full 4P or 6P island heroically in the center while placing the glowing setting sun and golden reflection path cleanly across the upper side horizon backdrop; `OrbitControls` `maxPolarAngle` is clamped to `0.44 * Math.PI` so the camera never clips beneath the ocean or drops behind silhouettes.

### Biome Dioramas & Procedural Materials

Every surface uses crisp 512×512 procedural albedo, bump, and roughness canvas textures with anisotropic filtering so fine grain holds up at shallow angles:

- **Base Hex Plinths:** Thick beveled carved dark-wood plinths with subtle sculpted top height relief, recessed dirt/grass boundary rims where roads and settlements sit flush, and stepped coastal cliff + sandy beach skirts around all outer perimeter edges.
- **Forest (Wood):** Dense ring of 22–32 multi-tiered pine and broadleaf trees in varied heights and mossy/emerald greens, miniature timber log stacks, and gentle staggered wind sway.
- **Hills (Brick):** Terraced terracotta clay mounds, stepped quarry cliff ledges, warm ochre dirt paths, miniature brick stacks with a small clay kiln silhouette, and faint drifting warm dust motes.
- **Fields (Wheat):** Golden-ochre terraced farmland striped with crop furrows, dense swaying wheat clusters, hedgerow accents, and occasional miniature rustic barn or slowly spinning windmill.
- **Pasture (Sheep):** Rolling sunlit emerald meadows, miniature split-rail wooden fences, small flocks of multi-part sculpted white sheep (body, dark face, legs) gently grazing/bobbing, and wildflower tufts.
- **Mountains (Ore):** Dramatic multi-peak jagged slate rock ridges with crisp snow caps, dark crevices, subtle metallic ore glints, and slow-drifting wispy alpine mist.
- **Desert:** Sculpted S-curve golden dunes, sandstone outcrops, a miniature oasis with clustered date palms, and subtle wind-blown drift streaks.

### Tactile Tokens, Ports & Player Miniatures

- **Number Tokens:** Slightly elevated carved-wood-rimmed discs anchored strictly in each tile's prop-free center clearing with a soft contact shadow. High-luminance ivory parchment faces calibrated for ACES Filmic contrast keep bold crimson `6` and `8`, crisp dark ink `2–5`/`9–12`, and probability pips effortlessly readable under golden-hour sunlight.
- **3D Sailboat Ports:** Multi-part wooden merchant sloops (curved hull, deck, mast, billowing cream sail stamped with crisp `2:1` resource emblem or `3:1 ?`, tiny pennant flag) bobbing gently on the waves, tethered via wooden plank piers and pilings directly to their exact two coastal vertices, paired with a high-contrast harbor medallion.
- **Roads, Settlements & Cities:** Satin painted-wood/stone materials with warm specular highlights and grounded contact shadows:
  - *Roads:* Chunky beveled cobblestone/timber segments nestled tightly along hex edge seams.
  - *Settlements:* Pitched-roof medieval cottages with timber framing, overhanging roof, chimney, and recessed doorway on a circular foundation pad.
  - *Cities:* Fortified gabled keeps joined to a taller crenellated watchtower and fluttering pennant—unmistakably grander than settlements.
- **Robber Pawn:** Sculpted dark iron/obsidian hooded bandit figure with weighted pedestal and subtle dark mist ring, neatly offset onto an adjacent clearing ledge on numbered hexes so the anchored center token stays 100% unmoved and readable.
- **Legal Targets & Coach Markers:** Warm glowing translucent golden vertex rings and softly pulsing edge pathway bars (crisp without neon glare), preserving existing `#1/#2/#3` Coach hover markers and port/top-pip overlays.

## 3. Key Product Decisions & Trade-Offs

- **Procedural Sky Dome + Ocean Shader vs. Heavy Real-Time Post-Processing**
  - *Chosen Approach:* Lightweight custom GLSL shaders for both the sunset sky dome and open ocean with dynamic island-distance seafoam, paired with ACES Filmic tone mapping and `RoomEnvironment` reflections.
  - *Why:* Achieves dramatic sunset ocean realism and crisp horizon reflections at a fraction of the GPU cost of bloom/SSR passes, staying silky smooth on laptops and software WebGL alike.
- **Instanced Diorama Meshes vs. Per-Object Scene Graphs**
  - *Chosen Approach:* Batch repeated trees, wheat tufts, sheep parts, fences, rocks, and dust motes into `InstancedMesh` groups with subtle per-instance scale and tint variation.
  - *Why:* Keeps draw calls tiny even with 30-hex 6P boards packed with hundreds of miniature props.
- **Clean Modular Split Under `src/ui/three/`**
  - *Chosen Approach:* Separate procedural textures, water/sky shaders, sculpted terrain/diorama construction, tactile tokens/ports/pieces, and scene orchestration cleanly into focused modules while keeping legacy imports cleanly redirected or replaced so `App.tsx` needs zero breaking edits.
  - *Why:* Easier visual iteration for Pass 2 (HUD overhaul) and strict isolation from all backend engine code.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      React Viewport (Board3D)                           │
│  • Isolated WebGL mount ref, OrbitControls (5px click guard)           │
│  • Horizon Sky Dome + Low Setting Sun + 3-Point Golden-Hour Light Rig   │
│  • Preserves Tooltips, Overlays, Coach #1/#2/#3, Animations Toggle      │
└───────────────┬───────────────────────┬────────────────────┬────────────┘
                │                       │                    │
                ▼                       ▼                    ▼
┌───────────────────────────┐ ┌──────────────────┐ ┌──────────────────────┐
│ Procedural PBR Textures   │ │ Ocean & Sky GLSL │ │ Tactile Pieces &     │
│ (512×512 Canvas Maps)     │ │ (ShaderMaterial) │ │ Gameplay Layer       │
│ • 6 biome albedo/bump/    │ │ • Radial depth   │ │ • Wood/parchment     │
│   roughness maps          │ │   color gradient │ │   number tokens      │
│ • Dark-wood plinth grain  │ │ • Sun glitter    │ │ • Sailboat 2:1/3:1   │
│ • Parchment & painted     │ │   path & ripples │ │   ports + piers      │
│   wood/stone finishes     │ │ • Dynamic 4P/6P  │ │ • Cottages, citadels,│
│ • Anisotropic filtering   │ │   shore seafoam  │ │   cobble roads, Robber│
└─────────────┬─────────────┘ └──────────────────┘ └──────────▲───────────┘
              │                                               │
              ▼                                               │
┌─────────────────────────────────────────────────────────────────────────┐
│                Sculpted Hex Terrain & Diorama Builder                   │
│  • Beveled dark-wood plinths + outer cliff/beach skirts                 │
│  • Center clearing reserved cleanly for tokens + Robber offset          │
│  • Instanced biomes: Forest, Hills, Fields, Pasture, Mountains, Desert  │
│  • Animation handles: wind sway, spinning windmills, grazing sheep,     │
│    drifting alpine mist, rising clay dust motes, bobbing sailboats      │
└─────────────────────────────────────────────────────────────────────────┘
```

### Key Interactive & Lifecycle Flows

- **Initial Board Load / Seed Change:** Disposes prior board meshes cleanly, populates fixed-size ocean seafoam uniforms (`uHexCenters[30]` + `uHexCount` bounded loop), builds sculpted plinths and instanced dioramas (excluded from raycasting), anchors sailboat ports to their exact coastal vertices, places centered high-contrast tokens and ledge-offset Robber, and smoothly frames the hero isometric view with the side-azimuth setting sun glowing in the far backdrop.
- **Robber Move & Piece Updates:** Keeps the terrain diorama cached per `(mode, seed)` so placing roads/settlements/cities only rebuilds the lightweight gameplay layer, and moving the Robber animates its parabolic hop onto the target tile's adjacent clearing ledge without shifting the anchored center token or rebuilding terrain.
- **Animation Loop & Performance:** Pre-allocated reusable matrix/vector helpers drive gentle wave ripples, sun glints, tree sway, spinning windmill sails, sheep bobbing, mist drift, bobbing sailboats, and golden target pulsing—all cleanly halted when Animations are toggled OFF and scheduled responsibly on software WebGL.
- **Verification Plan (No Server Changes):** Type-check and compile the frontend cleanly, restart the dev server, inspect live rendered frames in-browser if needed or run automated verification checks confirming zero console errors, clean 4P and 6P layouts, and untouched backend diagnostics (29/29) and stress tests.
