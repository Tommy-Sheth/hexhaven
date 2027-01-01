# Hexhaven — 3D Realism & Craftsmanship Upgrade

This upgrade transforms Hexhaven's 3D island into a tactile, late-afternoon Mediterranean diorama: eliminating floating glitter noise, locking every painted micro-shadow and 3D cast shadow to a single low amber sun, sculpting dominant height-displaced terrain with unique per-hex landmarks and multi-tiered foliage, rebuilding player pieces into rich medieval miniatures (with an optional custom 3D model swap hook), enlarging merchant harbor caravels to 2.4× with readable trade sails, and deepening the crystal-clear Aegean ocean shader. All game rules, backend diagnostics, multiplayer rooms, local PNG tile textures, and UI overlays remain completely untouched.

## User Review & Critical Decisions

> [!IMPORTANT]
> The three choices below were confirmed during discovery and govern the visual direction of this pass.

- **Confirmed — Sun Angle & Mood:** **Late afternoon amber sunlight (deep sculpted relief)**. A single low warm-amber directional sun (~32° elevation from the west-southwest) drives all 3D cast shadows, locked tile texture lighting orientation, terrain bump raking, sky glow, and ocean specular glints, balanced against a crisp cool-azure hemisphere sky bounce and subtle rim light so shadow troughs stay legible and ivory tokens stay bright.
- **Confirmed — Harbor Ship Scale & Orientation:** **Medium-bold 2.4× caravels angled toward the default view**. Every merchant port ship scales up to ~2.4× with a sculpted planked hull, stern castle, bowsprit, railings, masts, rigging, and a large double-sided billowing linen sail angled toward the default isometric camera displaying crisp `2:1` / `3:1` ratios and resource emblems.
- **Confirmed — Relief & Diorama Density:** **Maximum dominant 3D effect**. Hexes use high radial mesh subdivision with strong luminance-assisted height displacement (keeping the central token pad and outer road/vertex seams strictly level), towering faceted mountain ridges, deep terraced clay quarries, sweeping Sahara dunes, rich multi-tiered conifer crowns, and distinct seeded miniature landmarks around the outer ring of every biome tile.

> [!NOTE]
> **Optional Custom 3D Model Hook (`.glb`):** A clean, lazy loader hook will automatically support swapping in custom models from the optional local models folder (`settlement`, `city`, `road`, `ship`) when present. Because no `.glb` files are currently bundled, the upgraded multi-part procedural architectural miniatures render immediately by default with zero missing-asset network errors or console spam.

---

## 1. Overview & Core Concept

- **What It Delivers:** A grounded, physically plausible tabletop miniature board inspired by handcrafted physical dioramas—free of artificial floating dust/glitter sprites, unified under one late-afternoon amber sun, with dramatically sculptural terrain, distinct per-tile landmarks, proud readable harbor caravels, and crystal-clear turquoise-to-cobalt water.
- **Who It's For:** Hexhaven players who want immediate visual clarity (instant biome identity, unmistakable player ownership, readable trade ratios directly on ship sails) paired with rich close-up diorama craftsmanship at 60fps across both 4-player and 6-player islands.
- **Key Value:** Every visual detail earns its place functionally—shadows reveal real geometry, ships announce port trades without floating badges, and each tile of the same biome tells its own miniature story without rotating baked shadows into conflicting directions.

---

## 2. User Experience & Visual Design

### Grounded Physical Motion (Zero Glitter Noise)
- **Removed Completely:** All floating fireflies, pollen squares, wheat chaff specks, ore glint dots, kiln/dust smoke puffs, sand streak particles, and dice-roll sparkle particle bursts.
- **Kept & Refined Physical Motion** (respecting the existing Animations toggle):
  - Gentle wind sway on multi-tiered pine/spruce canopies and oasis palm fronds.
  - Steady rotating windmill blades on Fields landmarks.
  - Subtle grazing meadow loops and head-bobbing for sculpted sheep on Pasture tiles.
  - Smoothly bobbing 2.4× harbor caravels, billowing main sails, and fluttering faction banners/pennants.
  - Animated underwater sunlight caustics, gentle wave swells, and lacy shoreline surf foam.
- **Clean Tabletop Dice-Roll Feedback:** When a hex's number is rolled, it responds with a crisp warm amber border rim glow hugging its outer perimeter, a subtle smooth elevation lift, and a tactile pop on its ivory number token—zero particle confetti.

### Unified Late-Afternoon Amber Lighting & Visual Theme
- **Single Sun Direction:** One shared directional sun vector (~32° elevation, front-left azimuth) feeds:
  - The primary shadow-casting amber directional light (tight orthographic frustum dynamically fitted for 4P/6P, `PCFSoftShadowMap`, crisp bias `-0.0005` / `normalBias = 0.02` for zero acne or floating gaps).
  - Locked zero-rotation painted tile UV orientation so painted micro-shadows align harmoniously with cast 3D shadows across the entire island.
  - Ocean directional specular glints, atmospheric horizon warmth, and sky sun-disc glow.
- **Warm/Cool Contrast:** Warm amber key light paired with cool sky-blue / turquoise-bounce hemisphere fill, subtle cool-blue rim light to carve distant mountain ridges and ship sails, and a calibrated `RoomEnvironment` reflection pass so brass bollards, slate roofs, and wet coastlines read crisply.
- **Color Palette & Clarity:**
  - Deep Aegean coastal shallows transitioning from translucent pale sandy turquoise (`#22c1b8`) through clear reef teal into rich Mediterranean sapphire/cobalt (`#083b7a`).
  - Ivory parchment number tokens stay crisp and high-luminance with dark serif numerals and crimson `6`/`8` pips so they never dim under golden light.
  - Natural soil/foliage tint variation per hex (deep spruce vs. olive pine, warm golden ochre vs. harvest amber wheat, sun-bleached limestone vs. dark alpine granite) preserves visual variety without rotating shadows.

### Dominant 3D Terrain & Unique Per-Hex Landmarks
- **High-Subdivision Sculpted Relief:** Radial ring count increased significantly (12 rings per hex) with smooth luminance-weighted displacement blended with bold biome height profiles—strictly flat (`y = 0`) inside the center token clearing (`r <= 0.34`) and along outer road/vertex seams (`r >= 0.88`).
- **Real-World Biome Landmarks (Deterministic per `(q, r, seed)`):**
  - *Forest:* Dense multi-tiered irregular spruce/pine crowns with visible dark bark trunks (never single cones) + alternating timber log cabin or stacked logging timber & mossy granite boulders.
  - *Hills:* Deep stepped Tuscan clay quarry terraces + alternating arched brick kiln structure or wooden quarry ore cart on short rails.
  - *Fields:* Swelling furrowed grain ridges + alternating tall stone-and-timber spinning windmill or pitched harvest barn & golden haystacks.
  - *Pasture:* Gently rolling emerald meadows + alternating circular stone well or wooden rail sheep pen with 2–3 animated sculpted sheep.
  - *Mountains:* Towering craggy multi-peak alpine spires with snow-capped summits, dark granite scree boulders, and terraced rock shoulders.
  - *Desert:* Sweeping sculpted curved Sahara-style dunes + alternating carved sandstone desert arch or sunken blue date-palm oasis pool.
- **Grounded Contact Shadows:** Soft radial ambient-occlusion contact discs sit flush beneath every tree cluster, boulder, landmark, sheep, and building so nothing ever appears to float.
- **Crisp Footpaths & Coastal Cliffs:** Retains warm sandstone inner hex footpaths with dual dark edge creases, flush carved stone vertex pads, and rugged coastal limestone cliffs meeting the shoreline surf.

### Upgraded Miniature Architecture (Player Pieces)
- **Roads:** Sculpted raised stone-and-timber medieval causeways with beveled curbstones, interlocking cobble relief, corner milestone posts, and a bold painted player-colored heraldic center inlay nestled cleanly inside the footpath seam (with golden shimmer rails on the Longest Road holder's chain).
- **Settlements:** Multi-part medieval village homesteads—curved stone foundation plinth, half-timbered cream plaster walls with cross-braced oak framing, overhanging player-colored shingled pitched roof with gable trim and dormer accent, stone chimney, warm amber glowing doorway & windows, and a miniature adjacent timber porch/fence.
- **Cities:** Grand fortified medieval citadels (~1.7× taller and fuller than settlements)—crenellated ashlar stone curtain walls with merlons, recessed arched timber portcullis gate, central vaulted guildhall with player-colored roof, and an asymmetric tall cylindrical/octagonal stone keep tower crowned with a bold player-colored conical spire roof, fluttering cloth faction banner, and painted heraldic shields mounted along the stone walls.

### Proud 2.4× Merchant Harbor Caravels & Clear Water
- **2.4× Caravels:** Sculpted curved planked timber hull, raised stern castle with tiny railing trim, projecting bowsprit, planked deck, tall main mast with yardarms and standing rigging lines, and a large curved billowing double-sided canvas sail angled smoothly toward the default isometric camera.
- **Crisp 512×512 Sail Signage:** High-DPI linen sailcloth texture rendered cleanly on both sides with colored trim bands, bold `2:1` or `3:1` typography, and clear painted resource emblems (wood logs, brick blocks, wool sheep, wheat sheaf, ore peaks, or compass star/`?` for `3:1`).
- **Timber Jetties & Clean Dockside:** Weathered wooden pier jetties with driven vertical pilings connect each harbor caravel cleanly to its two coastal vertices. Oversized floating circular badges are replaced with compact, realistic dockside brass mooring bollards so the caravel sail serves as the unmistakable port signifier.
- **Crystal-Clear Mediterranean Ocean:** Fragment shader upgraded with a sunlit sandy/pebble seabed shelf visible beneath shallow coastal turquoise water, sharper animated dappled underwater caustics hugging the shelf, smooth optical Beer-Lambert-inspired absorption into deep sapphire/cobalt open water, crisp capillary micro-wave normal perturbation, unified amber sun specular trail, and thin lacy hexagonal shoreline surf foam.

---

## 3. Key Product Decisions & Trade-Offs

- **Locking UV Orientation (Zero Shadow Rotation)**
  - *Chosen Approach:* Disable the arbitrary `60°` per-hex UV rotation so every painted tile shares one unified light direction aligned with the 3D amber sun. Use deterministic color tinting and distinct 3D outer-ring landmarks/foliage clusters to prevent visual repetition.
  - *Why:* Eliminates the telltale "pasted tile" look where neighboring tiles cast baked shadows in conflicting directions.
  - *Alternatives Considered:* Procedural normal-flipping or rotating textures to break seams (rejected—still flips directional baked shadows inconsistently).

- **True Luminance-Assisted Displacement via Offscreen Image Sampling**
  - *Chosen Approach:* Cache each decoded tile PNG's grayscale height field in memory on load (`textures` callback) and rebuild/displace hex vertex heights smoothly once the real PNG height field is available (while keeping strong biome-profile displacement immediately on frame 1 so there is zero blank flash).
  - *Why:* Makes painted ridges, quarry terraces, dunes, and mountain peaks genuinely rise into 3D space matching the exact painted artwork directly underneath.
  - *Alternatives Considered:* Pure mathematical displacement unrelated to the texture (rejected—peaks would occasionally miss painted summits).

- **Procedural Architecture First + Silent Opt-In GLB Hook**
  - *Chosen Approach:* Build rich, multi-part procedural medieval buildings and caravels as the default renderer, paired with a clean registry-gated `GLTFLoader` hook that can seamlessly replace any asset (`settlement`, `city`, `road`, `ship`) once bundled into the models directory and enabled.
  - *Why:* Guarantees zero missing-asset 404 console errors while giving the project an instant upgrade path for artist-authored `.glb` assets.

- **Pure Instancing & Raycast Isolation for 60fps**
  - *Chosen Approach:* Group repeated multi-tiered foliage crowns, trunks, cliff rocks, haystacks, and contact shadows into `InstancedMesh` batches with `computeBoundingSphere()`, per-instance `setColorAt` tint variation, and zero participation in pointer raycasting. Raycasting continues to hit ONLY invisible hex, vertex, edge, and port proxy meshes.
  - *Why:* Delivers lush diorama density on both 4P and 6P boards without frame drops or blocked clicks behind tall mountains and trees.

---

## 4. Technical Architecture & Data Strategy

```
┌──────────────────────────────────────────────────────────────────────┐
│                         Hexhaven React Shell                         │
│            (Board state, HUD, Coach, Diagnostics — Unchanged)        │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ props (board, overlays, roll events)
                                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                     3D Viewport Controller (Board3D)                 │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ • Single Late-Afternoon Amber Sun + Cool Sky Hemisphere + Rim │  │
│  │ • Tight Dynamic Shadow Frustum (PCFSoftShadowMap, zero acne)  │  │
│  │ • Isolated Invisible Raycast Proxies (hex/vertex/edge/port)   │  │
│  │ • Animation Loop (zero-GC math, Animations ON/OFF toggle)     │  │
│  └──────┬─────────────────────┬──────────────────────┬───────────┘  │
└─────────┼─────────────────────┼──────────────────────┼───────────────┘
          │                     │                      │
          ▼                     ▼                      ▼
┌───────────────────┐ ┌─────────────────────┐ ┌────────────────────────┐
│ Texture & Height  │ │ Sculpted Terrain &  │ │ Pieces, 2.4× Ships &   │
│ Pipeline          │ │ Diorama Builder     │ │ Clear Aegean Ocean     │
│ • 6 local PNGs    │ │ • 12-ring hex mesh  │ │ • Multi-part Roads,    │
│ • Cached height   │ │ • Locked UV sun dir │ │   Cottages & Citadels  │
│   sampler (lum.)  │ │ • Luminance+biome   │ │ • Opt-in GLTFLoader    │
│ • 512×512 double- │ │   3D displacement   │ │   swap hook            │
│   sided sail art  │ │ • Unique seeded     │ │ • 2.4× Caravels w/     │
│ • Zero sparkle    │ │   landmarks & AO    │ │   angled ratio sails   │
│   textures        │ │ • Multi-tier trees  │ │ • Seabed shelf + depth │
│                   │ │ • Zero glitter dots │ │   absorption + caustics│
└───────────────────┘ └─────────────────────┘ └────────────────────────┘
```

### Data & Lifecycle Flow
- **Texture → Terrain Sync:** When each local PNG finishes decoding, its derived bump/roughness maps and normalized grayscale height grid (`128×128`) are cached in memory and broadcast to the terrain listener so hex meshes seamlessly conform to real painted relief without rebuilding the WebGL context or resetting camera/OrbitControls.
- **Per-Hex Seeded Variety:** Every hex computes a deterministic hash from `(q, r, board.seed)` controlling subtle foliage/soil tint shifts, landmark archetype selection, and prop positions around the `0.40 <= r <= 0.85` outer band (never encroaching on the `r <= 0.34` center token pad or vertex intersections).
- **Piece Key Diffing & Longest Road:** Preserved cleanly from the previous pass—newly placed pieces animate a smooth grounded drop-in bounce (no particle dust clutter), and the current Longest Road holder's continuous chain displays golden shimmer rails.
- **Resource Disposal:** Every geometry, instanced mesh, canvas texture, shader material, and loaded model template registers cleanly in its module's `.dispose()` list so map switching, 4P↔6P toggles, and unmounts leak zero GPU memory.
- **Verification Target:** Full production build (`compile_applet`), strict TypeScript check (`lint_applet`), live server restart, HTTP 200 verification for all 6 local painted PNG tile textures, and **29/29 passing backend diagnostics** with zero changes to the server layer.
