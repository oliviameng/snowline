window.SnowlinePhysics = (() => {
  "use strict";

  const W = 768;
  const HEIGHT = 1024;
  const N = W * HEIGHT;
  const U = 14.8;
  const AREA = U * U;
  const G = 9.80665;
  const DEG = Math.PI / 180;
  const FT = 3.280839895;

  const X0 = 122;
  const X1 = 737;
  const Y0 = 92;
  const Y1 = 567;

  const PRESETS = Object.freeze({
    sierraDense: Object.freeze({
      label: "Sierra dense snow",
      mu: 0.30,
      xi: 850,
      densityKgM3: 300,
      pressureK: 1.0,
      lateralMix: 0.12
    }),

    dryPowder: Object.freeze({
      label: "Dry flowing snow",
      mu: 0.19,
      xi: 1800,
      densityKgM3: 180,
      pressureK: 1.0,
      lateralMix: 0.16
    })
  });

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const index = (x, y) => y * W + x;

  const now = () =>
    typeof performance !== "undefined"
      ? performance.now()
      : Date.now();

  function validateTerrain(H, slope) {
    if (!(H instanceof Uint16Array) || H.length !== N) {
      throw new TypeError("H must be Uint16Array(768 * 1024).");
    }

    if (!(slope instanceof Float32Array) || slope.length !== N) {
      throw new TypeError("slope must be Float32Array(768 * 1024).");
    }
  }

  function finite(value, name) {
    if (!Number.isFinite(value)) {
      throw new TypeError(`${name} must be finite.`);
    }
    return value;
  }

  function bilinear(A, x, y) {
    x = clamp(x, X0, X1);
    y = clamp(y, Y0, Y1);

    const ix = Math.min(X1 - 1, Math.floor(x));
    const iy = Math.min(Y1 - 1, Math.floor(y));

    const fx = x - ix;
    const fy = y - iy;
    const i = iy * W + ix;

    return (
      (A[i] * (1 - fx) + A[i + 1] * fx) * (1 - fy) +
      (A[i + W] * (1 - fx) + A[i + W + 1] * fx) * fy
    );
  }

  function computeWindLoading(
    H,
    slope,
    { dirDegFrom, gustMph, snowIn } = {}
  ) {
    validateTerrain(H, slope);

    finite(dirDegFrom, "dirDegFrom");
    finite(gustMph, "gustMph");
    finite(snowIn, "snowIn");

    if (gustMph < 0 || snowIn < 0) {
      throw new RangeError("Wind and snowfall cannot be negative.");
    }

    const field = new Float32Array(N);
    const leeZones = [];

    if (gustMph === 0 || snowIn === 0) {
      return { field, leeZones };
    }

    const horizon = new Float32Array(N);
    horizon.fill(-Infinity);

    const direction = ((dirDegFrom % 360) + 360) % 360;
    const rays = [-15, 0, 15];

    for (let r = 0; r < rays.length; r++) {
      const angle = (direction + rays[r]) * DEG;

      const east = Math.sin(angle);
      const south = -Math.cos(angle);

      for (let distance = 45; distance <= 450; distance += 15) {
        const dx = (east * distance) / U;
        const dy = (south * distance) / U;

        const ox = Math.floor(dx);
        const oy = Math.floor(dy);

        const fx = dx - ox;
        const fy = dy - oy;

        const a = (1 - fx) * (1 - fy);
        const b = fx * (1 - fy);
        const c = (1 - fx) * fy;
        const d = fx * fy;

        const offset = oy * W + ox;
        const invDistance = 1 / distance;

        const left = Math.max(X0, X0 - ox);
        const right = Math.min(X1, X1 - ox - 1);
        const top = Math.max(Y0, Y0 - oy);
        const bottom = Math.min(Y1, Y1 - oy - 1);

        for (let y = top; y <= bottom; y++) {
          let i = y * W + left;
          const end = y * W + right;

          for (; i <= end; i++) {
            const j = i + offset;

            const upwindElevation =
              H[j] * a +
              H[j + 1] * b +
              H[j + W] * c +
              H[j + W + 1] * d;

            const tangent =
              (upwindElevation - H[i]) * invDistance;

            if (tangent > horizon[i]) {
              horizon[i] = tangent;
            }
          }
        }
      }
    }

    const gustMs = gustMph * 0.44704;
    const snowfallM = snowIn * 0.0254;

    const windFactor =
      1 - Math.exp(-Math.pow(gustMs / 15, 2));

    const snowFactor =
      1 - Math.exp(-snowfallM / 0.20);

    const forcing = windFactor * snowFactor;

    const tileSize = 8;
    const tileCols = Math.ceil((X1 - X0 + 1) / tileSize);
    const tileRows = Math.ceil((Y1 - Y0 + 1) / tileSize);

    const bestScore = new Float32Array(tileCols * tileRows);
    const bestIndex = new Int32Array(tileCols * tileRows);

    bestIndex.fill(-1);

    for (let y = Y0; y <= Y1; y++) {
      const tileY = Math.floor((y - Y0) / tileSize);

      for (let x = X0; x <= X1; x++) {
        const i = y * W + x;
        const t = horizon[i];

        if (!Number.isFinite(t)) continue;

        const sxRad = Math.atan(t);
        const angle = slope[i];

        if (!Number.isFinite(angle)) continue;

        const lower = clamp((angle - 15) / 10, 0, 1);
        const upper = clamp((65 - angle) / 15, 0, 1);

        const slopeWeight = 0.35 + 0.65 * lower * upper;

        const score =
          Math.tanh(sxRad / (18 * DEG)) *
          forcing *
          (sxRad > 0 ? slopeWeight : 1);

        field[i] = score;

        if (
          angle >= 25 &&
          angle <= 50 &&
          score > 0.025
        ) {
          const tileX = Math.floor((x - X0) / tileSize);
          const tile = tileY * tileCols + tileX;

          if (score > bestScore[tile]) {
            bestScore[tile] = score;
            bestIndex[tile] = i;
          }
        }
      }
    }

    const candidates = [];

    for (let j = 0; j < bestIndex.length; j++) {
      const i = bestIndex[j];

      if (i < 0) continue;

      candidates.push({
        x: i % W,
        y: Math.floor(i / W),
        elevM: H[i],
        slopeDeg: slope[i],
        score: field[i]
      });
    }

    candidates.sort((a, b) => b.score - a.score);

    const minSeparationCells = 160 / U;
    const minSeparationSquared =
      minSeparationCells * minSeparationCells;

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      let separated = true;

      for (let j = 0; j < leeZones.length; j++) {
        const dx = candidate.x - leeZones[j].x;
        const dy = candidate.y - leeZones[j].y;

        if (dx * dx + dy * dy < minSeparationSquared) {
          separated = false;
          break;
        }
      }

      if (separated) {
        leeZones.push(candidate);
        if (leeZones.length === 80) break;
      }
    }

    return { field, leeZones };
  }

  function terrainGradient(H, x, y, out) {
    const left = Math.max(X0, x - 1);
    const right = Math.min(X1, x + 1);
    const top = Math.max(Y0, y - 1);
    const bottom = Math.min(Y1, y + 1);

    const gx =
      (bilinear(H, right, y) - bilinear(H, left, y)) /
      ((right - left) * U);

    const gy =
      (bilinear(H, x, bottom) - bilinear(H, x, top)) /
      ((bottom - top) * U);

    out[0] = gx;
    out[1] = gy;
    out[2] = 1 / Math.sqrt(1 + gx * gx + gy * gy);

    return out;
  }

  function advanceVelocity(
    vx, vy,
    gx, gy, cosTheta,
    pressureX, pressureY,
    h, dt, preset, out
  ) {
    const cos2 = cosTheta * cosTheta;

    let ax = -G * gx * cos2;
    let ay = -G * gy * cos2;

    const projection =
      (gx * pressureX + gy * pressureY) * cos2;

    ax += pressureX - gx * projection;
    ay += pressureY - gy * projection;

    vx += ax * dt;
    vy += ay * dt;

    const vz = gx * vx + gy * vy;
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);

    const coulombLoss = preset.mu * G * cosTheta * dt;

    if (speed <= coulombLoss + 1e-10) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      return out;
    }

    const afterFriction = speed - coulombLoss;

    const dragCoefficient =
      G / (preset.xi * Math.max(h, 0.01));

    const finalSpeed =
      afterFriction /
      (1 + dragCoefficient * afterFriction * dt);

    const factor = finalSpeed / speed;

    out[0] = vx * factor;
    out[1] = vy * factor;
    out[2] = finalSpeed;

    return out;
  }

  function scatterVolume(A, touched, x, y, volume) {
    const ix = Math.min(X1 - 1, Math.floor(x));
    const iy = Math.min(Y1 - 1, Math.floor(y));

    const fx = x - ix;
    const fy = y - iy;
    const i = iy * W + ix;

    const a = volume * (1 - fx) * (1 - fy);
    const b = volume * fx * (1 - fy);
    const c = volume * (1 - fx) * fy;
    const d = volume * fx * fy;

    if (a > 0) {
      if (A[i] === 0 && touched) touched.push(i);
      A[i] += a;
    }

    if (b > 0) {
      if (A[i + 1] === 0 && touched) touched.push(i + 1);
      A[i + 1] += b;
    }

    if (c > 0) {
      if (A[i + W] === 0 && touched) touched.push(i + W);
      A[i + W] += c;
    }

    if (d > 0) {
      if (A[i + W + 1] === 0 && touched) {
        touched.push(i + W + 1);
      }

      A[i + W + 1] += d;
    }
  }

  function updateSpeedField(A, x, y, speed) {
    const i = index(
      clamp(Math.round(x), X0, X1),
      clamp(Math.round(y), Y0, Y1)
    );

    if (speed > A[i]) A[i] = speed;
  }

  function createRelease(H, startX, startY, radiusM, slabDepthM) {
    const spacingM = Math.max(U / 3, radiusM / 10);
    const n = Math.ceil(radiusM / spacingM);

    const particles = [];
    const gradient = new Float64Array(3);

    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const dx = i * spacingM;
        const dy = j * spacingM;

        if (dx * dx + dy * dy > radiusM * radiusM) {
          continue;
        }

        const x = startX + dx / U;
        const y = startY + dy / U;

        terrainGradient(H, x, y, gradient);

        particles.push({
          x,
          y,
          vx: 0,
          vy: 0,
          speed: 0,
          cosTheta: gradient[2],
          volume: 0,
          depth: slabDepthM,
          state: 0,
          distance: 0
        });
      }
    }

    const horizontalAreaPerParticle =
      Math.PI * radiusM * radiusM / particles.length;

    let totalVolume = 0;

    for (const p of particles) {
      p.volume =
        horizontalAreaPerParticle *
        slabDepthM /
        p.cosTheta;

      totalVolume += p.volume;
    }

    return { particles, totalVolume };
  }

  function depositGeometry(particles, supportM) {
    const deposited = particles.filter(p => p.state === 1);

    if (!deposited.length) {
      return {
        lengthM: 0,
        widthM: 0,
        axisDegFromNorth: null
      };
    }

    let volume = 0;
    let mx = 0;
    let my = 0;

    for (const p of deposited) {
      volume += p.volume;
      mx += p.x * p.volume;
      my += p.y * p.volume;
    }

    mx /= volume;
    my /= volume;

    let xx = 0;
    let xy = 0;
    let yy = 0;

    for (const p of deposited) {
      const dx = (p.x - mx) * U;
      const dy = (p.y - my) * U;

      xx += p.volume * dx * dx;
      xy += p.volume * dx * dy;
      yy += p.volume * dy * dy;
    }

    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    const c = Math.cos(angle);
    const s = Math.sin(angle);

    const along = [];
    const across = [];

    for (const p of deposited) {
      const dx = (p.x - mx) * U;
      const dy = (p.y - my) * U;

      along.push({
        value: dx * c + dy * s,
        weight: p.volume
      });

      across.push({
        value: -dx * s + dy * c,
        weight: p.volume
      });
    }

    function extent(values) {
      values.sort((a, b) => a.value - b.value);

      let cumulative = 0;
      let low;
      let high;

      for (const v of values) {
        cumulative += v.weight;

        if (low === undefined && cumulative >= volume * 0.025) {
          low = v.value;
        }

        if (cumulative >= volume * 0.975) {
          high = v.value;
          break;
        }
      }

      return (high - low) + supportM;
    }

    const length = extent(along);
    const width = extent(across);

    return {
      lengthM: Math.max(length, width),
      widthM: Math.min(length, width),
      axisDegFromNorth:
        (Math.atan2(c, -s) / DEG + 180) % 180
    };
  }

  function snapshot(H, particles, timeS) {
    const stride = 6;
    const data = new Float32Array(particles.length * stride);

    let activeCount = 0;
    let depositedCount = 0;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const j = i * stride;

      data[j] = p.x;
      data[j + 1] = p.y;
      data[j + 2] = bilinear(H, p.x, p.y);
      data[j + 3] = p.speed;
      data[j + 4] = p.depth;
      data[j + 5] = p.state;

      if (p.state === 0) activeCount++;
      if (p.state === 1) depositedCount++;
    }

    return {
      timeS,
      count: particles.length,
      activeCount,
      depositedCount,
      stride,
      parcels: data
    };
  }

  function sampleFrames(history, target = 32) {
    const frames = [];
    const last = history.length - 1;

    for (let i = 0; i < target; i++) {
      const k = Math.round((i * last) / (target - 1));
      frames.push(history[k]);
    }

    return frames;
  }

  function simulateVoellmyRunout(
    H,
    slope,
    {
      startX,
      startY,
      radiusM = 35,
      slabDepthM = 1.2,
      preset = "sierraDense"
    } = {}
  ) {
    const started = now();

    validateTerrain(H, slope);

    finite(startX, "startX");
    finite(startY, "startY");
    finite(radiusM, "radiusM");
    finite(slabDepthM, "slabDepthM");

    if (!Object.prototype.hasOwnProperty.call(PRESETS, preset)) {
      throw new RangeError(`Unknown preset: ${preset}`);
    }

    if (radiusM <= 0 || radiusM > 250) {
      throw new RangeError("radiusM must be in (0, 250].");
    }

    if (slabDepthM <= 0 || slabDepthM > 10) {
      throw new RangeError("slabDepthM must be in (0, 10].");
    }

    const radiusCells = radiusM / U;

    if (
      startX - radiusCells < X0 ||
      startX + radiusCells > X1 ||
      startY - radiusCells < Y0 ||
      startY + radiusCells > Y1
    ) {
      throw new RangeError(
        "The complete release must lie inside the valid DEM."
      );
    }

    const material = PRESETS[preset];

    const { particles, totalVolume } =
      createRelease(H, startX, startY, radiusM, slabDepthM);

    const depositDepthM = new Float32Array(N);
    const maxSpeedMs = new Float32Array(N);

    const volumeGrid = new Float64Array(N);
    const depositedVolumeGrid = new Float64Array(N);

    const touched = [];
    const depositTouched = [];

    const gradient = new Float64Array(3);
    const velocity = new Float64Array(3);

    const history = [];

    const maxTimeS = 120;
    const maxIterations = 2400;
    const maxDt = 0.15;
    const cfl = 0.35;

    let time = 0;
    let iteration = 0;
    let peakSpeed = 0;
    let previousPeak = 0;

    let movingCount = particles.length;
    let boundaryVolume = 0;
    let nextSnapshotS = 0.35;

    let startWeightedElevation = 0;

    for (const p of particles) {
      startWeightedElevation +=
        bilinear(H, p.x, p.y) * p.volume;
    }

    const startElevM = startWeightedElevation / totalVolume;

    history.push(snapshot(H, particles, 0));

    while (
      movingCount > 0 &&
      time < maxTimeS &&
      iteration < maxIterations
    ) {
      iteration++;

      for (let i = 0; i < touched.length; i++) {
        volumeGrid[touched[i]] = 0;
      }

      touched.length = 0;

      for (const p of particles) {
        if (p.state !== 0) continue;

        scatterVolume(
          volumeGrid,
          touched,
          p.x,
          p.y,
          p.volume
        );
      }

      let maxDepth = 0;

      for (let i = 0; i < touched.length; i++) {
        const depth = volumeGrid[touched[i]] / AREA;
        if (depth > maxDepth) maxDepth = depth;
      }

      const waveSpeed = Math.sqrt(G * maxDepth);

      const dt = Math.min(
        maxDt,
        cfl * U / Math.max(1, previousPeak + waveSpeed),
        maxTimeS - time
      );

      if (!(dt > 0) || !Number.isFinite(dt)) break;

      let stepPeak = 0;
      let mobile = 0;
      let hasMotion = false;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (p.state !== 0) continue;

        terrainGradient(H, p.x, p.y, gradient);

        const gx = gradient[0];
        const gy = gradient[1];
        const cosTheta = gradient[2];

        const h = Math.max(
          0.01,
          bilinear(volumeGrid, p.x, p.y) *
            cosTheta / AREA
        );

        p.depth = h;

        const dhdx =
          (
            bilinear(volumeGrid, p.x + 1, p.y) -
            bilinear(volumeGrid, p.x - 1, p.y)
          ) * cosTheta / (2 * U * AREA);

        const dhdy =
          (
            bilinear(volumeGrid, p.x, p.y + 1) -
            bilinear(volumeGrid, p.x, p.y - 1)
          ) * cosTheta / (2 * U * AREA);

        const pressureScale =
          -material.pressureK * G * cosTheta;

        let px = pressureScale * dhdx;
        let py = pressureScale * dhdy;

        const horizontalSpeed = Math.hypot(p.vx, p.vy);

        if (horizontalSpeed > 0.5) {
          const nx = -p.vy / horizontalSpeed;
          const ny = p.vx / horizontalSpeed;
          const lateral = px * nx + py * ny;

          px += material.lateralMix * lateral * nx;
          py += material.lateralMix * lateral * ny;
        }

        advanceVelocity(
          p.vx, p.vy,
          gx, gy, cosTheta,
          px, py,
          h, dt, material, velocity
        );

        let vx = velocity[0];
        let vy = velocity[1];
        let speed = velocity[2];

        if (
          !Number.isFinite(vx) ||
          !Number.isFinite(vy) ||
          !Number.isFinite(speed)
        ) {
          throw new Error("Non-finite flow state encountered.");
        }

        const oldX = p.x;
        const oldY = p.y;

        const newX = oldX + vx * dt / U;
        const newY = oldY + vy * dt / U;

        if (
          newX < X0 ||
          newX > X1 ||
          newY < Y0 ||
          newY > Y1
        ) {
          p.x = clamp(newX, X0, X1);
          p.y = clamp(newY, Y0, Y1);

          p.state = 2;
          p.speed = 0;
          p.vx = 0;
          p.vy = 0;

          boundaryVolume += p.volume;
          continue;
        }

        if (speed === 0) {
          if (p.distance > 0.05) {
            p.state = 1;
            p.speed = 0;
            p.vx = 0;
            p.vy = 0;

            scatterVolume(
              depositedVolumeGrid,
              depositTouched,
              p.x,
              p.y,
              p.volume
            );

            continue;
          }

          p.speed = 0;
          p.vx = 0;
          p.vy = 0;
          mobile++;
          continue;
        }

        hasMotion = true;

        const oldZ = bilinear(H, oldX, oldY);
        const newZ = bilinear(H, newX, newY);

        const vz = gx * vx + gy * vy;

        terrainGradient(H, newX, newY, gradient);

        const gx2 = gradient[0];
        const gy2 = gradient[1];
        const cos2 = gradient[2];

        const normalComponent =
          (vz - gx2 * vx - gy2 * vy) * cos2 * cos2;

        vx += gx2 * normalComponent;
        vy += gy2 * normalComponent;

        const newVz = gx2 * vx + gy2 * vy;

        speed = Math.sqrt(
          vx * vx + vy * vy + newVz * newVz
        );

        p.x = newX;
        p.y = newY;
        p.vx = vx;
        p.vy = vy;
        p.speed = speed;

        p.distance += Math.hypot(
          (newX - oldX) * U,
          (newY - oldY) * U,
          newZ - oldZ
        );

        if (speed > stepPeak) stepPeak = speed;
        if (speed > peakSpeed) peakSpeed = speed;

        updateSpeedField(maxSpeedMs, newX, newY, speed);

        mobile++;
      }

      time += dt;
      previousPeak = stepPeak;
      movingCount = mobile;

      if (!hasMotion) {
        for (const p of particles) {
          if (p.state !== 0) continue;

          p.state = 1;
          p.speed = 0;
          p.vx = 0;
          p.vy = 0;

          scatterVolume(
            depositedVolumeGrid,
            depositTouched,
            p.x,
            p.y,
            p.volume
          );
        }

        movingCount = 0;
      }

      if (time >= nextSnapshotS) {
        history.push(snapshot(H, particles, time));
        nextSnapshotS += 0.35;
      }
    }

    let depositedVolume = 0;
    let maxDepositDepthM = 0;

    for (let j = 0; j < depositTouched.length; j++) {
      const i = depositTouched[j];
      const depth = depositedVolumeGrid[i] / AREA;

      depositDepthM[i] = depth;
      depositedVolume += depositDepthM[i] * AREA;

      if (depth > maxDepositDepthM) {
        maxDepositDepthM = depth;
      }
    }

    let activeVolume = 0;
    let weightedStopElevation = 0;
    let weightedDistance = 0;
    let longestPathM = 0;
    let depositedParcelVolume = 0;

    for (const p of particles) {
      if (p.state === 0) activeVolume += p.volume;

      if (p.state === 1) {
        depositedParcelVolume += p.volume;

        weightedStopElevation +=
          bilinear(H, p.x, p.y) * p.volume;

        p.depth = bilinear(depositDepthM, p.x, p.y);
      }

      weightedDistance += p.distance * p.volume;

      if (p.distance > longestPathM) {
        longestPathM = p.distance;
      }
    }

    const stopElevM = depositedParcelVolume > 0
      ? weightedStopElevation / depositedParcelVolume
      : null;

    const supportM = Math.sqrt(
      Math.PI * radiusM * radiusM / particles.length
    );

    const geometry = depositGeometry(particles, supportM);

    const massConservedPct =
      100 * (depositedVolume + activeVolume + boundaryVolume) /
      totalVolume;

    const completed =
      activeVolume < 1e-8 &&
      boundaryVolume < 1e-8;

    history.push(snapshot(H, particles, time));

    const steps = sampleFrames(history, 32);

    const summary = {
      preset,
      startElevM,
      stopElevM,

      verticalDropM: stopElevM === null
        ? null
        : startElevM - stopElevM,

      pathLengthM: weightedDistance / totalVolume,
      longestPathM,
      maxSpeedMs: peakSpeed,

      depositLengthFt: geometry.lengthM * FT,
      depositWidthFt: geometry.widthM * FT,
      maxDepositDepthFt: maxDepositDepthM * FT,

      depositAxisDegFromNorth: geometry.axisDegFromNorth,

      massConservedPct,
      initialVolumeM3: totalVolume,
      depositedVolumeM3: depositedVolume,
      activeVolumeM3: activeVolume,
      boundaryVolumeM3: boundaryVolume,

      initialMassKg:
        totalVolume * material.densityKgM3,

      depositedMassKg:
        depositedVolume * material.densityKgM3,

      depositedPct:
        100 * depositedVolume / totalVolume,

      releaseSlopeDeg:
        bilinear(slope, startX, startY),

      durationS: time,
      iterations: iteration,
      parcelCount: particles.length,

      completed,

      termination:
        boundaryVolume > 1e-8
          ? "domain_boundary"
          : activeVolume > 1e-8
            ? "simulation_limit"
            : "stopped",

      runtimeMs: now() - started
    };

    return {
      steps,
      depositDepthM,
      maxSpeedMs,
      summary
    };
  }

  function verifyPhysics() {
    const checks = [];

    function check(name, passed, actual, expected) {
      checks.push({
        name,
        passed: Boolean(passed),
        actual,
        expected
      });
    }

    const H = new Uint16Array(N);
    const slope = new Float32Array(N);

    const startX = 350;
    const startY = 180;

    H.fill(2400);

    const flat = simulateVoellmyRunout(H, slope, {
      startX,
      startY,
      radiusM: 35,
      slabDepthM: 1.2,
      preset: "sierraDense"
    });

    check(
      "Flat plane stops immediately",
      flat.summary.maxSpeedMs < 1e-6 &&
      flat.summary.pathLengthM < 1e-5 &&
      flat.summary.completed,
      {
        speedMs: flat.summary.maxSpeedMs,
        distanceM: flat.summary.pathLengthM
      },
      "Zero speed and displacement"
    );

    check(
      "Flat-plane mass conservation",
      Math.abs(flat.summary.massConservedPct - 100) <= 5,
      flat.summary.massConservedPct,
      "95–105%"
    );

    const theta = 35 * DEG;
    const gradient = Math.tan(theta);

    for (let y = Y0; y <= Y1; y++) {
      const z = Math.round(
        7000 - (y - Y0) * U * gradient
      );

      for (let x = X0; x <= X1; x++) {
        const i = y * W + x;
        H[i] = z;
        slope[i] = 35;
      }
    }

    const grad = new Float64Array(3);
    const vel = new Float64Array(3);

    for (const name of Object.keys(PRESETS)) {
      const material = PRESETS[name];
      const h = 1.2;

      const analytical = Math.sqrt(
        material.xi * h *
        (Math.sin(theta) - material.mu * Math.cos(theta))
      );

      let vx = 0;
      let vy = 0;
      let y = 120;

      const dt = 0.01;

      let tailSpeed = 0;
      let tailCount = 0;

      for (let step = 0; step < 6000; step++) {
        terrainGradient(H, startX, y, grad);

        advanceVelocity(
          vx, vy,
          grad[0], grad[1], grad[2],
          0, 0,
          h, dt, material, vel
        );

        vx = vel[0];
        vy = vel[1];

        y += vy * dt / U;

        if (step >= 5000) {
          tailSpeed += vel[2];
          tailCount++;
        }
      }

      const measured = tailSpeed / tailCount;
      const relativeError =
        Math.abs(measured - analytical) / analytical;

      check(
        `35° terminal speed — ${name}`,
        Number.isFinite(measured) && relativeError < 0.05,
        {
          measuredMs: measured,
          analyticalMs: analytical,
          relativeErrorPct: relativeError * 100
        },
        "Within 5% of constant-depth analytical equilibrium"
      );
    }

    const breakY = 225;

    for (let y = Y0; y <= Y1; y++) {
      const elevation = Math.round(
        3200 -
        (Math.min(y, breakY) - Y0) * U * gradient
      );

      for (let x = X0; x <= X1; x++) {
        const i = y * W + x;

        H[i] = elevation;
        slope[i] = y < breakY ? 35 : 0;
      }
    }

    const runout = simulateVoellmyRunout(H, slope, {
      startX,
      startY: 210,
      radiusM: 35,
      slabDepthM: 1.2,
      preset: "sierraDense"
    });

    const result = runout.summary;

    let apronVolume = 0;
    let finiteFields = true;

    for (let y = Y0; y <= Y1; y++) {
      for (let x = X0; x <= X1; x++) {
        const i = y * W + x;
        const depth = runout.depositDepthM[i];
        const speed = runout.maxSpeedMs[i];

        if (
          !Number.isFinite(depth) ||
          !Number.isFinite(speed) ||
          depth < 0 ||
          speed < 0
        ) {
          finiteFields = false;
        }

        if (y > breakY) apronVolume += depth * AREA;
      }
    }

    check(
      "Finite slab conserves mass",
      Math.abs(result.massConservedPct - 100) <= 5 &&
      result.completed &&
      result.depositedPct >= 95,
      {
        massConservedPct: result.massConservedPct,
        depositedPct: result.depositedPct,
        boundaryVolumeM3: result.boundaryVolumeM3
      },
      "95–105% mass accounting with at least 95% deposited"
    );

    check(
      "Momentum carries flow onto flat terrain",
      apronVolume > 0 && result.maxSpeedMs > 0,
      {
        apronVolumeM3: apronVolume,
        peakSpeedMs: result.maxSpeedMs
      },
      "Positive deposited volume beyond the slope break"
    );

    check(
      "Nonnegative finite fields",
      finiteFields,
      finiteFields,
      true
    );

    check(
      "Animation frame count",
      runout.steps.length >= 25 &&
      runout.steps.length <= 40,
      runout.steps.length,
      "25–40"
    );

    H.fill(2400);
    slope.fill(0);

    const windStarted = now();

    const flatWind = computeWindLoading(H, slope, {
      dirDegFrom: 270,
      gustMph: 50,
      snowIn: 12
    });

    const windRuntimeMs = now() - windStarted;

    check(
      "Flat terrain has zero wind shelter",
      Math.abs(flatWind.field[index(400, 300)]) < 1e-6 &&
      flatWind.leeZones.length === 0,
      flatWind.field[index(400, 300)],
      0
    );

    for (let y = Y0; y <= Y1; y++) {
      for (let x = X0; x <= X1; x++) {
        const i = index(x, y);
        const distance = Math.abs(x - 400) * U;

        H[i] = Math.round(
          2400 + Math.max(0, 200 - distance * gradient)
        );

        slope[i] = distance < 200 / gradient ? 35 : 0;
      }
    }

    const ridgeWind = computeWindLoading(H, slope, {
      dirDegFrom: 270,
      gustMph: 50,
      snowIn: 12
    });

    const lee = ridgeWind.field[index(408, 300)];
    const exposed = ridgeWind.field[index(392, 300)];

    check(
      "West wind produces eastern lee shelter",
      lee > 0 && exposed < 0 && lee > exposed,
      { easternLee: lee, westernExposure: exposed },
      "Positive eastern shelter and negative western exposure"
    );

    return {
      passed: checks.every(c => c.passed),
      checks,
      benchmarks: {
        windRuntimeMs,
        runoutRuntimeMs: result.runtimeMs,
        windTargetMs: 250,
        runoutTargetMs: 350,
        windWithinTarget: windRuntimeMs < 250,
        runoutWithinTarget: result.runtimeMs < 350
      }
    };
  }

  return Object.freeze({
    PRESETS,
    computeWindLoading,
    simulateVoellmyRunout,
    verifyPhysics
  });
})();
