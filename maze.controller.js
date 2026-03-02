(function(global){
  function initMazeController(){
    const el = function(id){ return document.getElementById(id); };
    const APP_STATES = {
      HOME: 'HOME',
      PLAY: 'PLAY',
      GREETING: 'GREETING'
    };
    const LevelConfig = [
      { level: 1, rings: 4, cutouts: 1 },
      { level: 2, rings: 5, cutouts: 2 },
      { level: 3, rings: 6, cutouts: 2 },
      { level: 4, rings: 7, cutouts: 3 },
      { level: 5, rings: 8, cutouts: 3 }
    ];
    const LevelSpawnConfig = {
      1: [
        { angleDeg: 220, radiusFactor: 0.85 },
        { angleDeg: 260, radiusFactor: 0.82 }
      ],
      2: [
        { angleDeg: 210, radiusFactor: 0.84 },
        { angleDeg: 250, radiusFactor: 0.80 }
      ],
      3: [
        { angleDeg: 240, radiusFactor: 0.78 },
        { angleDeg: 300, radiusFactor: 0.75 }
      ],
      4: [
        { angleDeg: 200, radiusFactor: 0.83 },
        { angleDeg: 260, radiusFactor: 0.82 }
      ],
      5: [
        { angleDeg: 230, radiusFactor: 0.88 },
        { angleDeg: 280, radiusFactor: 0.85 }
      ]
    };
    const SPAWN_DEBUG = true;
    let AppState = APP_STATES.PLAY;
    let currentLevel = 1;
    let levelTransitioning = false;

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
    const probeResult = el('probeResult');
    const ruleWarn = el('ruleWarn');

    const bus = MazeBus.create();
    bus.on('dev:cp', function(info){
      console.log('[DEV LAB][' + info.cp + '] ' + info.msg);
    });
    bus.emit('dev:cp', {cp:'CP0', msg:'UI shell loaded'});

    bus.emit('dev:cp', {cp:'CP1', msg:'Event bus ready'});

    const store = MazeStore.create({key:'maze-web-s1-state'});
    bus.emit('dev:cp', {cp:'CP2', msg:'Store ready'});

    function clamp(v, min, max){
      return Math.max(min, Math.min(max, v));
    }

    function getControlState(){
      return {
        shape: shapeSel.value,
        ratio: ratio.value,
        lvl: lvl.value,
        ball: ball.value,
        wall: wall.value,
        cham: cham.value,
        cut: cut.value,
        tilt: tilt.value,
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
      if(state.tilt != null) tilt.value = String(state.tilt);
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

    function setRule(ok){
      ruleDot.classList.toggle('bad', !ok);
      ruleText.textContent = ok ? 'Gap rule OK' : 'Auto-reduced rings to satisfy min gap';
    }

    function showWarn(msg){
      ruleWarn.style.display = msg ? 'block' : 'none';
      ruleWarn.textContent = msg || '';
    }

    function setProbeUI(pathLabel, status, tSec, hits){
      probeResult.innerHTML =
        'Path: <b>' + (pathLabel || '—') + '</b><br>' +
        'Result: <b>' + (status || '—') + '</b> • Time: <b>' + (tSec != null ? tSec.toFixed(2) + 's' : '—') + '</b> • Wall hits: <b>' + (hits != null ? hits : '—') + '</b>';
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

    const loaded = store.load();
    applyControlState(loaded);
    if(loaded && isFinite(loaded.currentLevel)){
      currentLevel = Math.max(1, Math.min(5, Number(loaded.currentLevel)));
    }

    const input = {
      keys: {left:false, right:false, up:false, down:false},
      padVec: {x:0, y:0}
    };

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
    bus.emit('dev:cp', {cp:'CP3', msg:'Engine ready'});

    function persist(){
      const state = getControlState();
      state.currentLevel = currentLevel;
      store.save(state);
    }

    function setAppState(state){
      AppState = state;
      console.log('AppState:', state);
    }

    function loadCurrentLevel(){
      const config = LevelConfig[currentLevel - 1] || LevelConfig[0];
      lvl.value = String(config.rings);
      cut.value = String(clamp(10 + Number(config.cutouts) * 8, 10, 45));
      syncLabels();
      engine.build();
      engine.buildPath();
      const options = LevelSpawnConfig[currentLevel] || LevelSpawnConfig[1];
      if(typeof engine.setSpawnDebug === 'function'){
        engine.setSpawnDebug({
          enabled: SPAWN_DEBUG,
          level: currentLevel,
          options: options
        });
      }
      const choice = options[Math.floor(Math.random() * options.length)];
      if(typeof engine.spawnBallByPolar === 'function'){
        engine.spawnBallByPolar(choice.angleDeg, choice.radiusFactor);
      } else if(typeof engine.spawnBallFromTrace === 'function'){
        engine.spawnBallFromTrace();
      }
      persist();
      bus.emit('dev:cp', {cp:'CP5', msg:'Level ' + currentLevel + ' loaded'});
    }

    var bindControls = [
      shapeSel, ratio, lvl, ball, wall, cham, cut, tilt, showPad, seed,
      variety, tunnel, travel, difficulty, probeSize, followSpeed, showPath,
      pathMode, dirSel
    ];

    bindControls.forEach(function(node){
      node.addEventListener('input', function(){
        syncLabels();
        engine.build();
        if(typeof engine.spawnBallFromTrace === 'function'){
          engine.spawnBallFromTrace();
        }
        persist();
      });
    });

    el('buildPath').addEventListener('click', function(){ engine.buildPath(); persist(); });
    el('runProbe').addEventListener('click', function(){ engine.runProbe(); });
    el('stopProbe').addEventListener('click', function(){ engine.stopProbe(); });
    el('rebuild').addEventListener('click', function(){ engine.build(); persist(); });
    el('resetBall').addEventListener('click', function(){ engine.resetBall(); });

    window.addEventListener('keydown', function(e){
      var k = e.key.toLowerCase();
      if(k === 'arrowleft' || k === 'a') input.keys.left = true;
      if(k === 'arrowright' || k === 'd') input.keys.right = true;
      if(k === 'arrowup' || k === 'w') input.keys.up = true;
      if(k === 'arrowdown' || k === 's') input.keys.down = true;
    });

    window.addEventListener('keyup', function(e){
      var k = e.key.toLowerCase();
      if(k === 'arrowleft' || k === 'a') input.keys.left = false;
      if(k === 'arrowright' || k === 'd') input.keys.right = false;
      if(k === 'arrowup' || k === 'w') input.keys.up = false;
      if(k === 'arrowdown' || k === 's') input.keys.down = false;
    });

    var padActive = false;
    var padRadius = 44;

    function setKnob(x,y){
      knob.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
    }

    function pointerToPad(e){
      var rect = tiltPad.getBoundingClientRect();
      var cx = rect.left + rect.width/2;
      var cy = rect.top + rect.height/2;
      var px = (e.touches ? e.touches[0].clientX : e.clientX);
      var py = (e.touches ? e.touches[0].clientY : e.clientY);
      var dx = px - cx;
      var dy = py - cy;
      var mag = Math.hypot(dx,dy);
      if(mag > padRadius){
        dx = dx/mag * padRadius;
        dy = dy/mag * padRadius;
      }
      input.padVec.x = dx / padRadius;
      input.padVec.y = dy / padRadius;
      setKnob(dx,dy);
    }

    function padDown(e){ padActive = true; pointerToPad(e); }
    function padMove(e){ if(!padActive) return; pointerToPad(e); if(e.preventDefault) e.preventDefault(); }
    function padUp(){
      padActive = false;
      input.padVec.x = 0;
      input.padVec.y = 0;
      setKnob(0,0);
    }

    tiltPad.addEventListener('mousedown', padDown);
    window.addEventListener('mousemove', padMove);
    window.addEventListener('mouseup', padUp);
    tiltPad.addEventListener('touchstart', padDown, {passive:false});
    window.addEventListener('touchmove', padMove, {passive:false});
    window.addEventListener('touchend', padUp);

    window.addEventListener('resize', function(){ loadCurrentLevel(); });

    function checkLevelComplete(){
      if(AppState !== APP_STATES.PLAY || levelTransitioning) return;
      if(typeof engine.hasReachedCenter !== 'function') return;
      if(!engine.hasReachedCenter()) return;

      levelTransitioning = true;
      setAppState(APP_STATES.GREETING);
      setProbeUI('Manual Play', 'LEVEL COMPLETE', null, null);

      setTimeout(function(){
        if(currentLevel < 5){
          currentLevel++;
          loadCurrentLevel();
          setAppState(APP_STATES.PLAY);
        } else {
          currentLevel = 1;
          loadCurrentLevel();
          setAppState(APP_STATES.PLAY);
        }
        levelTransitioning = false;
      }, 280);
    }

    function runGameLoop(){
      checkLevelComplete();
      requestAnimationFrame(runGameLoop);
    }

    bus.emit('dev:cp', {cp:'CP4', msg:'Controller bindings ready'});

    syncLabels();
    setAppState(APP_STATES.PLAY);
    loadCurrentLevel();
    bus.emit('dev:cp', {cp:'CP5', msg:'Initial maze build complete'});
    runGameLoop();

    bus.emit('dev:cp', {cp:'CP6', msg:'Ready for guided probe run'});
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', initMazeController);
  } else {
    initMazeController();
  }
})(window);
