(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const orderProgressEl = document.getElementById("order-progress");
  const scoreEl = document.getElementById("score");
  const streakEl = document.getElementById("streak");
  const livesEl = document.getElementById("lives");
  const targetWidthEl = document.getElementById("target-width");
  const currentWidthEl = document.getElementById("current-width");
  const gapSlider = document.getElementById("gap-slider");
  const nudgeMinus = document.getElementById("nudge-minus");
  const nudgePlus = document.getElementById("nudge-plus");

  const overlay = document.getElementById("overlay");
  const startBtn = document.getElementById("start-btn");
  const modeAlignBtn = document.getElementById("mode-align-btn");
  const modeBalanceBtn = document.getElementById("mode-balance-btn");
  const modeDescEl = document.getElementById("mode-desc");
  const modeHintEl = document.getElementById("mode-hint");
  const tipPrimaryEl = document.getElementById("tip-primary");
  const resultOverlay = document.getElementById("result-overlay");
  const resultTitle = document.getElementById("result-title");
  const resultSummary = document.getElementById("result-summary");
  const finalScoreEl = document.getElementById("final-score");
  const finalPerfectEl = document.getElementById("final-perfect");
  const finalAlignedEl = document.getElementById("final-aligned");
  const finalStat2Label = document.getElementById("final-stat2-label");
  const finalStat3Label = document.getElementById("final-stat3-label");
  const retryBtn = document.getElementById("retry-btn");
  const endlessBtn = document.getElementById("endless-btn");

  const W = canvas.width;
  const H = canvas.height;
  const CENTER_X = W / 2;
  const CALIPER_Y = 435;

  const MIN_GAP = 36;
  const MAX_GAP = 170;
  // Scale factor: 1 mm = 1.9 canvas pixels so widths look crisp and readable
  const PX_PER_MM = 1.9;

  // Faster pacing & tighter alignment tolerances
  const PASS_TOLERANCE_MM = 11;
  const PERFECT_TOLERANCE_MM = 5;
  const BASE_SPEED = 78; // pixels per second (brisk & rewarding)
  const INTER_ORDER_DELAY_MS = 480; // shorter reaction pause between objects

  // Wider variety of object sizes (tiny, narrow, medium, wide, massive)
  const INTRO_ORDERS = [
    { widthMm: 96,  label: "STANDARD", color: "#5ce1e6" },
    { widthMm: 42,  label: "TINY",     color: "#f472b6" },
    { widthMm: 148, label: "MASSIVE",  color: "#fbbf24" },
    { widthMm: 66,  label: "SLIM",     color: "#a78bfa" },
    { widthMm: 122, label: "WIDE",     color: "#38bdf8" },
    { widthMm: 50,  label: "MICRO",    color: "#f472b6" },
    { widthMm: 162, label: "GIANT",    color: "#fb923c" },
    { widthMm: 82,  label: "MEDIUM",   color: "#4ade80" },
    { widthMm: 136, label: "BROAD",    color: "#fbbf24" },
    { widthMm: 58,  label: "COMPACT",  color: "#a78bfa" },
  ];

  // Game state
  let mode = "intro"; // "intro" | "endless" | "balance"
  let selectedMenuMode = "intro";
  let running = false;
  let lastTime = 0;

  let caliperGap = 96; // mm
  let targetGap = 96;  // for smooth keyboard/wheel inertia

  let score = 0;
  let streak = 0;
  let lives = 5;
  let orderIndex = 0;
  let perfectCount = 0;
  let alignedCount = 0;

  // Crystal Balancing state
  const BEAM_HALF_LEN = 250; // px
  const MAX_TILT_DEG = 18;
  const BALANCE_DURATION = 30; // seconds for a gentle intro round
  let beamAngleDeg = 0;     // player-controlled tilt (-18 to +18 deg)
  let crystalPos = 0;       // position along beam in px (-BEAM_HALF_LEN to +BEAM_HALF_LEN)
  let crystalVel = 0;       // px/s
  let disturbance = 0;      // current gentle random push (px/s^2)
  let targetDisturbance = 0;
  let disturbTimer = 0;
  let balanceTimeLeft = BALANCE_DURATION;
  let centeredTime = 0;
  let longestCenterStreak = 0;
  let currentCenterStreak = 0;
  let glowPulse = 0;

  let currentObj = null;
  let caliperXOffset = 0; // slow side-to-side sway in px
  let swayTime = 0;
  const SWAY_AMPLITUDE = 120; // px left/right from center
  const SWAY_SPEED = 0.88;    // rad/s
  const POS_PERFECT_PX = 16;
  const POS_PASS_PX = 34;
  let lockedInTime = 0;       // how long the player held alignment early (speed bonus)
  // Solar Penumbra state (moving shadow that gradually locks calipers)
  const PENUMBRA_WIDTH = 210;
  const PENUMBRA_SPEED = 62; // px/s sweeping left -> right
  let penumbraX = -260;
  let penumbraLock = 0;      // 0 = unlocked, 1 = fully locked
  let feedback = null; // { text, sub, color, life, maxLife }
  let particles = [];
  let stars = Array.from({ length: 60 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: 0.6 + Math.random() * 1.4,
    a: 0.25 + Math.random() * 0.55,
  }));

  const keys = { left: false, right: false, slow: false };

  // Minimal Web Audio cues
  let audioCtx = null;
  function playTone(freq, duration = 0.12, type = "sine", vol = 0.08) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {
      // Ignore audio errors if blocked
    }
  }

  function clampGap(val) {
    return Math.max(MIN_GAP, Math.min(MAX_GAP, val));
  }

  function setGap(val) {
    if (mode === "balance") {
      beamAngleDeg = Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, val));
      gapSlider.value = String(Math.round(beamAngleDeg));
      currentWidthEl.textContent = `${beamAngleDeg >= 0 ? "+" : ""}${beamAngleDeg.toFixed(1)}°`;
      return;
    }
    if (penumbraLock >= 0.85 && running) {
      gapSlider.value = String(caliperGap);
      return;
    }
    targetGap = clampGap(Math.round(val));
    caliperGap = targetGap;
    gapSlider.value = String(caliperGap);
    currentWidthEl.textContent = `${Math.round(caliperGap)} mm`;
  }

  function configureSliderForMode(m) {
    const reqLabel = document.querySelector(".controls-bar .readout .label");
    const curLabel = document.querySelector(".controls-bar .readout.right .label");
    if (m === "balance") {
      gapSlider.min = String(-MAX_TILT_DEG);
      gapSlider.max = String(MAX_TILT_DEG);
      gapSlider.step = "0.5";
      gapSlider.value = "0";
      if (reqLabel) reqLabel.textContent = "CENTER OFFSET";
      if (curLabel) curLabel.textContent = "BEAM TILT";
      targetWidthEl.textContent = "0 px";
      currentWidthEl.textContent = "0.0°";
    } else {
      gapSlider.min = String(MIN_GAP);
      gapSlider.max = String(MAX_GAP);
      gapSlider.step = "1";
      gapSlider.value = String(caliperGap);
      if (reqLabel) reqLabel.textContent = "REQUIRED";
      if (curLabel) curLabel.textContent = "CALIPER GAP";
      currentWidthEl.textContent = `${Math.round(caliperGap)} mm`;
    }
  }

  function nextOrder() {
    let spec;
    if (mode === "intro") {
      if (orderIndex >= INTRO_ORDERS.length) {
        finishRun(true);
        return;
      }
      spec = INTRO_ORDERS[orderIndex];
    const palette = ["#5ce1e6", "#a78bfa", "#fbbf24", "#4ade80", "#f472b6", "#fb923c"];
    if (mode !== "intro") {
      const widthMm = 38 + Math.floor(Math.random() * 128);
      const label =
        widthMm < 54 ? "TINY" :
        widthMm < 76 ? "NARROW" :
        widthMm < 112 ? "MEDIUM" :
        widthMm < 140 ? "WIDE" : "GIANT";
      spec = {
        widthMm,
        label,
        color: palette[Math.floor(Math.random() * palette.length)],
      };
    }

    currentObj = {
      widthMm: spec.widthMm,
      label: spec.label,
      color: spec.color,
      y: -70,
      speed: mode === "intro"
        ? BASE_SPEED + orderIndex * 3.5
        : Math.min(130, BASE_SPEED + orderIndex * 4.5),
      resolved: false,
    };
    lockedInTime = 0;

    targetWidthEl.textContent = `${spec.widthMm} mm`;
    updateHUD();
  }

  function updateHUD() {
    orderProgressEl.textContent =
      mode === "intro" ? `${Math.min(orderIndex + 1, INTRO_ORDERS.length)} / ${INTRO_ORDERS.length}` : `#${orderIndex + 1}`;
    scoreEl.textContent = String(score);
    streakEl.textContent = String(streak);
    livesEl.textContent = String(lives);
  }

  function spawnParticles(y, color, count = 18) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 150;
      particles.push({
        x: CENTER_X,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2 + Math.random() * 3,
        color,
        life: 0.65,
        maxLife: 0.65,
      });
    }
  }

  function resolveCurrentObject() {
    if (!currentObj || currentObj.resolved) return;
    currentObj.resolved = true;

    const diff = Math.abs(caliperGap - currentObj.widthMm);
    const posDiff = Math.abs(caliperXOffset);
    const widthPerfect = diff <= PERFECT_TOLERANCE_MM;
    const widthPass = diff <= PASS_TOLERANCE_MM;
    const posPerfect = posDiff <= POS_PERFECT_PX;
    const posPass = posDiff <= POS_PASS_PX;

    const speedBonus = Math.min(100, Math.round(lockedInTime * 60));

    if (widthPerfect && posPerfect) {
      perfectCount++;
      alignedCount++;
      streak++;
      const pts = 200 + streak * 30 + speedBonus;
      score += pts;
      feedback = {
        text: speedBonus >= 35 ? "FAST PERFECT SORT!" : "PERFECT SORT",
        sub: `Gap ±${Math.round(diff)}mm • Speed +${speedBonus}  +${pts}`,
        color: "#4ade80",
        life: 1.25,
        maxLife: 1.25,
      };
      spawnParticles(CALIPER_Y, "#4ade80", 26);
      playTone(587.33, 0.12, "sine", 0.09);
      setTimeout(() => playTone(880, 0.16, "sine", 0.08), 70);
    } else if (widthPass && posPass) {
      alignedCount++;
      streak++;
      const pts = 120 + streak * 18 + Math.round(speedBonus * 0.6);
      score += pts;
      feedback = {
        text: speedBonus >= 35 ? "QUICK SORT" : "SORTED",
        sub: `Gap ±${Math.round(diff)}mm • Speed +${Math.round(speedBonus * 0.6)}  +${pts}`,
        color: "#5ce1e6",
        life: 1.15,
        maxLife: 1.15,
      };
      spawnParticles(CALIPER_Y, "#5ce1e6", 14);
      playTone(493.88, 0.14, "triangle", 0.08);
    } else {
      streak = 0;
      lives = Math.max(0, lives - 1);
      const reasons = [];
      if (!widthPass) reasons.push(caliperGap < currentObj.widthMm ? "Too narrow" : "Too wide");
      if (!posPass) reasons.push("Off center");
      feedback = {
        text: "MISALIGNED",
        sub: reasons.join(" • "),
        color: "#f87171",
        life: 1.25,
        maxLife: 1.25,
      };
      spawnParticles(CALIPER_Y, "#f87171", 16);
      playTone(196, 0.2, "sawtooth", 0.07);
    }

    orderIndex++;
    updateHUD();

    if (lives <= 0) {
      setTimeout(() => finishRun(false), 550);
      return;
    }

    // Shorter reaction pause between incoming objects
    setTimeout(() => {
      if (running) nextOrder();
    }, INTER_ORDER_DELAY_MS);
  }

  function finishRun(completed) {
    running = false;
    if (mode === "balance") {
      resultTitle.textContent = completed ? "Crystal Stabilized" : "Crystal Dropped";
      resultSummary.textContent = completed
        ? "Nice balance! You countered gentle disturbances and kept the glowing crystal centered."
        : "Try smaller, calmer tilts when the breeze indicator nudges the crystal.";
      finalScoreEl.textContent = String(Math.round(score));
      finalStat2Label.textContent = "CENTERED";
      finalPerfectEl.textContent = `${centeredTime.toFixed(1)}s`;
      finalStat3Label.textContent = "BEST STREAK";
      finalAlignedEl.textContent = `${longestCenterStreak.toFixed(1)}s`;
      endlessBtn.textContent = "Basic Alignment";
    } else {
      resultTitle.textContent = completed ? "Alignment Complete" : "Shield Depleted";
      resultSummary.textContent = completed
        ? "Great job! You mastered basic caliper alignment and matching incoming order widths."
        : "No problem — take your time matching the glowing target bracket next run.";
      finalScoreEl.textContent = String(score);
      finalStat2Label.textContent = "PERFECT";
      finalPerfectEl.textContent = String(perfectCount);
      finalStat3Label.textContent = "ALIGNED";
      finalAlignedEl.textContent = String(alignedCount);
      endlessBtn.textContent = "Crystal Balancing";
    }
    resultOverlay.classList.remove("hidden");
  }

  function startGame(selectedMode = "intro") {
    mode = selectedMode;
    score = 0;
    streak = 0;
    lives = 5;
    orderIndex = 0;
    perfectCount = 0;
    alignedCount = 0;
    feedback = null;
    particles = [];

    configureSliderForMode(mode);

    overlay.classList.add("hidden");
    resultOverlay.classList.add("hidden");
    running = true;
    lastTime = performance.now();

    if (mode === "balance") {
      beamAngleDeg = 0;
      crystalPos = 0;
      crystalVel = 0;
      disturbance = 0;
      targetDisturbance = 0;
      disturbTimer = 1.6;
      balanceTimeLeft = BALANCE_DURATION;
      centeredTime = 0;
      longestCenterStreak = 0;
      currentCenterStreak = 0;
      setGap(0);
      currentObj = null;
      updateBalanceHUD();
    } else {
      caliperXOffset = 0;
      swayTime = 0;
      penumbraX = -260;
      penumbraLock = 0;
      setGap(96);
      nextOrder();
    }
    requestAnimationFrame(loop);
  }

  function updateBalanceHUD() {
    orderProgressEl.textContent = `${Math.max(0, Math.ceil(balanceTimeLeft))}s`;
    scoreEl.textContent = String(Math.round(score));
    streakEl.textContent = `${currentCenterStreak.toFixed(1)}s`;
    livesEl.textContent = String(lives);
  }

  function updateBalance(dt) {
    glowPulse += dt * 3;

    // Gentle player tilt control
    const tiltSpeed = keys.slow ? 14 : 26; // deg per second
    if (keys.left) setGap(beamAngleDeg - tiltSpeed * dt);
    if (keys.right) setGap(beamAngleDeg + tiltSpeed * dt);

    // Subtle random disturbance (soft breeze / gravity wave)
    disturbTimer -= dt;
    if (disturbTimer <= 0) {
      disturbTimer = 2.0 + Math.random() * 2.2;
      // Small random push between -42 and +42 px/s^2
      targetDisturbance = (Math.random() * 2 - 1) * 42;
    }
    // Smoothly ramp toward target disturbance so it feels gentle, never jerky
    disturbance += (targetDisturbance - disturbance) * Math.min(1, dt * 1.4);

    // Physics: gravity component from beam tilt + small random disturbance + gentle damping
    const rad = (beamAngleDeg * Math.PI) / 180;
    const tiltAccel = Math.sin(rad) * 260;
    const timeScale = keys.slow ? 0.65 : 1;
    crystalVel += (tiltAccel + disturbance) * timeScale * dt;
    // Soft damping so crystal moves smoothly and predictably
    crystalVel *= Math.pow(0.28, dt);
    crystalPos += crystalVel * timeScale * dt;

    // Check crystal edge drop (generous recovery with shield loss)
    if (Math.abs(crystalPos) > BEAM_HALF_LEN - 10) {
      lives = Math.max(0, lives - 1);
      playTone(196, 0.22, "sawtooth", 0.07);
      spawnParticles(CALIPER_Y - 10, "#f87171", 18);
      feedback = {
        text: "OFF BALANCE",
        sub: "Crystal re-centered",
        color: "#f87171",
        life: 1.2,
        maxLife: 1.2,
      };
      crystalPos = 0;
      crystalVel = 0;
      beamAngleDeg = 0;
      setGap(0);
      currentCenterStreak = 0;
      if (lives <= 0) {
        updateBalanceHUD();
        finishRun(false);
        return;
      }
    }

    // Scoring & center zone tracking
    const absPos = Math.abs(crystalPos);
    if (absPos <= 34) {
      centeredTime += dt;
      currentCenterStreak += dt;
      if (currentCenterStreak > longestCenterStreak) longestCenterStreak = currentCenterStreak;
      score += 25 * dt;
    } else if (absPos <= 78) {
      score += 10 * dt;
      currentCenterStreak = 0;
    } else {
      currentCenterStreak = 0;
    }

    targetWidthEl.textContent = `${crystalPos >= 0 ? "+" : ""}${Math.round(crystalPos)} px`;

    balanceTimeLeft -= dt;
    if (balanceTimeLeft <= 0) {
      balanceTimeLeft = 0;
      playTone(587.33, 0.16, "sine", 0.09);
      setTimeout(() => playTone(880, 0.2, "sine", 0.08), 90);
      updateBalanceHUD();
      finishRun(true);
      return;
    }

    updateBalanceHUD();
  }

  function update(dt) {
    if (mode === "balance") {
      updateBalance(dt);
      if (feedback) {
        feedback.life -= dt;
        if (feedback.life <= 0) feedback = null;
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) particles.splice(i, 1);
      }
      return;
    }

    // Update Solar Penumbra sweep & gradual caliper lock
    penumbraX += PENUMBRA_SPEED * dt;
    if (penumbraX - PENUMBRA_WIDTH / 2 > W + 120) {
      penumbraX = -PENUMBRA_WIDTH - 140;
    }
    const caliperCx = CENTER_X + caliperXOffset;
    const distToShadow = Math.abs(caliperCx - penumbraX);
    const inPenumbra = distToShadow < PENUMBRA_WIDTH / 2;
    if (inPenumbra) {
      // Gradual lock intensifies closer to shadow core
      const intensity = 1 - distToShadow / (PENUMBRA_WIDTH / 2);
      penumbraLock = Math.min(1, penumbraLock + (0.75 + intensity * 1.1) * dt);
    } else {
      penumbraLock = Math.max(0, penumbraLock - 1.2 * dt);
    }

    // Smooth keyboard movement, slowed and then locked by the Solar Penumbra
    const lockFactor = Math.max(0, 1 - penumbraLock * 1.18);
    const adjustSpeed = (keys.slow ? 42 : 76) * lockFactor; // mm per second
    if (keys.left && lockFactor > 0.05) {
      setGap(caliperGap - adjustSpeed * dt);
    }
    if (keys.right && lockFactor > 0.05) {
      setGap(caliperGap + adjustSpeed * dt);
    }

    // Slow side-to-side caliper sway
    const swayScale = keys.slow ? 0.45 : 1;
    swayTime += SWAY_SPEED * swayScale * dt;
    caliperXOffset = Math.sin(swayTime) * SWAY_AMPLITUDE;

    if (currentObj && !currentObj.resolved) {
      // Track how early the player matched the required width for the speed bonus
      if (Math.abs(caliperGap - currentObj.widthMm) <= PASS_TOLERANCE_MM) {
        lockedInTime += dt;
      }
      const timeScale = keys.slow ? 0.5 : 1;
      currentObj.y += currentObj.speed * timeScale * dt;
      if (currentObj.y >= CALIPER_Y) {
        resolveCurrentObject();
      }
    }

    if (feedback) {
      feedback.life -= dt;
      if (feedback.life <= 0) feedback = null;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function drawBackground() {
    ctx.clearRect(0, 0, W, H);

    // Subtle vertical guide track
    const trackGrad = ctx.createLinearGradient(0, 0, 0, H);
    trackGrad.addColorStop(0, "rgba(92, 225, 230, 0.02)");
    trackGrad.addColorStop(0.8, "rgba(212, 175, 106, 0.05)");
    trackGrad.addColorStop(1, "rgba(212, 175, 106, 0.01)");
    ctx.fillStyle = trackGrad;
    ctx.fillRect(CENTER_X - 180, 0, 360, H);

    // Stars
    for (const s of stars) {
      ctx.fillStyle = `rgba(220, 232, 255, ${s.a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center axis dashed line
    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(CENTER_X, 0);
    ctx.lineTo(CENTER_X, H);
    ctx.stroke();
    ctx.restore();

    // Horizontal caliper reference line
    ctx.strokeStyle = "rgba(212, 175, 106, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(90, CALIPER_Y);
    ctx.lineTo(W - 90, CALIPER_Y);
    ctx.stroke();
  }

  function drawTargetBracket() {
    if (!currentObj || currentObj.resolved) return;

    const half = (currentObj.widthMm * PX_PER_MM) / 2;
    const diff = Math.abs(caliperGap - currentObj.widthMm);
    const inPerfect = diff <= PERFECT_TOLERANCE_MM;
    const inPass = diff <= PASS_TOLERANCE_MM;

    const bracketColor = inPerfect
      ? "rgba(74, 222, 128, 0.7)"
      : inPass
      ? "rgba(92, 225, 230, 0.65)"
      : "rgba(255, 255, 255, 0.25)";

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = bracketColor;
    ctx.lineWidth = 2;

    // Left & right guide lines showing exact required width
    ctx.beginPath();
    ctx.moveTo(CENTER_X - half, Math.max(0, currentObj.y));
    ctx.lineTo(CENTER_X - half, CALIPER_Y + 26);
    ctx.moveTo(CENTER_X + half, Math.max(0, currentObj.y));
    ctx.lineTo(CENTER_X + half, CALIPER_Y + 26);
    ctx.stroke();
    ctx.restore();
  }

  function drawIncomingObject() {
    if (!currentObj || currentObj.resolved) return;

    const r = (currentObj.widthMm * PX_PER_MM) / 2;
    const y = currentObj.y;

    ctx.save();
    // Outer eclipse glow
    const glow = ctx.createRadialGradient(CENTER_X, y, r * 0.5, CENTER_X, y, r * 1.45);
    glow.addColorStop(0, `${currentObj.color}55`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(CENTER_X, y, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Disc body
    ctx.fillStyle = "#101524";
    ctx.strokeStyle = currentObj.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(CENTER_X, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Horizontal width measurement arrow inside the object
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(CENTER_X - r + 6, y);
    ctx.lineTo(CENTER_X + r - 6, y);
    ctx.stroke();

    // Label & mm badge
    ctx.fillStyle = "#eef1f7";
    ctx.font = "700 18px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${currentObj.widthMm} mm`, CENTER_X, y - 14);

    ctx.fillStyle = currentObj.color;
    ctx.font = "600 11px Inter, Segoe UI, system-ui, sans-serif";
    ctx.fillText(currentObj.label, CENTER_X, y + 15);
    ctx.restore();
  }

  function drawCaliper() {
    const cx = CENTER_X + caliperXOffset;
    const half = (caliperGap * PX_PER_MM) / 2;
    const diff = currentObj && !currentObj.resolved ? Math.abs(caliperGap - currentObj.widthMm) : 999;
    const posDiff = Math.abs(caliperXOffset);
    const inPerfect = diff <= PERFECT_TOLERANCE_MM && posDiff <= POS_PERFECT_PX;
    const inPass = diff <= PASS_TOLERANCE_MM && posDiff <= POS_PASS_PX;

    const jawColor = inPerfect ? "#4ade80" : inPass ? "#5ce1e6" : "#d4af6a";
    const railY = CALIPER_Y + 62;

    // Main horizontal brass ruler rail (moves slowly with caliper)
    ctx.fillStyle = "#1d2438";
    ctx.strokeStyle = "rgba(212, 175, 106, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 310, railY - 8, 620, 16, 8);
    ctx.fill();
    ctx.stroke();

    // Ruler tick marks (every 10 mm)
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    for (let mm = 40; mm <= 170; mm += 10) {
      const dx = (mm * PX_PER_MM) / 2;
      const major = mm % 20 === 0;
      ctx.fillRect(cx - dx, railY - (major ? 14 : 10), 1.5, major ? 8 : 5);
      ctx.fillRect(cx + dx, railY - (major ? 14 : 10), 1.5, major ? 8 : 5);
    }

    // Left jaw
    drawJaw(cx - half, -1, jawColor, railY);
    // Right jaw
    drawJaw(cx + half, 1, jawColor, railY);

    // Gap indicator bar between jaws
    ctx.save();
    ctx.strokeStyle = jawColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - half, CALIPER_Y);
    ctx.lineTo(cx + half, CALIPER_Y);
    ctx.stroke();

    // Live readout pill below rail
    const isLocked = penumbraLock >= 0.85;
    const isLocking = penumbraLock >= 0.15 && !isLocked;
    ctx.fillStyle = isLocked
      ? "#fbbf24"
      : inPerfect
      ? "#4ade80"
      : inPass
      ? "#5ce1e6"
      : "#f2d594";
    ctx.font = "700 14px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    const statusText = isLocked
      ? "PENUMBRA LOCKED"
      : isLocking
      ? `LOCKING ${Math.round(penumbraLock * 100)}%`
      : inPerfect
      ? "LOCKED • PERFECT"
      : inPass
      ? "GOOD • IN RANGE"
      : "MATCH WIDTH & TIMING";
    ctx.fillText(
      `${Math.round(caliperGap)} mm  •  ${currentObj && !currentObj.resolved ? statusText : "READY"}`,
      cx,
      railY + 34
    );

    // Thin lock meter above the rail when affected by the penumbra
    if (penumbraLock > 0.05) {
      const mw = 140;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(cx - mw / 2, railY + 14, mw, 5);
      ctx.fillStyle = isLocked ? "#f87171" : "#fbbf24";
      ctx.fillRect(cx - mw / 2, railY + 14, mw * penumbraLock, 5);
    }
    ctx.restore();
  }

  function drawJaw(x, dir, color, railY) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = "#101420";
    ctx.lineWidth = 2;

    // Vertical jaw arm
    const w = 18;
    const jawX = dir === -1 ? x - w : x;
    ctx.beginPath();
    ctx.roundRect(jawX, CALIPER_Y - 38, w, railY - (CALIPER_Y - 38) + 12, 6);
    ctx.fill();
    ctx.stroke();

    // Precision inner notch pointing to the exact gap edge
    ctx.fillStyle = "#0d111d";
    ctx.fillRect(dir === -1 ? x - 3 : x, CALIPER_Y - 26, 3, 52);
    ctx.restore();
  }

  function drawFeedbackAndParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (feedback) {
      ctx.save();
      const alpha = Math.min(1, feedback.life / 0.45);
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = feedback.color;
      ctx.font = "800 26px Inter, Segoe UI, system-ui, sans-serif";
      ctx.fillText(feedback.text, CENTER_X, 240 - (feedback.maxLife - feedback.life) * 28);
      ctx.fillStyle = "#eef1f7";
      ctx.font = "600 15px Inter, Segoe UI, system-ui, sans-serif";
      ctx.fillText(feedback.sub, CENTER_X, 270 - (feedback.maxLife - feedback.life) * 28);
      ctx.restore();
    }
  }

  function drawBalanceScene() {
    const pivotY = CALIPER_Y - 120;
    const rad = (beamAngleDeg * Math.PI) / 180;
    const absPos = Math.abs(crystalPos);
    const inSweet = absPos <= 34;
    const inSafe = absPos <= 78;

    // Gentle disturbance wind indicator near top of beam
    if (Math.abs(disturbance) > 6) {
      const dir = disturbance > 0 ? 1 : -1;
      const strength = Math.min(1, Math.abs(disturbance) / 42);
      ctx.save();
      ctx.globalAlpha = 0.35 + strength * 0.45;
      ctx.fillStyle = "#5ce1e6";
      ctx.font = "600 13px Inter, Segoe UI, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        dir > 0 ? "GENTLE DRIFT  →" : "←  GENTLE DRIFT",
        CENTER_X + dir * 24,
        pivotY - 115
      );
      ctx.strokeStyle = "#5ce1e6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(CENTER_X - dir * 32, pivotY - 96);
      ctx.lineTo(CENTER_X + dir * (32 + strength * 28), pivotY - 96);
      ctx.stroke();
      ctx.restore();
    }

    // Pivot pedestal
    ctx.save();
    ctx.fillStyle = "#1b2236";
    ctx.strokeStyle = "rgba(212, 175, 106, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(CENTER_X, pivotY + 6);
    ctx.lineTo(CENTER_X - 36, pivotY + 78);
    ctx.lineTo(CENTER_X + 36, pivotY + 78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f2d594";
    ctx.beginPath();
    ctx.arc(CENTER_X, pivotY + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Rotated beam + target zone + glowing crystal
    ctx.save();
    ctx.translate(CENTER_X, pivotY);
    ctx.rotate(rad);

    // Center target zone highlight on beam
    ctx.fillStyle = inSweet ? "rgba(74, 222, 128, 0.25)" : inSafe ? "rgba(92, 225, 230, 0.16)" : "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.roundRect(-34, -10, 68, 20, 6);
    ctx.fill();

    // Brass balance beam
    ctx.fillStyle = "#1d2438";
    ctx.strokeStyle = inSweet ? "#4ade80" : inSafe ? "#5ce1e6" : "#d4af6a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-BEAM_HALF_LEN, -8, BEAM_HALF_LEN * 2, 16, 8);
    ctx.fill();
    ctx.stroke();

    // End bumpers
    ctx.fillStyle = "#d4af6a";
    ctx.fillRect(-BEAM_HALF_LEN - 4, -14, 8, 28);
    ctx.fillRect(BEAM_HALF_LEN - 4, -14, 8, 28);

    // Center tick & safe ticks
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.fillRect(-1, -18, 2, 10);
    ctx.fillRect(-34, -14, 1.5, 6);
    ctx.fillRect(34, -14, 1.5, 6);

    // Glowing crystal resting on beam
    const cy = -28;
    const pulse = 1 + Math.sin(glowPulse) * 0.12;
    const glowColor = inSweet ? "#4ade80" : inSafe ? "#5ce1e6" : "#fbbf24";
    const grad = ctx.createRadialGradient(crystalPos, cy, 4, crystalPos, cy, 40 * pulse);
    grad.addColorStop(0, `${glowColor}cc`);
    grad.addColorStop(0.5, `${glowColor}44`);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(crystalPos, cy, 40 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Diamond crystal shape
    ctx.fillStyle = inSweet ? "#bbf7d0" : inSafe ? "#cffafe" : "#fef3c7";
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(crystalPos, cy - 22);
    ctx.lineTo(crystalPos + 16, cy);
    ctx.lineTo(crystalPos, cy + 20);
    ctx.lineTo(crystalPos - 16, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner crystal facet
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(crystalPos, cy - 22);
    ctx.lineTo(crystalPos, cy + 20);
    ctx.moveTo(crystalPos - 16, cy);
    ctx.lineTo(crystalPos + 16, cy);
    ctx.stroke();

    ctx.restore();

    // Status caption
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "700 14px Inter, Segoe UI, system-ui, sans-serif";
    ctx.fillStyle = inSweet ? "#4ade80" : inSafe ? "#5ce1e6" : "#fbbf24";
    const status = inSweet ? "CENTERED • PERFECT" : inSafe ? "BALANCING • SAFE" : "TILT TO CENTER";
    ctx.fillText(status, CENTER_X, pivotY + 118);
    ctx.restore();
  }

  function drawPenumbra() {
    const left = penumbraX - PENUMBRA_WIDTH / 2;
    const grad = ctx.createLinearGradient(left, 0, left + PENUMBRA_WIDTH, 0);
    grad.addColorStop(0, "rgba(6, 8, 16, 0)");
    grad.addColorStop(0.22, "rgba(10, 12, 24, 0.52)");
    grad.addColorStop(0.5, "rgba(5, 6, 14, 0.82)");
    grad.addColorStop(0.78, "rgba(10, 12, 24, 0.52)");
    grad.addColorStop(1, "rgba(6, 8, 16, 0)");

    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(left, 0, PENUMBRA_WIDTH, H);

    // Subtle amber eclipse rim warning line at shadow center
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = "rgba(251, 191, 36, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(penumbraX, 0);
    ctx.lineTo(penumbraX, H);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(251, 191, 36, 0.78)";
    ctx.font = "700 11px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SOLAR PENUMBRA", penumbraX, 26);
    ctx.restore();
  }

  function render() {
    drawBackground();
    if (mode === "balance") {
      drawBalanceScene();
      drawFeedbackAndParticles();
      return;
    }
    drawTargetBracket();
    drawIncomingObject();
    drawPenumbra();
    drawCaliper();
    drawFeedbackAndParticles();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Controls
  gapSlider.addEventListener("input", () => setGap(Number(gapSlider.value)));
  nudgeMinus.addEventListener("click", () => setGap(mode === "balance" ? beamAngleDeg - 2 : caliperGap - 4));
  nudgePlus.addEventListener("click", () => setGap(mode === "balance" ? beamAngleDeg + 2 : caliperGap + 4));

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const step = mode === "balance" ? 1.5 : 4;
    const delta = e.deltaY > 0 ? -step : step;
    setGap(mode === "balance" ? beamAngleDeg + delta : caliperGap + delta);
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA" || e.code === "ArrowDown" || e.code === "KeyS") {
      keys.left = true;
    }
    if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ArrowUp" || e.code === "KeyW") {
      keys.right = true;
    }
    if (e.code === "Space") {
      keys.slow = true;
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA" || e.code === "ArrowDown" || e.code === "KeyS") {
      keys.left = false;
    }
    if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ArrowUp" || e.code === "KeyW") {
      keys.right = false;
    }
    if (e.code === "Space") {
      keys.slow = false;
    }
  });

  function selectMenuMode(m) {
    selectedMenuMode = m;
    if (m === "balance") {
      modeAlignBtn.classList.remove("active");
      modeBalanceBtn.classList.add("active");
      modeDescEl.innerHTML =
        "Gently tilt the brass beam to keep the <strong>glowing crystal</strong> centered while small random drifts nudge it off course.";
      tipPrimaryEl.textContent = "Tilt beam";
      modeHintEl.textContent = "Small, calm tilts work best. Stay centered for 30 seconds.";
      startBtn.textContent = "Start Balancing";
    } else {
      modeBalanceBtn.classList.remove("active");
      modeAlignBtn.classList.add("active");
      modeDescEl.innerHTML =
        "Incoming eclipse discs have different widths. Adjust the brass caliper jaws so the gap matches the required <strong>ORDER</strong> width before each disc passes through.";
      tipPrimaryEl.textContent = "Adjust gap";
      modeHintEl.textContent = "Take your time — movement is slow and the alignment window is generous.";
      startBtn.textContent = "Start Alignment";
    }
  }

  modeAlignBtn.addEventListener("click", () => selectMenuMode("intro"));
  modeBalanceBtn.addEventListener("click", () => selectMenuMode("balance"));
  startBtn.addEventListener("click", () => startGame(selectedMenuMode));
  retryBtn.addEventListener("click", () => startGame(mode));
  endlessBtn.addEventListener("click", () => startGame(mode === "balance" ? "intro" : "balance"));

  // Initial static frame
  render();
})();
