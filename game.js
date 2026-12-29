(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const orderProgressEl = document.getElementById("order-progress");
  const scoreEl = document.getElementById("score");
  const streakEl = document.getElementById("streak");
  const adjustsEl = document.getElementById("adjusts");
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
  const modeBossBtn = document.getElementById("mode-boss-btn");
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

  // High-precision pacing & narrow alignment tolerances
  const PASS_TOLERANCE_MM = 4;
  const PERFECT_TOLERANCE_MM = 1;
  const BASE_SPEED = 148; // pixels per second (rapidly moving objects)
  const ROUND_TIME_LIMIT = 45; // seconds
  let roundTimeLeft = ROUND_TIME_LIMIT;

  // Three distinct object width patterns forming a more complex order sequence
  const WIDTH_PATTERNS = [
    {
      name: "ALTERNATING",
      orders: [
        { widthMm: 46,  label: "TINY",    color: "#f472b6" },
        { widthMm: 152, label: "MASSIVE", color: "#fbbf24" },
        { widthMm: 54,  label: "SLIM",    color: "#f472b6" },
        { widthMm: 142, label: "BROAD",   color: "#fbbf24" },
      ],
    },
    {
      name: "STAIRCASE",
      orders: [
        { widthMm: 58,  label: "STEP 1",  color: "#a78bfa" },
        { widthMm: 86,  label: "STEP 2",  color: "#5ce1e6" },
        { widthMm: 118, label: "STEP 3",  color: "#4ade80" },
        { widthMm: 156, label: "STEP 4",  color: "#fb923c" },
      ],
    },
    {
      name: "SYNCOPATED",
      orders: [
        { widthMm: 132, label: "WIDE",    color: "#38bdf8" },
        { widthMm: 44,  label: "MICRO",   color: "#f472b6" },
        { widthMm: 102, label: "CORE",    color: "#4ade80" },
        { widthMm: 162, label: "GIANT",   color: "#fb923c" },
      ],
    },
  ];
  const INTRO_ORDERS = WIDTH_PATTERNS.flatMap((p) =>
    p.orders.map((o) => ({ ...o, pattern: p.name }))
  );

  // Game state
  let mode = "intro"; // "intro" | "endless" | "balance"
  let selectedMenuMode = "intro";
  let running = false;
  let lastTime = 0;

  let caliperGap = 96; // mm
  let targetGap = 96;  // for smooth keyboard/wheel inertia

  let score = 0;
  let streak = 0;
  let lives = 3;
  const MAX_STOCK = 3;
  const MAX_ADJUSTMENTS = 12;
  let adjustmentsLeft = MAX_ADJUSTMENTS;
  let lastAdjustChargeTime = 0; // debounces continuous holds/drags so 1 move = 1 charge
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

  // Three independent sorting lanes (each with its own speed, queue & caliper width)
  const LANE_X = [170, 450, 730];
  const LANE_SPEED_MULT = [0.85, 1.05, 1.25];
  let activeLane = 0; // 0 = left, 1 = center, 2 = right
  let lanes = [];

  function generateRandomOrder(prevWidth) {
    const palette = ["#5ce1e6", "#a78bfa", "#fbbf24", "#4ade80", "#f472b6", "#fb923c"];
    let widthMm = 38 + Math.floor(Math.random() * 128);
    // Guarantee the next consecutive order requires a noticeably different width
    if (typeof prevWidth === "number" && Math.abs(widthMm - prevWidth) < 28) {
      widthMm = prevWidth > 100 ? 44 + Math.floor(Math.random() * 34) : 118 + Math.floor(Math.random() * 44);
    }
    const label =
      widthMm < 54 ? "TINY" :
      widthMm < 76 ? "NARROW" :
      widthMm < 112 ? "MEDIUM" :
      widthMm < 140 ? "WIDE" : "GIANT";
    return {
      widthMm,
      label,
      color: palette[Math.floor(Math.random() * palette.length)],
    };
  }

  function createLaneState(idx) {
    const startGaps = [72, 104, 136];
    return {
      idx,
      x: LANE_X[idx],
      speedMult: LANE_SPEED_MULT[idx] || 1,
      caliperGap: startGaps[idx] || 96,
      currentObj: null,
      queue: [generateRandomOrder(), generateRandomOrder(), generateRandomOrder()],
      lockedInTime: 0,
      penumbraLock: 0,
      nextTimer: null,
    };
  }

  let caliperXOffset = 0; // gentle side-to-side sway in px
  let swayTime = 0;
  const SWAY_AMPLITUDE = 42; // compact sway so lanes stay cleanly separated
  const SWAY_SPEED = 1.15;
  const POS_PERFECT_PX = 10;
  const POS_PASS_PX = 22;
  // Powerful Solar Storms: multiple moving shadows creating short safe windows
  let stormShadows = [
    { x: -160, width: 200, speed: 128, dir: 1 },
    { x: 520,  width: 170, speed: 94,  dir: -1 },
    { x: 1020, width: 190, speed: 146, dir: -1 },
  ];
  // Reduced mechanical barrier (1 gentle moving brass guard between lanes)
  let barrierY = 215;
  let barrierPhase = 0;
  const BARRIER_HALF_W = 46;

  // Mini crystal balance state integrated during dual-lane sorting
  let miniTiltDeg = 0;
  let miniCrystalPos = 0;   // -46 to +46 px
  let miniCrystalVel = 0;
  let miniDrift = 0;
  let miniDriftTimer = 2.4;

  // Advanced caliper mechanics: changing gap limits & temporary adjustment restrictions
  let dynamicMinGap = MIN_GAP;
  let dynamicMaxGap = MAX_GAP;
  let gapLimitTimer = 8.0;
  let restrictTimer = 10.0;
  let restrictActiveTime = 0; // > 0 means temporary adjustment restriction is active

  // Cosmic Boss Final Phase state
  const BOSS_STAGES = [
    { name: "PENUMBRA AWAKENING", goal: 34, speedBoost: 1.05, disturbBoost: 1.15, color: "#fbbf24" },
    { name: "SOLAR TEMPEST",      goal: 67, speedBoost: 1.18, disturbBoost: 1.4,  color: "#fb923c" },
    { name: "TOTAL ECLIPSE",      goal: 100, speedBoost: 1.32, disturbBoost: 1.7, color: "#f472b6" },
  ];
  let observatoryProgress = 0; // 0 to 100%
  let bossStage = 0;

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
    return Math.max(dynamicMinGap, Math.min(dynamicMaxGap, val));
  }

  function setGap(val, chargeAdjustment = true) {
    if (mode === "balance") {
      beamAngleDeg = Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, val));
      gapSlider.value = String(Math.round(beamAngleDeg));
      currentWidthEl.textContent = `${beamAngleDeg >= 0 ? "+" : ""}${beamAngleDeg.toFixed(1)}°`;
      return;
    }
    const lane = lanes[activeLane];
    if (!lane) return;
    if (restrictActiveTime > 0 && running) {
      gapSlider.value = String(lane.caliperGap);
      feedback = {
        text: "ADJUST RESTRICTED",
        sub: `Wait ${restrictActiveTime.toFixed(1)}s`,
        color: "#fb923c",
        life: 0.6,
        maxLife: 0.6,
      };
      return;
    }
    if (lane.penumbraLock >= 0.85 && running) {
      gapSlider.value = String(lane.caliperGap);
      return;
    }
    const nextVal = clampGap(Math.round(val));
    if (nextVal === lane.caliperGap) return;

    if (chargeAdjustment && running) {
      const now = performance.now();
      // Charge 1 adjustment per discrete move (0.45s cooldown groups a drag or key hold)
      if (now - lastAdjustChargeTime > 450) {
        if (adjustmentsLeft <= 0) {
          gapSlider.value = String(lane.caliperGap);
          feedback = {
            text: "NO ADJUSTS LEFT",
            sub: "Plan with your current gaps",
            color: "#fbbf24",
            life: 0.9,
            maxLife: 0.9,
          };
          return;
        }
        adjustmentsLeft--;
        lastAdjustChargeTime = now;
        updateHUD();
      }
    }

    lane.caliperGap = nextVal;
    caliperGap = lane.caliperGap;
    gapSlider.value = String(lane.caliperGap);
    currentWidthEl.textContent = `${Math.round(lane.caliperGap)} mm`;
  }

  function setActiveLane(idx) {
    if (mode === "balance" || !lanes[idx]) return;
    activeLane = idx;
    const lane = lanes[activeLane];
    caliperGap = lane.caliperGap;
    gapSlider.value = String(lane.caliperGap);
    currentWidthEl.textContent = `${Math.round(lane.caliperGap)} mm`;
    targetWidthEl.textContent = lane.currentObj ? `${lane.currentObj.widthMm} mm` : "-- mm";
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

  function spawnOrderForLane(lane, staggerY = -70) {
    // Pull the next consecutive order from this lane's queue & refill the tail
    let spec;
    if (lane.queue && lane.queue.length > 0) {
      spec = lane.queue.shift();
      const tail = lane.queue[lane.queue.length - 1];
      lane.queue.push(generateRandomOrder(tail ? tail.widthMm : spec.widthMm));
    } else if (mode === "intro" && orderIndex < INTRO_ORDERS.length) {
      spec = INTRO_ORDERS[(orderIndex + lane.idx) % INTRO_ORDERS.length];
    } else {
      spec = generateRandomOrder(lane.currentObj ? lane.currentObj.widthMm : undefined);
    }

    lane.currentObj = {
      widthMm: spec.widthMm,
      label: spec.label,
      color: spec.color,
      pattern: spec.pattern || "ENDLESS",
      y: staggerY,
      speed: (mode === "intro"
        ? BASE_SPEED + Math.min(36, orderIndex * 3)
        : Math.min(155, BASE_SPEED + orderIndex * 4.5)) * (lane.speedMult || 1),
      willShift: orderIndex > 1 && Math.random() < 0.35, // ~35% change width requirement mid-flight
      shifted: false,
      resolved: false,
    };
    lane.lockedInTime = 0;
    if (lane.idx === activeLane) {
      targetWidthEl.textContent = `${spec.widthMm} mm`;
    }
    updateHUD();
  }

  function nextOrder() {
    if (mode === "intro" && orderIndex >= INTRO_ORDERS.length) {
      finishRun(true);
      return;
    }
    lanes.forEach((lane, i) => {
      if (!lane.currentObj) {
        spawnOrderForLane(lane, i === 0 ? -70 : -230);
      }
    });
  }

  function updateHUD() {
    orderProgressEl.textContent =
      mode === "intro"
        ? `${Math.max(0, Math.ceil(roundTimeLeft))}s`
        : `${Math.max(0, Math.ceil(roundTimeLeft))}s`;
    scoreEl.textContent = String(score);
    streakEl.textContent = streak >= 2 ? `x${Math.min(5, streak)}` : String(streak);
    if (adjustsEl) adjustsEl.textContent = String(adjustmentsLeft);
    livesEl.textContent = String(lives);
  }

  function spawnParticles(y, color, count = 18, x = CENTER_X) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 150;
      particles.push({
        x,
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

  function resolveLaneObject(lane) {
    const obj = lane.currentObj;
    if (!obj || obj.resolved) return;
    obj.resolved = true;

    const diff = Math.abs(lane.caliperGap - obj.widthMm);
    const posDiff = Math.abs(caliperXOffset);
    const widthPerfect = diff <= PERFECT_TOLERANCE_MM;
    const widthPass = diff <= PASS_TOLERANCE_MM;
    const posPerfect = posDiff <= POS_PERFECT_PX;
    const posPass = posDiff <= POS_PASS_PX;
    const speedBonus = Math.min(100, Math.round(lane.lockedInTime * 60));
    const comboMult = Math.min(5, Math.max(1, streak + 1));

    if (widthPerfect && posPerfect) {
      perfectCount++;
      alignedCount++;
      streak++;
      const pts = (200 + speedBonus) * comboMult;
      score += pts;
      feedback = {
        text: streak >= 2 ? `COMBO x${comboMult} • PERFECT!` : `LANE ${lane.idx + 1} • PERFECT`,
        sub: `Gap ±${Math.round(diff)}mm • Speed +${speedBonus}  +${pts}`,
        color: "#4ade80",
        life: 1.25,
        maxLife: 1.25,
      };
      spawnParticles(CALIPER_Y, "#4ade80", 22, lane.x);
      playTone(587.33, 0.12, "sine", 0.09);
      setTimeout(() => playTone(880, 0.16, "sine", 0.08), 70);
    } else if (widthPass && posPass) {
      alignedCount++;
      streak++;
      const pts = (120 + Math.round(speedBonus * 0.6)) * comboMult;
      score += pts;
      feedback = {
        text: streak >= 2 ? `COMBO x${comboMult} • SORTED` : `LANE ${lane.idx + 1} • SORTED`,
        sub: `Gap ±${Math.round(diff)}mm • Speed +${Math.round(speedBonus * 0.6)}  +${pts}`,
        color: "#5ce1e6",
        life: 1.15,
        maxLife: 1.15,
      };
      spawnParticles(CALIPER_Y, "#5ce1e6", 14, lane.x);
      playTone(493.88, 0.14, "triangle", 0.08);
    } else {
      streak = 0;
      lives = Math.max(0, lives - 1);
      const reasons = [];
      if (!widthPass) reasons.push(lane.caliperGap < obj.widthMm ? "Too narrow" : "Too wide");
      if (!posPass) reasons.push("Off center");
      feedback = {
        text: `LANE ${lane.idx + 1} • STOCK -1`,
        sub: reasons.join(" • "),
        color: "#f87171",
        life: 1.25,
        maxLife: 1.25,
      };
      spawnParticles(CALIPER_Y, "#f87171", 16, lane.x);
      playTone(196, 0.2, "sawtooth", 0.07);
    }

      // Each completed order in Boss mode restores the Observatory
      if (mode === "boss") {
        observatoryProgress = Math.min(100, observatoryProgress + (widthPerfect && posPerfect ? 14 : 9));
        const nextStage = observatoryProgress >= 67 ? 2 : observatoryProgress >= 34 ? 1 : 0;
        if (nextStage > bossStage) {
          bossStage = nextStage;
          feedback = {
            text: `STAGE ${bossStage + 1}: ${BOSS_STAGES[bossStage].name}`,
            sub: "Storms & disturbances intensify!",
            color: BOSS_STAGES[bossStage].color,
            life: 1.6,
            maxLife: 1.6,
          };
          playTone(130.81, 0.35, "sawtooth", 0.08);
        }
        if (observatoryProgress >= 100) {
          updateHUD();
          setTimeout(() => finishRun(true), 450);
          return;
        }
      }
    if (streak > 0 && (widthPass && posPass)) {
      if (streak % 3 === 0) {
        adjustmentsLeft = Math.min(MAX_ADJUSTMENTS + 6, adjustmentsLeft + 2);
        feedback.sub += "  • +2 ADJUSTS";
      }
      if (streak % 5 === 0 && lives < MAX_STOCK) {
        lives++;
        feedback.text = `STREAK x${streak} • +1 STOCK!`;
        feedback.color = "#fbbf24";
        playTone(1046.5, 0.2, "sine", 0.09);
      }
    }

    orderIndex++;
    updateHUD();

    if (lives <= 0) {
      setTimeout(() => finishRun(false), 550);
      return;
    }

    if (mode === "intro" && orderIndex >= INTRO_ORDERS.length) {
      setTimeout(() => finishRun(true), 600);
      return;
    }

    // Unpredictable spawn interval per lane (90 ms to 620 ms)
    const randomDelay = 90 + Math.floor(Math.random() * 530);
    setTimeout(() => {
      if (running) spawnOrderForLane(lane, -70);
    }, randomDelay);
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
      resultTitle.textContent = completed ? "Alignment Complete" : "Stock Depleted";
      resultSummary.textContent = completed
        ? "Great job! You mastered narrow tolerances across both sorting lanes."
        : "Your available stock ran out. Match each object's width closely (±6 mm) before it passes through.";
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
    lives = MAX_STOCK;
    adjustmentsLeft = MAX_ADJUSTMENTS;
    lastAdjustChargeTime = 0;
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
      stormShadows = [
        { x: -160, width: 200, speed: 128, dir: 1 },
        { x: 520,  width: 170, speed: 94,  dir: -1 },
        { x: 1020, width: 190, speed: 146, dir: -1 },
      ];
      observatoryProgress = 0;
      bossStage = 0;
      roundTimeLeft = mode === "boss" ? 90 : ROUND_TIME_LIMIT;
      lanes = [createLaneState(0), createLaneState(1), createLaneState(2)];
      activeLane = 0;
      setActiveLane(0);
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

    // Escalating beam instability: stronger over time, rapid directional reversals
    const difficultyScale = 1 + (BALANCE_DURATION - balanceTimeLeft) / BALANCE_DURATION * 0.9;
    disturbTimer -= dt;
    if (disturbTimer <= 0) {
      disturbTimer = Math.max(0.45, (0.75 + Math.random() * 0.9) / difficultyScale);
      const flipSign = targetDisturbance === 0 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(targetDisturbance);
      targetDisturbance = flipSign * (82 + Math.random() * 62) * difficultyScale;
      if (Math.random() < 0.65) {
        crystalVel += flipSign * (90 + Math.random() * 70) * difficultyScale;
        playTone(220, 0.08, "square", 0.05);
      }
    }
    disturbance += (targetDisturbance - disturbance) * Math.min(1, dt * 4.2);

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

    // Advanced caliper mechanics: changing gap limits & temporary restrictions
    gapLimitTimer -= dt;
    if (gapLimitTimer <= 0) {
      gapLimitTimer = 7.5 + Math.random() * 3.5;
      dynamicMinGap = 36 + Math.floor(Math.random() * 18);
      dynamicMaxGap = 148 + Math.floor(Math.random() * 22);
      gapSlider.min = String(dynamicMinGap);
      gapSlider.max = String(dynamicMaxGap);
      feedback = {
        text: "GAP LIMITS SHIFTED",
        sub: `Range: ${dynamicMinGap}–${dynamicMaxGap} mm`,
        color: "#a78bfa",
        life: 1.2,
        maxLife: 1.2,
      };
    }
    if (restrictActiveTime > 0) {
      restrictActiveTime = Math.max(0, restrictActiveTime - dt);
    } else {
      restrictTimer -= dt;
      if (restrictTimer <= 0) {
        restrictTimer = 9.0 + Math.random() * 4.5;
        restrictActiveTime = 1.6;
        playTone(300, 0.14, "sawtooth", 0.05);
      }
    }

    // Limited round timer
    roundTimeLeft -= dt;
    if (roundTimeLeft <= 0) {
      roundTimeLeft = 0;
      updateHUD();
      finishRun(true);
      return;
    }
    orderProgressEl.textContent = `${Math.max(0, Math.ceil(roundTimeLeft))}s`;

    // Update reduced moving mechanical barrier (single calm oscillating guard)
    barrierPhase += dt * 0.55;

    // Unstable mini crystal beam: stronger random tilts & sudden directional changes
    glowPulse += dt * 3;
    miniDriftTimer -= dt;
    if (miniDriftTimer <= 0) {
      miniDriftTimer = 0.9 + Math.random() * 1.0;
      const flip = miniDrift === 0 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(miniDrift);
      miniDrift = flip * (34 + Math.random() * 26);
      // Sudden directional jolt on the crystal
      if (Math.random() < 0.6) {
        miniCrystalVel += flip * (36 + Math.random() * 28);
      }
    }
    const instabilityTilt = Math.sin(swayTime * 2.2) * 8 + (miniDrift / 60) * 6;
    const playerTilt = keys.left ? -13 : keys.right ? 13 : 0;
    const targetMiniTilt = Math.max(-18, Math.min(18, playerTilt + instabilityTilt));
    miniTiltDeg += (targetMiniTilt - miniTiltDeg) * Math.min(1, dt * 5);
    const miniRad = (miniTiltDeg * Math.PI) / 180;
    miniCrystalVel += (Math.sin(miniRad) * 95 + miniDrift) * dt;
    miniCrystalVel *= Math.pow(0.24, dt);
    miniCrystalPos += miniCrystalVel * dt;
    // Reduced recovery time: hitting either edge immediately damages crystal integrity (STOCK)
    if (Math.abs(miniCrystalPos) > 44) {
      miniCrystalPos = 0;
      miniCrystalVel = 0;
      lives = Math.max(0, lives - 1);
      streak = 0;
      playTone(170, 0.22, "sawtooth", 0.08);
      feedback = {
        text: "CRYSTAL SHATTERED • -1 STOCK",
        sub: "Maintain balance while sorting!",
        color: "#f87171",
        life: 1.0,
        maxLife: 1.0,
      };
      updateHUD();
      if (lives <= 0) {
        setTimeout(() => finishRun(false), 400);
        return;
      }
    }

    // Intelligent Solar Storm patterns: wave, overlapping pinch & unpredictable burst locks
    const stormTime = swayTime * 0.9;
    for (let i = 0; i < stormShadows.length; i++) {
      const s = stormShadows[i];
      if (i === 0) {
        // Sweeping band with gentle speed modulation
        const modSpeed = s.speed * (0.8 + 0.5 * Math.sin(stormTime * 1.3));
        s.x += modSpeed * s.dir * dt;
      } else if (i === 1) {
        // Intelligent oscillating shadow hovering between lanes to create overlaps
        s.x = CENTER_X + Math.sin(stormTime * 1.1) * 290;
      } else {
        // Counter-sweeping band creating converging pinch zones
        const modSpeed = s.speed * (0.75 + 0.55 * Math.cos(stormTime * 1.6));
        s.x += modSpeed * s.dir * dt;
      }
      if (s.dir === 1 && s.x - s.width / 2 > W + 50) {
        s.x = -s.width / 2 - 50;
      } else if (s.dir === -1 && s.x + s.width / 2 < -50) {
        s.x = W + s.width / 2 + 50;
      }
    }
    for (const lane of lanes) {
      const caliperCx = lane.x + caliperXOffset;
      let totalIntensity = 0;
      for (const s of stormShadows) {
        const dist = Math.abs(caliperCx - s.x);
        if (dist < s.width / 2) {
          totalIntensity += 1 - dist / (s.width / 2);
        }
      }
      // Overlapping penumbra zones stack lock rate dramatically
      if (totalIntensity > 0) {
        lane.penumbraLock = Math.min(1, lane.penumbraLock + (1.2 + Math.min(2.4, totalIntensity) * 1.9) * dt);
      } else {
        lane.penumbraLock = Math.max(0, lane.penumbraLock - 1.0 * dt);
      }
    }

    // Active lane keyboard movement, slowed and then locked by its Solar Penumbra
    const curLane = lanes[activeLane];
    if (curLane) {
      const lockFactor = Math.max(0, 1 - curLane.penumbraLock * 1.18);
      const adjustSpeed = (keys.slow ? 42 : 84) * lockFactor;
      if (keys.left && lockFactor > 0.05) {
        setGap(curLane.caliperGap - adjustSpeed * dt);
      }
      if (keys.right && lockFactor > 0.05) {
        setGap(curLane.caliperGap + adjustSpeed * dt);
      }
    }

    // Slow side-to-side caliper sway
    const swayScale = keys.slow ? 0.45 : 1;
    swayTime += SWAY_SPEED * swayScale * dt;
    caliperXOffset = Math.sin(swayTime) * SWAY_AMPLITUDE;

    const timeScale = keys.slow ? 0.5 : 1;
    for (const lane of lanes) {
      const obj = lane.currentObj;
      if (obj && !obj.resolved) {
        if (Math.abs(lane.caliperGap - obj.widthMm) <= PASS_TOLERANCE_MM) {
          lane.lockedInTime += dt;
        }
        obj.y += obj.speed * timeScale * dt;
        // Moving alignment target: gentle horizontal sway while descending
        obj.targetOffsetX = Math.sin(swayTime * 1.4 + lane.idx * 2.1 + obj.y * 0.012) * 18;
        // Changing caliper requirement mid-flight
        if (obj.willShift && !obj.shifted && obj.y >= 170) {
          obj.shifted = true;
          const delta = Math.random() < 0.5 ? -24 : 24;
          obj.widthMm = clampGap(obj.widthMm + delta);
          obj.label = "SHIFTED!";
          obj.color = "#fb923c";
          if (lane.idx === activeLane) {
            targetWidthEl.textContent = `${obj.widthMm} mm`;
          }
          playTone(392, 0.1, "square", 0.05);
        }
        if (obj.y >= CALIPER_Y) {
          resolveLaneObject(lane);
        }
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

  function drawTargetBracketForLane(lane) {
    const obj = lane.currentObj;
    if (!obj || obj.resolved) return;

    const half = (obj.widthMm * PX_PER_MM) / 2;
    const diff = Math.abs(lane.caliperGap - obj.widthMm);
    const inPerfect = diff <= PERFECT_TOLERANCE_MM;
    const inPass = diff <= PASS_TOLERANCE_MM;

    const bracketColor = inPerfect
      ? "rgba(74, 222, 128, 0.42)"
      : inPass
      ? "rgba(92, 225, 230, 0.34)"
      : "rgba(255, 255, 255, 0.08)";

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = bracketColor;
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(lane.x - half, Math.max(0, obj.y));
    ctx.lineTo(lane.x - half, CALIPER_Y + 26);
    ctx.moveTo(lane.x + half, Math.max(0, obj.y));
    ctx.lineTo(lane.x + half, CALIPER_Y + 26);
    ctx.stroke();
    ctx.restore();
  }

  function drawIncomingObjectForLane(lane) {
    const obj = lane.currentObj;
    if (!obj || obj.resolved) return;

    const r = (obj.widthMm * PX_PER_MM) / 2;
    const y = obj.y;
    const x = lane.x + (obj.targetOffsetX || 0);

    ctx.save();
    const glow = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.45);
    glow.addColorStop(0, `${obj.color}55`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#101524";
    ctx.strokeStyle = obj.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - r + 6, y);
    ctx.lineTo(x + r - 6, y);
    ctx.stroke();

    ctx.fillStyle = "#eef1f7";
    ctx.font = "700 16px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${obj.widthMm} mm`, x, y - 13);

    ctx.fillStyle = obj.color;
    ctx.font = "600 10px Inter, Segoe UI, system-ui, sans-serif";
    ctx.fillText(obj.label, x, y + 14);
    ctx.restore();
  }

  function drawCaliperForLane(lane) {
    const isActive = lane.idx === activeLane;
    const cx = lane.x + caliperXOffset;
    const half = (lane.caliperGap * PX_PER_MM) / 2;
    const obj = lane.currentObj;
    const diff = obj && !obj.resolved ? Math.abs(lane.caliperGap - obj.widthMm) : 999;
    const posDiff = Math.abs(caliperXOffset);
    const inPerfect = diff <= PERFECT_TOLERANCE_MM && posDiff <= POS_PERFECT_PX;
    const inPass = diff <= PASS_TOLERANCE_MM && posDiff <= POS_PASS_PX;

    const jawColor = inPerfect ? "#4ade80" : inPass ? "#5ce1e6" : isActive ? "#f2d594" : "#8c96b0";
    const railY = CALIPER_Y + 62;

    ctx.save();
    if (!isActive) ctx.globalAlpha = 0.62;

    // Active lane highlight header
    if (isActive) {
      ctx.strokeStyle = "rgba(242, 213, 148, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(lane.x - 128, 16, 256, H - 32, 14);
      ctx.stroke();
    }

    ctx.fillStyle = isActive ? "#f2d594" : "#8c96b0";
    ctx.font = "700 11px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`LANE ${lane.idx + 1} (${Math.round(lane.speedMult * 100)}%)${isActive ? " • ACTIVE" : ""}`, lane.x, 38);

    // Compact preview of consecutive upcoming orders in this lane
    if (lane.queue && lane.queue.length > 0) {
      ctx.font = "600 10px Inter, Segoe UI, system-ui, sans-serif";
      const startX = lane.x - 76;
      lane.queue.slice(0, 3).forEach((q, i) => {
        const qx = startX + i * 54;
        ctx.fillStyle = "rgba(19, 24, 38, 0.85)";
        ctx.strokeStyle = i === 0 ? q.color : "rgba(255,255,255,0.18)";
        ctx.lineWidth = i === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.roundRect(qx - 22, 48, 44, 18, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = i === 0 ? q.color : "#cdd4e6";
        ctx.fillText(`${q.widthMm}`, qx, 60);
      });
    }

    // Horizontal brass ruler rail (compact per lane)
    ctx.fillStyle = "#1d2438";
    ctx.strokeStyle = isActive ? "rgba(242, 213, 148, 0.75)" : "rgba(212, 175, 106, 0.3)";
    ctx.lineWidth = isActive ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 122, railY - 8, 244, 16, 8);
    ctx.fill();
    ctx.stroke();

    // Left & right jaws
    drawJaw(cx - half, -1, jawColor, railY);
    drawJaw(cx + half, 1, jawColor, railY);

    // Gap indicator bar
    ctx.strokeStyle = jawColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - half, CALIPER_Y);
    ctx.lineTo(cx + half, CALIPER_Y);
    ctx.stroke();

    // Readout & lock state
    const isLocked = lane.penumbraLock >= 0.85;
    const isLocking = lane.penumbraLock >= 0.15 && !isLocked;
    ctx.fillStyle = isLocked ? "#fbbf24" : inPerfect ? "#4ade80" : inPass ? "#5ce1e6" : "#f2d594";
    ctx.font = "700 13px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    const statusText = isLocked
      ? "PENUMBRA LOCKED"
      : isLocking
      ? `LOCKING ${Math.round(lane.penumbraLock * 100)}%`
      : inPerfect
      ? "PERFECT"
      : inPass
      ? "IN RANGE"
      : "READY";
    ctx.fillText(`${Math.round(lane.caliperGap)} mm • ${statusText}`, cx, railY + 32);

    if (lane.penumbraLock > 0.05) {
      const mw = 120;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(cx - mw / 2, railY + 13, mw, 5);
      ctx.fillStyle = isLocked ? "#f87171" : "#fbbf24";
      ctx.fillRect(cx - mw / 2, railY + 13, mw * lane.penumbraLock, 5);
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
    for (const s of stormShadows) {
      const left = s.x - s.width / 2;
      const grad = ctx.createLinearGradient(left, 0, left + s.width, 0);
      grad.addColorStop(0, "rgba(6, 8, 16, 0)");
      grad.addColorStop(0.22, "rgba(10, 12, 24, 0.56)");
      grad.addColorStop(0.5, "rgba(5, 6, 14, 0.86)");
      grad.addColorStop(0.78, "rgba(10, 12, 24, 0.56)");
      grad.addColorStop(1, "rgba(6, 8, 16, 0)");

      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(left, 0, s.width, H);

      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = "rgba(251, 146, 60, 0.42)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(s.x, 0);
      ctx.lineTo(s.x, H);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(251, 146, 60, 0.82)";
      ctx.font = "700 10px Inter, Segoe UI, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SOLAR STORM", s.x, 22);
      ctx.restore();
    }
  }

  function drawBarrierAndMiniCrystal() {
    // 1. Reduced moving mechanical barrier (compact brass guard sweeping gently)
    const bx = CENTER_X + Math.sin(barrierPhase) * 135;
    ctx.save();
    ctx.fillStyle = "rgba(35, 42, 62, 0.9)";
    ctx.strokeStyle = "rgba(212, 175, 106, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx - BARRIER_HALF_W, barrierY - 7, BARRIER_HALF_W * 2, 14, 7);
    ctx.fill();
    ctx.stroke();

    // Small amber caution dots on ends
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(bx - BARRIER_HALF_W + 10, barrierY, 3, 0, Math.PI * 2);
    ctx.arc(bx + BARRIER_HALF_W - 10, barrierY, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Mini crystal balance beam in the center gap between Lane 1 and Lane 2
    const my = 310;
    const rad = (miniTiltDeg * Math.PI) / 180;
    const centered = Math.abs(miniCrystalPos) <= 16;

    ctx.save();
    ctx.fillStyle = "rgba(19, 24, 38, 0.72)";
    ctx.strokeStyle = centered ? "rgba(74, 222, 128, 0.45)" : "rgba(251, 191, 36, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(CENTER_X - 66, my - 40, 132, 74, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = centered ? "#4ade80" : "#fbbf24";
    ctx.font = "700 9px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(centered ? "CRYSTAL BALANCED" : "KEEP CENTERED", CENTER_X, my + 24);

    ctx.translate(CENTER_X, my - 2);
    ctx.rotate(rad);

    // Mini beam
    ctx.fillStyle = "#1d2438";
    ctx.strokeStyle = centered ? "#4ade80" : "#d4af6a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-48, -4, 96, 8, 4);
    ctx.fill();
    ctx.stroke();

    // Mini glowing crystal
    const cy = -12;
    const pulse = 1 + Math.sin(glowPulse) * 0.1;
    ctx.fillStyle = centered ? "#bbf7d0" : "#fef3c7";
    ctx.strokeStyle = centered ? "#4ade80" : "#fbbf24";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(miniCrystalPos, cy - 9 * pulse);
    ctx.lineTo(miniCrystalPos + 7 * pulse, cy);
    ctx.lineTo(miniCrystalPos, cy + 8 * pulse);
    ctx.lineTo(miniCrystalPos - 7 * pulse, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function drawDarkZones() {
    // Upper & mid eclipse dark zones reducing visibility; glowing objects shine through
    const z1 = ctx.createLinearGradient(0, 75, 0, 260);
    z1.addColorStop(0, "rgba(4, 6, 12, 0.05)");
    z1.addColorStop(0.5, "rgba(4, 6, 12, 0.72)");
    z1.addColorStop(1, "rgba(4, 6, 12, 0.12)");
    ctx.save();
    ctx.fillStyle = z1;
    ctx.fillRect(0, 75, W, 185);

    // Subtle dark vignette around edges for reduced environmental visibility
    const vig = ctx.createRadialGradient(CENTER_X, H / 2, 160, CENTER_X, H / 2, W * 0.62);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(3, 4, 10, 0.68)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawBossHUD() {
    if (mode !== "boss") return;
    const st = BOSS_STAGES[bossStage];
    const barW = 420;
    const x = CENTER_X - barW / 2;
    const y = 8;

    ctx.save();
    // Boss corona glow at top center
    const glow = ctx.createRadialGradient(CENTER_X, 0, 12, CENTER_X, 0, 170);
    glow.addColorStop(0, `${st.color}44`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(CENTER_X - 180, 0, 360, 120);

    // Observatory restoration progress bar
    ctx.fillStyle = "rgba(10, 14, 24, 0.85)";
    ctx.strokeStyle = st.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, 16, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = st.color;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2, Math.max(0, (barW - 4) * (observatoryProgress / 100)), 12, 6);
    ctx.fill();

    ctx.fillStyle = "#eef1f7";
    ctx.font = "700 10px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      `ECLIPSE SOVEREIGN • STAGE ${bossStage + 1}: ${st.name}  •  OBSERVATORY ${Math.round(observatoryProgress)}%`,
      CENTER_X,
      y + 11.5
    );
    ctx.restore();
  }

  function render() {
    drawBackground();
    if (mode === "balance") {
      drawBalanceScene();
      drawFeedbackAndParticles();
      return;
    }
    for (const lane of lanes) {
      drawTargetBracketForLane(lane);
      drawIncomingObjectForLane(lane);
    }
    drawDarkZones();
    drawBarrierAndMiniCrystal();
    drawPenumbra();
    for (const lane of lanes) {
      drawCaliperForLane(lane);
    }
    drawBossHUD();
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

  canvas.addEventListener("click", (e) => {
    if (mode === "balance" || !running) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    setActiveLane(x < 300 ? 0 : x < 600 ? 1 : 2);
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Tab" || e.code === "KeyE") {
      if (mode !== "balance" && running) {
        e.preventDefault();
        setActiveLane((activeLane + 1) % lanes.length);
      }
    }
    if (e.code === "KeyQ") {
      if (mode !== "balance" && running) {
        e.preventDefault();
        setActiveLane((activeLane - 1 + lanes.length) % lanes.length);
      }
    }
    if (e.code === "Digit1" && mode !== "balance" && running) setActiveLane(0);
    if (e.code === "Digit2" && mode !== "balance" && running) setActiveLane(1);
    if (e.code === "Digit3" && mode !== "balance" && running) setActiveLane(2);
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
    modeAlignBtn.classList.remove("active");
    modeBalanceBtn.classList.remove("active");
    modeBossBtn.classList.remove("active");
    if (m === "boss") {
      modeBossBtn.classList.add("active");
      modeDescEl.innerHTML =
        "Face the <strong>Eclipse Sovereign</strong> across 3 escalating stages. Sort rapid orders, endure overlapping solar storms, and protect the crystal until the <strong>Observatory reaches 100%</strong>.";
      tipPrimaryEl.textContent = "Adjust / 1-2-3 Switch";
      modeHintEl.textContent = "Final Phase — extreme tolerances, solar storms, and severe disturbances.";
      startBtn.textContent = "Begin Final Phase";
    } else if (m === "balance") {
      modeBalanceBtn.classList.add("active");
      modeDescEl.innerHTML =
        "Gently tilt the brass beam to keep the <strong>glowing crystal</strong> centered while small random drifts nudge it off course.";
      tipPrimaryEl.textContent = "Tilt beam";
      modeHintEl.textContent = "Small, calm tilts work best. Stay centered for 30 seconds.";
      startBtn.textContent = "Start Balancing";
    } else {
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
  modeBossBtn.addEventListener("click", () => selectMenuMode("boss"));
  startBtn.addEventListener("click", () => startGame(selectedMenuMode));
  retryBtn.addEventListener("click", () => startGame(mode));
  endlessBtn.addEventListener("click", () => startGame(mode === "balance" ? "intro" : "balance"));

  // Initial static frame
  render();
})();
