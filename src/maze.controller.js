(function(global){
  // ------------------------------
  // MAZE v1 App Controller
  // ------------------------------
  const APP_STATES = {
    HOME: 'HOME',
    PLAY: 'PLAY',
    GREETING: 'GREETING'
  };
  const LAUNCH_MODE = true;
  const DEV_LAB_ENABLED = !LAUNCH_MODE;

  let AppState = APP_STATES.HOME;
  let currentLevel = 1;

  const LevelConfig = [
    { level: 1, rings: 4, cutouts: 1 },
    { level: 2, rings: 5, cutouts: 2 },
    { level: 3, rings: 6, cutouts: 2 },
    { level: 4, rings: 7, cutouts: 3 },
    { level: 5, rings: 8, cutouts: 3 }
  ];

  function setAppState(state) {
    AppState = state;
    if(!LAUNCH_MODE) console.log('AppState:', state);
  }

  function initMazeController(){
    const el = function(id){ return document.getElementById(id); };

    const shapeSel = el('shape');
    const rectControls = el('rectControls');
    const ratio = el('ratio');
    const lvl = el('lvl');
    const ball = el('ball');
    const wall = el('wall');
    const cham = el('cham');
    const cut = el('cut');
    const tilt = el('tilt');
    const seed = el('seed');
    const variety = el('variety');
    const tunnel = el('tunnel');
    const travel = el('travel');
    const difficulty = el('difficulty');

    const pathMode = el('pathMode');
    const dirSel = el('dir');
    const probeSize = el('probeSize');
    const followSpeed = el('followSpeed');
    const showPath = el('showPath');

    const ratioVal = el('ratioVal');
    const lvlVal = el('lvlVal');
    const ballVal = el('ballVal');
    const wallVal = el('wallVal');
    const chamVal = el('chamVal');
    const cutVal = el('cutVal');
    const tiltVal = el('tiltVal');
    const seedVal = el('seedVal');
    const varVal = el('varVal');
    const tunVal = el('tunVal');
    const travVal = el('travVal');
    const diffVal = el('diffVal');
    const probeSizeVal = el('probeSizeVal');
    const followVal = el('followVal');

    const usedRingsEl = el('usedRings');
    const detailsEl = el('details');
    const ruleDot = el('ruleDot');
    const ruleText = el('ruleText');
    const showPad = el('showPad');
    const tiltPad = el('tiltPad');
    const knob = el('knob');
    const stage = el('stage');
    const uiPanel = el('ui');
    const probeResult = el('probeResult');
    const ruleWarn = el('ruleWarn');
    const statusBar = el('statusBar');
    const traceModeSel = el('traceMode');
    const powerTypeSel = el('powerType');
    const spawnPowerBtn = el('spawnPower');
    const fxCanvas = el('traceLayer');

    if(LAUNCH_MODE && uiPanel){
      uiPanel.style.display = 'none';
      if(stage){
        stage.style.width = '100vw';
        stage.style.height = '100vh';
      }
      const selectors = [
        '#sliderPanel',
        '#probePanel',
        '#devPanel',
        '.dev-ui',
        '.probe-ui',
        '.config-ui',
        '#configTable'
      ];
      selectors.forEach(function(sel){
        document.querySelectorAll(sel).forEach(function(node){
          node.style.display = 'none';
        });
      });
    }

    const bus = MazeBus.create();
    const EVENTS = bus.events || MazeBus.EVENTS;
    const POWER_TYPES = (MazePower && MazePower.POWER_TYPES) || {
      FIREBALL:'fireball', SUPERBALL:'superball', ROCKET:'rocket'
    };

    function emitCP(cp, msg){
      if(!DEV_LAB_ENABLED) return;
      bus.emit('dev:cp', {cp:cp, msg:msg});
    }
    if(DEV_LAB_ENABLED){
      bus.on('dev:cp', function(info){
        console.log('[DEV LAB][' + info.cp + '] ' + info.msg);
      });
    }

    emitCP('CP0', 'Maze Web — Power-Up Engine Test (S5) shell loaded');
    emitCP('CP1', 'Bus + power module ready');

    const store = MazeStore.create({key:'maze-web-s2-state'});

    const traceState = {mode:'off', pathData:[], lastUpdated:0};
    const powerState = {
      powerUps: [],
      activePower: {type:null, expiresAt:0}
    };

    const input = {
      keys: {left:false, right:false, up:false, down:false},
      padVec: {x:0, y:0}
    };

    let fxCtx = null;
    let fxAnimId = 0;
    let busy = false;
    let traceStartTime = 0;
    let fxFrameTick = 0;
    let cp6Emitted = false;
    let traceRunning = false;
    let traceFrameId = 0;
    const ballTrail = [];
    let levelCompleteLatched = false;

    function clamp(v, min, max){ return Math.max(min, Math.min(max, v)); }

    function debounce(fn, waitMs){
      let timer = 0;
      return function(){
        const args = arguments;
        clearTimeout(timer);
        timer = setTimeout(function(){ fn.apply(null, args); }, waitMs);
      };
    }

    function throttle(fn, waitMs){
      let last = 0;
      return function(){
        const now = Date.now();
        if(now - last < waitMs) return;
        last = now;
        fn.apply(null, arguments);
      };
    }

    function setStatus(msg, kind){
      if(!statusBar) return;
      statusBar.textContent = msg || 'Ready';
      statusBar.dataset.kind = kind || 'info';
    }

    bus.on('ui:status', function(payload){
      setStatus((payload && payload.message) || 'Ready', (payload && payload.kind) || 'info');
    });

    bus.on('ui:progress', function(payload){
      const message = (payload && payload.message) || 'Working...';
      setStatus(message, 'progress');
    });

    bus.on('ui:error', function(payload){
      const message = (payload && payload.message) || 'Unexpected error';
      setStatus(message, 'error');
      console.error('[DEV LAB][UI ERROR]', payload || {});
    });

    function setRule(ok){
      ruleDot.classList.toggle('bad', !ok);
      ruleText.textContent = ok ? 'Gap rule OK' : 'Auto-reduced rings to satisfy min gap';
    }

    function showWarn(msg){
      ruleWarn.style.display = msg ? 'block' : 'none';
      ruleWarn.textContent = msg || '';
    }

    function setProbeUI(pathLabel, status, tSec, hits){
      if(LAUNCH_MODE) return;
      probeResult.innerHTML =
        'Path: <b>' + (pathLabel || '—') + '</b><br>' +
        'Result: <b>' + (status || '—') + '</b> • Time: <b>' + (tSec != null ? tSec.toFixed(2) + 's' : '—') + '</b> • Wall hits: <b>' + (hits != null ? hits : '—') + '</b>';

      if(status && status.indexOf('PASS') >= 0){
        bus.emit('ui:status', {message:'Solved!', kind:'ok'});
      } else if(status && status.indexOf('TIMEOUT') >= 0){
        bus.emit('ui:status', {message:'Probe timeout', kind:'warn'});
      } else if(status && status.indexOf('RUNNING') >= 0){
        if(hits != null && hits > 0){
          bus.emit('ui:status', {message:'Hit wall!', kind:'warn'});
        } else {
          bus.emit('ui:status', {message:'Probe running...', kind:'progress'});
        }
      }
    }

    function getPowerSpeedMultiplier(){
      if(!powerState.activePower.type) return 1;
      return MazePower.getConfig(powerState.activePower.type).speedMultiplier || 1;
    }

    function getControlState(){
      const launchCfg = LevelConfig[Math.max(0, Math.min(LevelConfig.length - 1, currentLevel - 1))] || LevelConfig[0];
      const launchCutPct = clamp(10 + Number(launchCfg.cutouts) * 8, 10, 45);
      return {
        shape: shapeSel.value,
        ratio: ratio.value,
        lvl: LAUNCH_MODE ? String(launchCfg.rings) : lvl.value,
        ball: ball.value,
        wall: wall.value,
        cham: cham.value,
        cut: LAUNCH_MODE ? String(Math.round(launchCutPct)) : cut.value,
        tilt: String((Number(tilt.value) * getPowerSpeedMultiplier()).toFixed(3)),
        seed: seed.value,
        variety: variety.value,
        tunnel: tunnel.value,
        travel: travel.value,
        difficulty: difficulty.value,
        pathMode: pathMode.value,
        dir: dirSel.value,
        probeSize: probeSize.value,
        followSpeed: followSpeed.value,
        showPath: showPath.checked,
        showPad: showPad.checked
      };
    }

    function applyControlState(state){
      if(!state) return;
      if(state.shape != null) shapeSel.value = state.shape;
      if(state.ratio != null) ratio.value = String(state.ratio);
      if(state.lvl != null) lvl.value = String(state.lvl);
      if(state.ball != null) ball.value = String(state.ball);
      if(state.wall != null) wall.value = String(state.wall);
      if(state.cham != null) cham.value = String(state.cham);
      if(state.cut != null) cut.value = String(state.cut);
      if(state.seed != null) seed.value = String(state.seed);
      if(state.variety != null) variety.value = String(state.variety);
      if(state.tunnel != null) tunnel.value = String(state.tunnel);
      if(state.travel != null) travel.value = String(state.travel);
      if(state.difficulty != null) difficulty.value = String(state.difficulty);
      if(state.pathMode != null) pathMode.value = state.pathMode;
      if(state.dir != null) dirSel.value = state.dir;
      if(state.probeSize != null) probeSize.value = String(state.probeSize);
      if(state.followSpeed != null) followSpeed.value = String(state.followSpeed);
      if(state.showPath != null) showPath.checked = !!state.showPath;
      if(state.showPad != null) showPad.checked = !!state.showPad;
    }

    function syncLabels(){
      ratioVal.textContent = Number(ratio.value).toFixed(2);
      lvlVal.textContent = lvl.value;
      ballVal.textContent = ball.value;
      wallVal.textContent = wall.value;
      chamVal.textContent = cham.value;
      cutVal.textContent = cut.value + '%';
      tiltVal.textContent = Number(tilt.value).toFixed(2);
      seedVal.textContent = seed.value;
      varVal.textContent = variety.value;
      tunVal.textContent = tunnel.value;
      travVal.textContent = travel.value;
      diffVal.textContent = difficulty.value;
      probeSizeVal.textContent = Number(probeSize.value).toFixed(2);
      followVal.textContent = followSpeed.value;

      tiltPad.style.display = showPad.checked ? 'flex' : 'none';
      rectControls.classList.toggle('hide', shapeSel.value !== 'rect');

      const bd = Number(ball.value);
      const wt = Number(wall.value);
      if(wt >= bd){
        showWarn('Rule warning: wall thickness is ≥ ball diameter (can cause bouncing/jumps).');
      } else {
        showWarn('');
      }
    }

    const loaded = store.load() || {};
    applyControlState(loaded.controls || loaded);

    if(loaded.trace){
      traceState.mode = loaded.trace.mode || 'off';
      traceState.pathData = Array.isArray(loaded.trace.pathData) ? loaded.trace.pathData : [];
      traceState.lastUpdated = Number(loaded.trace.lastUpdated) || 0;
    }
    if(loaded.powerUps){
      powerState.powerUps = loaded.powerUps.filter(function(p){ return p && p.active !== false; });
    }
    if(loaded.activePower && loaded.activePower.type && loaded.activePower.expiresAt > performance.now()){
      powerState.activePower = {
        type: loaded.activePower.type,
        expiresAt: loaded.activePower.expiresAt
      };
    }

    if(traceModeSel) traceModeSel.value = traceState.mode;
    if(LAUNCH_MODE){
      if(showPath) showPath.checked = false;
      traceState.mode = 'off';
      if(traceModeSel) traceModeSel.value = 'off';
    }

    function persist(){
      const ballState = (typeof engine.getBallState === 'function') ? engine.getBallState() : null;
      const solved = (probeResult.textContent || '').indexOf('PASS') >= 0;
      store.save({
        controls: getControlState(),
        seed: seed.value,
        mazeSize: lvl.value,
        difficulty: difficulty.value,
        solved: solved,
        player: ballState,
        trace: {
          mode: traceState.mode,
          pathData: traceState.pathData,
          lastUpdated: traceState.lastUpdated
        },
        powerUps: powerState.powerUps,
        activePower: powerState.activePower,
        updatedAt: Date.now()
      });
    }

    function setBusy(nextBusy, message){
      busy = !!nextBusy;
      const actionButtons = [el('buildPath'), el('runProbe'), el('stopProbe'), el('rebuild'), el('resetBall'), spawnPowerBtn];
      const controls = [
        shapeSel, ratio, lvl, ball, wall, cham, cut, tilt, showPad, seed,
        variety, tunnel, travel, difficulty, probeSize, followSpeed, showPath,
        pathMode, dirSel, traceModeSel, powerTypeSel
      ].concat(actionButtons);
      controls.forEach(function(node){
        if(!node) return;
        node.disabled = busy;
        node.classList.toggle('disabled', busy);
      });
      stage.classList.toggle('is-busy', busy);
      if(busy){
        bus.emit('ui:progress', {message: message || 'Generating...'});
      } else {
        bus.emit('ui:status', {message:'Ready', kind:'info'});
      }
    }

    const engine = MazeEngine.create({
      Matter: global.Matter,
      stage: stage,
      bus: bus,
      getConfig: getControlState,
      getInput: function(){ return input; },
      onProbeUI: setProbeUI,
      onRule: setRule,
      onWarn: showWarn,
      onDetails: function(html){ detailsEl.innerHTML = html; },
      onUsedRings: function(text){ usedRingsEl.textContent = text; }
    });

    function setTraceMode(mode){
      const nextMode = (mode === 'solution' || mode === 'predictive') ? mode : 'off';
      traceState.mode = nextMode;
      if(traceModeSel) traceModeSel.value = nextMode;
      bus.emit(EVENTS.TRACE_MODE_CHANGED, {mode:nextMode, at:Date.now()});
      if(nextMode === 'off'){
        traceState.pathData = [];
        traceState.lastUpdated = Date.now();
        bus.emit(EVENTS.TRACE_CLEARED, {mode:'off', at:traceState.lastUpdated});
        bus.emit('ui:status', {message:'Trace off', kind:'info'});
      } else {
        requestTraceUpdate();
      }
      persist();
    }

    function requestTraceUpdate(){
      if(traceState.mode === 'off') return;
      if(typeof engine.computeTracePath !== 'function') return;
      const from = (typeof engine.getBallState === 'function') ? engine.getBallState() : null;
      const points = engine.computeTracePath({
        mode: traceState.mode,
        from: from ? {x:from.x, y:from.y} : null
      }) || [];
      traceState.pathData = points;
      traceState.lastUpdated = Date.now();
      bus.emit(EVENTS.TRACE_UPDATE, {
        mode: traceState.mode,
        pathData: traceState.pathData,
        at: traceState.lastUpdated
      });
      persist();
    }

    function powerDuration(type){
      return MazePower.getDuration(type);
    }

    function deactivatePower(){
      if(!powerState.activePower.type) return;
      const oldType = powerState.activePower.type;
      powerState.activePower = {type:null, expiresAt:0};
      bus.emit(EVENTS.POWER_DEACTIVATED, {type:oldType, at:performance.now()});
      emitCP('CP4', 'Power deactivated/expired');
      bus.emit('ui:status', {message:'Power expired', kind:'info'});
      persist();
    }

    function activatePower(type){
      const duration = powerDuration(type);
      powerState.activePower = {
        type: type,
        expiresAt: performance.now() + duration
      };
      bus.emit(EVENTS.POWER_ACTIVATED, {type:type, expiresAt:powerState.activePower.expiresAt});
      emitCP('CP4', 'Power activated: ' + type);
      bus.emit('ui:status', {message:'Power up: ' + type, kind:'ok'});
      persist();
    }

    function updatePowerState(time){
      if(powerState.activePower.type && time > powerState.activePower.expiresAt){
        deactivatePower();
      }
    }

    function projectToMedial(pos){
      if(!pos || !traceState.pathData || traceState.pathData.length === 0) return pos;
      let closest = traceState.pathData[0];
      let bestDist = Infinity;
      for(const p of traceState.pathData){
        const dx = p.x - pos.x;
        const dy = p.y - pos.y;
        const d = dx*dx + dy*dy;
        if(d < bestDist){
          bestDist = d;
          closest = p;
        }
      }
      return {x:closest.x, y:closest.y};
    }

    function sanitizePoint(p){
      if(!p || !isFinite(p.x) || !isFinite(p.y)) return null;
      return {x:Number(p.x), y:Number(p.y)};
    }

    function spawnPower(type, position, shouldPersist){
      const pos = sanitizePoint(position);
      if(!pos) return null;
      const power = MazePower.createPower(type, pos);
      powerState.powerUps.push(power);
      bus.emit(EVENTS.POWER_SPAWNED, {power:power});
      if(shouldPersist !== false) persist();
      return power;
    }

    function clearPowers(){
      powerState.powerUps = [];
      deactivatePower();
    }

    function spawnSeededPowerUps(){
      if(!traceState.pathData || traceState.pathData.length < 12) return;
      const valid = traceState.pathData.slice(4, Math.max(5, traceState.pathData.length - 4));
      if(valid.length === 0) return;
      powerState.powerUps = [];

      const outerRings = Math.max(1, (parseInt(usedRingsEl.textContent || '1', 10) || 1) - 1);
      const count = Math.min(outerRings, 12);
      const typeList = [POWER_TYPES.FIREBALL, POWER_TYPES.SUPERBALL, POWER_TYPES.ROCKET];
      for(let i=0;i<count;i++){
        const idx = MazePower.seededIndex(seed.value, i * 7919 + count * 17, valid.length);
        const pick = valid[idx];
        const type = typeList[i % typeList.length];
        if(pick) spawnPower(type, pick, false);
      }
      emitCP('CP5', 'DevLab powers spawned: ' + powerState.powerUps.length);
      persist();
    }

    function updatePowerPickup(){
      const ballState = (typeof engine.getBallState === 'function') ? engine.getBallState() : null;
      if(!ballState) return;
      const pickupRadius = 16;
      for(const p of powerState.powerUps){
        if(!p.active) continue;
        const dx = p.position.x - ballState.x;
        const dy = p.position.y - ballState.y;
        if((dx*dx + dy*dy) <= pickupRadius*pickupRadius){
          p.active = false;
          activatePower(p.type);
          bus.emit(EVENTS.POWER_COLLECTED, {power:p, at:performance.now()});
          emitCP('CP5', 'Power collected: ' + p.type);
        }
      }
      powerState.powerUps = powerState.powerUps.filter(function(p){ return p.active; });
    }

    function resizeFxCanvas(){
      if(!fxCanvas) return;
      const dpr = Math.max(1, global.devicePixelRatio || 1);
      const rect = fxCanvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      fxCanvas.width = Math.max(1, Math.floor(w * dpr));
      fxCanvas.height = Math.max(1, Math.floor(h * dpr));
      fxCanvas.style.width = w + 'px';
      fxCanvas.style.height = h + 'px';
      fxCtx = fxCanvas.getContext('2d');
      if(fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawGlowPoint(x, y, alpha, rgb, radius){
      if(!fxCtx) return;
      const r = radius || 6;
      const color = rgb || '122,255,255';
      const gradient = fxCtx.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
      gradient.addColorStop(1, 'rgba(' + color + ',0)');
      fxCtx.fillStyle = gradient;
      fxCtx.beginPath();
      fxCtx.arc(x, y, r, 0, Math.PI * 2);
      fxCtx.fill();
    }

    function renderTraceSweep(ts){
      if(traceState.mode === 'off') return;
      const path = traceState.pathData;
      if(!Array.isArray(path) || path.length === 0) return;
      if(!traceStartTime) traceStartTime = ts;
      const elapsed = (ts - traceStartTime) / 1000;
      const speed = 60;
      const tailLength = 24;
      const head = Math.floor(elapsed * speed) % path.length;
      const color = (traceState.mode === 'predictive') ? '255,212,106' : '122,255,255';
      for(let i=0;i<path.length;i++){
        const p = path[i];
        const distance = (head - i + path.length) % path.length;
        if(distance < tailLength){
          const alpha = 1 - (distance / tailLength);
          drawGlowPoint(p.x, p.y, alpha * 0.95, color, 6);
        }
      }
    }

    function renderPowerUps(ts){
      const t = ts / 1000;
      for(const p of powerState.powerUps){
        if(!p.active) continue;
        const cfg = MazePower.getConfig(p.type);
        const floatOffset = Math.sin(t * 2 + (p.id.length % 11)) * 3;
        const pulse = 0.6 + Math.sin((t + p.position.x * 0.01) * 4.0) * 0.25;
        drawGlowPoint(p.position.x, p.position.y + floatOffset, clamp(pulse, 0.2, 0.95), cfg.color, 8);
      }
    }

    function drawBallAura(ballState, rgb, ballRadius){
      if(!fxCtx) return;
      const radius = ballRadius * 1.4;
      const gradient = fxCtx.createRadialGradient(ballState.x, ballState.y, 0, ballState.x, ballState.y, radius);
      gradient.addColorStop(0, 'rgba(' + rgb + ',0.62)');
      gradient.addColorStop(1, 'rgba(' + rgb + ',0)');
      fxCtx.save();
      fxCtx.globalCompositeOperation = 'lighter';
      fxCtx.fillStyle = gradient;
      fxCtx.beginPath();
      fxCtx.arc(ballState.x, ballState.y, radius, 0, Math.PI * 2);
      fxCtx.fill();
      fxCtx.restore();
    }

    function renderBallEffects(ts){
      const ballState = (typeof engine.getBallState === 'function') ? engine.getBallState() : null;
      if(!ballState) return;

      const activeType = powerState.activePower.type;
      if(!activeType) return;

      const cfg = MazePower.getConfig(activeType);
      const base = Number(ball.value) / 2;

      ballTrail.push({x:ballState.x, y:ballState.y, t:ts});
      while(ballTrail.length > cfg.trailLen) ballTrail.shift();

      for(let i=0;i<ballTrail.length;i++){
        const p = ballTrail[i];
        const alpha = (i + 1) / ballTrail.length * 0.45;
        drawGlowPoint(p.x, p.y, alpha, cfg.color, 4 + i * 0.2);
      }

      drawBallAura(ballState, cfg.color, base);

      if(activeType === POWER_TYPES.SUPERBALL){
        drawGlowPoint(ballState.x, ballState.y, 0.6, '220,255,255', base * 1.3);
      }
    }

    function drawBackground(){}
    function drawMaze(){}
    function drawBall(){}
    function drawUI(){}

    function runFxFrame(ts){
      if(AppState !== APP_STATES.PLAY){
        if(AppState === APP_STATES.GREETING){
          renderGreetingScreen();
        } else {
          renderHomeScreen();
        }
        traceFrameId = requestAnimationFrame(runFxFrame);
        return;
      }
      if(!fxCtx || !fxCanvas){
        traceFrameId = requestAnimationFrame(runFxFrame);
        return;
      }
      fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);

      updatePowerState(performance.now());
      updatePowerPickup();
      if(!levelCompleteLatched && typeof engine.hasReachedCenter === 'function' && engine.hasReachedCenter()){
        levelCompleteLatched = true;
        bus.emit('ui:status', {message:'Level complete', kind:'ok'});
        setAppState(APP_STATES.GREETING);
        traceFrameId = requestAnimationFrame(runFxFrame);
        return;
      }

      const ballState = (typeof engine.getBallState === 'function') ? engine.getBallState() : null;
      const activeType = powerState.activePower.type;
      if(ballState && (activeType === POWER_TYPES.ROCKET || activeType === POWER_TYPES.SUPERBALL) && typeof engine.setBallState === 'function'){
        const snapped = projectToMedial({x:ballState.x, y:ballState.y});
        if(snapped){
          engine.setBallState({
            x: snapped.x,
            y: snapped.y,
            vx: ballState.vx,
            vy: ballState.vy,
            a: ballState.a,
            av: ballState.av
          });
        }
      }

      // Enforced render order
      drawBackground();
      drawMaze();
      renderTraceSweep(ts);
      renderPowerUps(ts);
      drawBall();
      renderBallEffects(ts);
      drawUI();
      renderPlayHUD();

      fxFrameTick++;
      if(!cp6Emitted && fxFrameTick > 10){
        emitCP('CP6', 'FX render loop stable');
        cp6Emitted = true;
      }

      traceFrameId = requestAnimationFrame(runFxFrame);
    }

    function startTraceLoop(){
      if(traceRunning) return;
      traceRunning = true;
      if(traceFrameId) cancelAnimationFrame(traceFrameId);
      traceFrameId = requestAnimationFrame(runFxFrame);
    }

    function renderHomeScreen() {
      if(!fxCtx || !fxCanvas) return;
      const rect = fxCanvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      fxCtx.clearRect(0, 0, w, h);

      fxCtx.fillStyle = '#0f1220';
      fxCtx.fillRect(0, 0, w, h);

      fxCtx.fillStyle = '#ffffff';
      fxCtx.font = 'bold 48px sans-serif';
      fxCtx.textAlign = 'center';
      fxCtx.fillText('Maze', w / 2, h / 2 - 60);

      fxCtx.font = '18px sans-serif';
      fxCtx.fillStyle = '#aab';
      fxCtx.fillText('Levels 1-5', w / 2, h / 2 - 20);

      fxCtx.fillStyle = '#4CAF50';
      fxCtx.fillRect(w / 2 - 80, h / 2 + 10, 160, 50);

      fxCtx.fillStyle = '#ffffff';
      fxCtx.font = 'bold 20px sans-serif';
      fxCtx.fillText('Play', w / 2, h / 2 + 43);
    }

    function renderPlayHUD(){
      if(!fxCtx) return;
      const w = canvasW();

      fxCtx.fillStyle = '#ffcc00';
      fxCtx.font = 'bold 18px sans-serif';
      fxCtx.textAlign = 'center';
      fxCtx.strokeStyle = '#000000';
      fxCtx.lineWidth = 3;
      fxCtx.strokeText('Level ' + currentLevel, w / 2, 32);
      fxCtx.fillText('Level ' + currentLevel, w / 2, 30);

      fxCtx.fillStyle = '#ffffff';
      fxCtx.fillRect(15, 15, 60, 30);

      fxCtx.fillStyle = '#000000';
      fxCtx.font = '14px sans-serif';
      fxCtx.textAlign = 'center';
      fxCtx.fillText('Home', 45, 35);
    }

    function renderGreetingScreen(){
      if(!fxCtx) return;
      const w = canvasW();
      const h = canvasH();

      fxCtx.clearRect(0, 0, w, h);
      fxCtx.fillStyle = '#0f1220';
      fxCtx.fillRect(0, 0, w, h);

      fxCtx.fillStyle = '#ffffff';
      fxCtx.textAlign = 'center';
      fxCtx.font = 'bold 32px sans-serif';

      if(currentLevel < 5){
        fxCtx.fillText('Level Complete', w / 2, h / 2 - 40);
      } else {
        fxCtx.fillText('You mastered the Maze', w / 2, h / 2 - 40);
      }

      fxCtx.font = '18px sans-serif';

      if(currentLevel < 5){
        fxCtx.fillStyle = '#4CAF50';
        fxCtx.fillRect(w / 2 - 80, h / 2, 160, 45);
        fxCtx.fillStyle = '#ffffff';
        fxCtx.fillText('Next Level', w / 2, h / 2 + 30);

        fxCtx.fillStyle = '#888';
        fxCtx.fillRect(w / 2 - 80, h / 2 + 60, 160, 40);
        fxCtx.fillStyle = '#ffffff';
        fxCtx.fillText('Replay', w / 2, h / 2 + 85);
      } else {
        fxCtx.fillStyle = '#4CAF50';
        fxCtx.fillRect(w / 2 - 80, h / 2, 160, 45);
        fxCtx.fillStyle = '#ffffff';
        fxCtx.fillText('Back to Home', w / 2, h / 2 + 30);
      }
    }

    function canvasW(){ return fxCanvas ? fxCanvas.getBoundingClientRect().width : 0; }
    function canvasH(){ return fxCanvas ? fxCanvas.getBoundingClientRect().height : 0; }
    function getCanvasPoint(e){
      const rect = fxCanvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }

    function buildAndRestore(optionalPlayer){
      if(busy) return;
      setBusy(true, 'Generating...');
      requestAnimationFrame(function(){
        engine.build();
        if(optionalPlayer && typeof engine.setBallState === 'function'){
          engine.setBallState(optionalPlayer);
          bus.emit('ui:status', {message:'State restored', kind:'ok'});
        }
        setBusy(false);
        requestTraceUpdate();
        spawnSeededPowerUps();
        persist();
      });
    }

    function initMaze(config, optionalPlayer){
      const cfg = config || {};
      if(isFinite(cfg.rings)) lvl.value = String(cfg.rings);
      if(isFinite(cfg.cutouts)){
        const cutPct = clamp(10 + Number(cfg.cutouts) * 8, 10, 45);
        cut.value = String(Math.round(cutPct));
      }
      syncLabels();
      buildAndRestore(optionalPlayer || null);
    }

    function loadCurrentLevel() {
      levelCompleteLatched = false;
      if(LAUNCH_MODE){
        buildAndRestore(null);
        return;
      }
      const config = LevelConfig[currentLevel - 1] || LevelConfig[0];
      initMaze({
        rings: config.rings,
        cutouts: config.cutouts
      });
    }

    const debouncedRebuild = debounce(function(){ buildAndRestore(null); }, 120);

    [shapeSel, ratio, lvl, ball, wall, cham, cut, tilt, showPad, seed,
      variety, tunnel, travel, difficulty, probeSize, followSpeed, showPath,
      pathMode, dirSel]
      .forEach(function(node){
        node.addEventListener('input', function(){
          syncLabels();
          debouncedRebuild();
          persist();
        });
      });

    if(traceModeSel && !LAUNCH_MODE){
      traceModeSel.addEventListener('change', function(){ setTraceMode(traceModeSel.value); });
    }

    if(spawnPowerBtn && !LAUNCH_MODE){
      spawnPowerBtn.addEventListener('click', function(){
        if(!traceState.pathData || traceState.pathData.length === 0){
          requestTraceUpdate();
        }
        if(!traceState.pathData || traceState.pathData.length === 0) return;
        const idx = MazePower.seededIndex(seed.value, Date.now(), traceState.pathData.length);
        const p = traceState.pathData[idx];
        spawnPower(powerTypeSel ? powerTypeSel.value : POWER_TYPES.FIREBALL, p, true);
        emitCP('CP5', 'Manual power spawned');
      });
    }

    function markButtonInteractions(node){
      if(!node) return;
      node.addEventListener('pointerdown', function(){ node.classList.add('active'); });
      node.addEventListener('pointerup', function(){ node.classList.remove('active'); });
      node.addEventListener('pointercancel', function(){ node.classList.remove('active'); });
      node.addEventListener('mouseleave', function(){ node.classList.remove('active'); });
    }

    if(!LAUNCH_MODE){
      [el('buildPath'), el('runProbe'), el('stopProbe'), el('rebuild'), el('resetBall'), spawnPowerBtn].forEach(markButtonInteractions);

      el('buildPath').addEventListener('click', function(){
        if(busy) return;
        bus.emit('ui:status', {message:'Building path...', kind:'progress'});
        engine.buildPath();
        requestTraceUpdate();
        persist();
      });

      el('runProbe').addEventListener('click', function(){
        if(busy) return;
        bus.emit('ui:status', {message:'Probe started', kind:'progress'});
        engine.runProbe();
        requestTraceUpdate();
        persist();
      });

      el('stopProbe').addEventListener('click', function(){
        engine.stopProbe();
        bus.emit('ui:status', {message:'Probe stopped', kind:'warn'});
        requestTraceUpdate();
        persist();
      });

      el('rebuild').addEventListener('click', function(){ buildAndRestore(null); });

      el('resetBall').addEventListener('click', function(){
        engine.resetBall();
        bus.emit('ui:status', {message:'Ball reset', kind:'info'});
        requestTraceUpdate();
        persist();
      });
    }

    const throttledKeyUpdate = throttle(function(e, pressed){
      const k = e.key.toLowerCase();
      if(k === 'arrowleft' || k === 'a') input.keys.left = pressed;
      if(k === 'arrowright' || k === 'd') input.keys.right = pressed;
      if(k === 'arrowup' || k === 'w') input.keys.up = pressed;
      if(k === 'arrowdown' || k === 's') input.keys.down = pressed;
    }, 8);

    global.addEventListener('keydown', function(e){ throttledKeyUpdate(e, true); });
    global.addEventListener('keyup', function(e){ throttledKeyUpdate(e, false); });

    let padActive = false;
    const padRadius = 44;
    function setKnob(x,y){ knob.style.transform = 'translate(' + x + 'px, ' + y + 'px)'; }

    function pointerToPad(e){
      const rect = tiltPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const px = (e.touches ? e.touches[0].clientX : e.clientX);
      const py = (e.touches ? e.touches[0].clientY : e.clientY);
      let dx = px - cx;
      let dy = py - cy;
      const mag = Math.hypot(dx, dy);
      if(mag > padRadius){
        dx = dx / mag * padRadius;
        dy = dy / mag * padRadius;
      }
      input.padVec.x = dx / padRadius;
      input.padVec.y = dy / padRadius;
      setKnob(dx, dy);
    }

    function padDown(e){ padActive = true; pointerToPad(e); }
    function padMove(e){ if(!padActive) return; pointerToPad(e); if(e.preventDefault) e.preventDefault(); }
    function padUp(){
      padActive = false;
      input.padVec.x = 0;
      input.padVec.y = 0;
      setKnob(0, 0);
    }

    tiltPad.addEventListener('pointerdown', padDown);
    global.addEventListener('pointermove', padMove, {passive:false});
    global.addEventListener('pointerup', padUp);
    tiltPad.addEventListener('touchstart', padDown, {passive:false});
    global.addEventListener('touchmove', padMove, {passive:false});
    global.addEventListener('touchend', padUp);

    global.addEventListener('resize', debounce(function(){
      resizeFxCanvas();
      if(AppState === APP_STATES.HOME){
        renderHomeScreen();
        return;
      }
      if(AppState === APP_STATES.GREETING){
        renderGreetingScreen();
        return;
      }
      if(busy) return;
      buildAndRestore((typeof engine.getBallState === 'function') ? engine.getBallState() : null);
    }, 180));

    if(fxCanvas){
      fxCanvas.addEventListener('pointerdown', function(e) {
        const point = getCanvasPoint(e);
        const x = point.x;
        const y = point.y;

        if (AppState === APP_STATES.PLAY) {
          if (x >= 15 && x <= 75 && y >= 15 && y <= 45) {
            e.preventDefault();
            setAppState(APP_STATES.HOME);
            return;
          }
          return;
        }

        if (AppState === APP_STATES.GREETING) {
          const w = canvasW();
          const h = canvasH();

          if (currentLevel < 5) {
            if (x >= w/2 - 80 && x <= w/2 + 80 && y >= h/2 && y <= h/2 + 45) {
              e.preventDefault();
              currentLevel++;
              loadCurrentLevel();
              setAppState(APP_STATES.PLAY);
              return;
            }

            if (x >= w/2 - 80 && x <= w/2 + 80 && y >= h/2 + 60 && y <= h/2 + 100) {
              e.preventDefault();
              loadCurrentLevel();
              setAppState(APP_STATES.PLAY);
              return;
            }
            return;
          }

          if (currentLevel === 5) {
            if (x >= w/2 - 80 && x <= w/2 + 80 && y >= h/2 && y <= h/2 + 45) {
              e.preventDefault();
              currentLevel = 1;
              setAppState(APP_STATES.HOME);
              return;
            }
          }
          return;
        }

        if (AppState !== APP_STATES.HOME) return;

        const w = canvasW();
        const h = canvasH();
        const btnX = w / 2 - 80;
        const btnY = h / 2 + 10;

        if (
          x >= btnX &&
          x <= btnX + 160 &&
          y >= btnY &&
          y <= btnY + 50
        ) {
          e.preventDefault();
          currentLevel = 1;
          loadCurrentLevel();
          setAppState(APP_STATES.PLAY);
        }
      }, {passive:false});
    }

    if(global.matchMedia && global.matchMedia('(pointer: coarse)').matches){
      document.body.classList.add('is-touch');
      bus.emit('ui:status', {message:'Touch mode active', kind:'info'});
    }

    emitCP('CP2', 'Power system isolated from engine core');

    if(powerState.activePower.type && powerState.activePower.expiresAt <= performance.now()){
      powerState.activePower = {type:null, expiresAt:0};
    }
    emitCP('CP3', 'Store restore validated for activePower');

    resizeFxCanvas();
    syncLabels();
    setAppState(APP_STATES.HOME);

    if(loaded && loaded.solved){
      bus.emit('ui:status', {message:'Last session: solved', kind:'ok'});
    }

    setTraceMode(LAUNCH_MODE ? 'off' : traceState.mode);

    startTraceLoop();
    if(LAUNCH_MODE){
      document.addEventListener('gesturestart', function(e){ e.preventDefault(); }, {passive:false});
    }

    global.setInterval(function(){
      if(busy) return;
      requestTraceUpdate();
      persist();
    }, 450);

    global.addEventListener('beforeunload', function(){ persist(); });
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', initMazeController);
  } else {
    initMazeController();
  }
})(window);
