# Snowline — Palisades Tahoe 3D Physics Lab

Interactive, zero-dependency browser physics sandbox modeling **wind-loading shelter (Winstral Sx)** and **depth-averaged avalanche runout (Voellmy–Salm)** on real **14.8 m USGS terrain** at Palisades Tahoe.

Built as a hands-on evaluation of **GPT-6.3 Astra** on deterministic physical simulation — contrasting verifiable physics solvers against generative AI video/animation.

> **Safety boundary:** Illustrative physics sandbox for education and terrain briefings only. This model captures terrain geometry, upwind shelter, and depth-averaged friction — it **cannot** detect buried weak layers, snowpack stability, or declare any slope safe. Never use for operational or backcountry safety decisions.

---

## Live Demo (Zero Build)

Open `index.html` directly in any modern browser, or enable **GitHub Pages** (`Settings → Pages → Deploy from branch → main / root`) to host it live with zero build step.

---

## What's Inside

| File | Purpose |
| :--- | :--- |
| `index.html` | Self-contained 3D terrain app (`Map`, `Weather`, `Avalanche history`, `Physics Lab`, and Skier/Patrol `Guide` tab) |
| `snowline-physics.js` | Verbatim GPT-6.3 Astra deterministic solver (`Winstral Sx` + `Voellmy–Salm` PIC + 10-check verification suite) |
| `verify.mjs` | Zero-dependency Node script to reproduce all 10 analytical & conservation checks from the CLI |

---

## Reproduce the 10/10 Physics Audit Locally

Requires Node.js 18+:

```bash
node verify.mjs
```

Expected output: **10/10 PASSED** — including `100.00%` mass conservation and `0.035%–0.22%` error against the closed-form Voellmy terminal velocity on a 35° ramp.

---

## Verified Benchmarks (KT-22 GS Gully · 32.7° · 35 m radius · 1.2 m slab)

Same terrain cell (`[468, 361]`), same 161 parcels — only snowpack rheology changes:

| Rheology Preset | Parameters | Peak Speed | Mean Path | Vertical Drop | Mass Conserved |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Sierra dense** (heavy/cohesive) | μ = 0.30, ξ = 850 m/s² | **22.0 m/s** (49 mph) | **451 m** | **197 m** | **100.00%** |
| **Dry flowing** (cold powder) | μ = 0.19, ξ = 1800 m/s² | **29.5 m/s** (66 mph) | **767 m** (+316 m) | **302 m** (+105 m) | **100.00%** |

---

## Public Data Sources

- **Terrain:** USGS 3DEP 14.8 m Digital Elevation Model (`768 × 649` grid, `498,432` cells)
- **Snowpack:** NRCS SNOTEL Station 784 (Palisades Tahoe, 8,017 ft)
- **Storm archive:** Open-Meteo historical hourly elevation forecasts (2,500 m / 1,900 m)
- **Lifts & landmarks:** OpenStreetMap / OpenSkiMap contributors

---

## Attribution & Division of Work

- **Human (Olivia):** Problem framing, product & UX design, Skier/Patrol field guide, real-terrain auditing, and evaluation criteria.
- **Model (GPT-6.3 Astra):** Authored `snowline-physics.js` verbatim (`computeWindLoading`, `simulateVoellmyRunout`, and `verifyPhysics`).

---

## License

MIT — see `LICENSE`.
