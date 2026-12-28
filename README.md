# Snowline

Explore how wind direction and snow friction change where snow may collect and how far a simulated avalanche travels on a 3D map of Palisades Tahoe.

![Two KT-22 simulations at 120 seconds. Mean travel was 451 m for Sierra dense and 767 m for Dry flowing. Both were still moving.](./snowline.jpg)

**[Launch interactive demo →](https://oliviameng.github.io/snowline/)** · No install required. Best on desktop.

If you find this experiment useful, **star the repository** to follow future iterations.

1. In **Physics Lab**, choose **KT-22 · GS Gully**. Keep the radius at 35 m and depth at 1.2 m.
2. Play **Sierra dense**, then switch to **Dry flowing**. Compare the tracks and the mean path under **Vertical drop**.
3. Change the wind direction and watch which slopes the terrain shelters.

**Educational simulation only.** The elevation data is real. The release is hypothetical. Snowline cannot assess stability, predict a release, or guide travel or rescue decisions.

## 14-day snowfall flyover

[Download the 30-second 1080p video](https://github.com/oliviameng/snowline/releases/download/snowfall-outlook-2026-12-28/Snowline-14-days-web.mp4) for a 3D look at forecast snowfall from San Francisco to Lake Tahoe. The film visualizes the Dec. 28, 2026 NOAA GFS run via [Open-Meteo](https://open-meteo.com/en/docs/single-runs-api), which projected 11.8 ft of cumulative new snowfall at Donner Pass through Jan. 10, 2027 at 4 p.m. PST. The vertical scale is exaggerated, and week two carries greater uncertainty. The [release notes](https://github.com/oliviameng/snowline/releases/tag/snowfall-outlook-2026-12-28) include the data sources and interpretation.

## What changed at KT-22?

The mean distance traveled by the simulated snow differed by **316 m** after 120 seconds. Both runs reached the time limit with some material still moving. A mean path measures travel along the terrain. It does not mark a final stopping point or the edge of a hazard zone.

Same start cell `[468, 361]`, 32.7° slope, 161 parcels and release geometry in both runs.

| Flow preset | Peak speed | Mean path at 120 s | Volume still active |
| --- | ---: | ---: | ---: |
| Sierra dense (μ 0.30, ξ 850 m/s²) | 22.0 m/s | 451 m | 2.45% |
| Dry flowing (μ 0.19, ξ 1800 m/s²) | 29.5 m/s | 767 m | 4.58% |

## How it works

Winstral Sx samples the upwind horizon to estimate shelter. A depth-averaged Voellmy–Salm solver follows snow parcels downslope with friction and velocity-dependent drag. The historical incident layer is separate from these simulations.

## What's Inside

| File | Purpose |
| :--- | :--- |
| `index.html` | Self-contained 3D terrain app (`Map`, `Weather`, `Avalanche history`, `Physics Lab`, and Skier/Patrol `Guide` tab) |
| `snowline-physics.js` | Verbatim GPT-6.3 Astra deterministic solver (`Winstral Sx` + `Voellmy–Salm` PIC + 10-check verification suite) |
| `verify.mjs` | Zero-dependency Node script to reproduce all 10 analytical & conservation checks from the CLI |

---

## Check the solver

Run `node verify.mjs` with Node.js 18+. The ten synthetic checks cover terminal speed, conservation, wind shelter and other numerical behavior. Passing them leaves the question of field accuracy open.

## Public Data Sources

- **Terrain:** USGS 3DEP 14.8 m Digital Elevation Model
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

