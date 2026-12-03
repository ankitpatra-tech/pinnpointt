# PinnPointt Design System — Editorial Hardware × Tactile Consumer

## 1. Curated Chapter Color Identity
PinnPointt rejects repetitive white/gray blocks in favor of deliberate chapter-by-chapter color blocking while keeping 100% free editorial restraint:

| Chapter / Token | Value | Usage |
| --- | --- | --- |
| `--bg-hero` | `#FFFFFF` | Pure Gallery White Hero, FAQ & Founder canvas |
| `--bg-sand` | `#F3EFE6` | Rich Warm Sand 3-Beat Story canvas |
| `--accent-cobalt` | `#2546FF` | Klein Cobalt — Story QR snap, Raw Photo chip, Roadmap rail |
| `--accent-butter` | `#FFE66D` | Warm Butter — live chat bubbles & Story/Margin highlights (`#111214` ink) |
| `--accent-coral` | `#FF4757` | Signal Coral — 4K video transfer beam, file packets, Hero focal period |
| `--bg-studio` | `#111214` | Unboxed Studio Black Safety canvas (zero large outer rounded boxes) |
| `--bg-ice` | `#F0F4FF` | Crisp Cool Ice Roadmap band |
| `--bg-cream` | `#FAF6EC` | Tactile stationery card for Founder Note (`#EBE4D1` border) |
| `--ink-primary` | `#111214` | Deep Matte Ink — headlines & primary magnetic buttons |
| `--ink-secondary` | `#565961` | Warm Slate readable body text |

## 2. Typography Discipline (SIL OFL 1.1)
1. **Plus Jakarta Sans (`400–800`)**: Primary display (`-0.03em` natural tracking) and all section headings (`Three beats. Zero cloud`, `Private by design. Checked before you save`, `What we're building next`, `Common questions`) with zero trailing red dots on section headings.
2. **Instrument Serif (`italic, 400`)**: Reserved strictly for **two** signature editorial moments:
   - Hero H1: `"Send anything. Chat *live.*"`
   - Founder Note heading: `"Why I built *PinnPointt*"`
3. **JetBrains Mono (`tabular-nums`)**: Strictly live telemetry (`89X-402`, `1.8 GB`, scrambled X-Ray Lens cipher text, file sizes).

## 3. Adaptive Motion (`usePerformanceTier`)
- **`tier === 'full'`** (Desktop `pointer: fine`, `>= 1024px`, `>= 4` cores, reduced motion off): Differential scroll-linked parallax on floating Phone (`9:17`) & Laptop (`16:10`), outer-margin chips (`>= 1280px`), scroll-scrubbed 3-Beat stage, interactive **X-Ray Privacy Lens**, 350ms local file scan sweep, and Klein Cobalt Roadmap progress rail.
- **`tier === 'lite'`** (Mobile / touch / reduced motion): Zero mouse listeners, zero margin chips, clean tap-to-toggle Privacy Lens & smooth 60fps transitions.
