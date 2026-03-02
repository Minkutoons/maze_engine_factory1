(function(global){
  function createMazeEngine(options){
    const MatterLib = options.Matter || global.Matter;
    const stage = options.stage;
    const bus = options.bus;
    const getConfig = options.getConfig;
    const getInput = options.getInput;

    const onProbeUI = options.onProbeUI || function(){};
    const onRule = options.onRule || function(){};
    const onWarn = options.onWarn || function(){};
    const onDetails = options.onDetails || function(){};
    const onUsedRings = options.onUsedRings || function(){};

    if(!MatterLib) throw new Error('Matter.js missing');
    if(!stage) throw new Error('Stage element missing');

    const Engine = MatterLib.Engine;
    const Render = MatterLib.Render;
    const Runner = MatterLib.Runner;
    const Bodies = MatterLib.Bodies;
    const Body = MatterLib.Body;
    const Composite = MatterLib.Composite;
    const Events = MatterLib.Events;
    const Query = MatterLib.Query;

    const engine = Engine.create();
    engine.world.gravity.scale = 0.0018;

    let render;
    let runner;
    let ballBody = null;
    let probeBody = null;
    let centerSensor = null;

    let ringMeta = [];
    let cached = {cx:0, cy:0, outerSize:0, usedRings:0, shape:'circle'};

    let pathPoints = [];
    let pathName = '—';

    let probeRunning = false;
    let probeStartMs = 0;
    let probeWallHits = 0;
    let probeWaypointIdx = 0;

    function mulberry32(a){
      return function(){
        let t = a += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    function clamp(v,min,max){ return Math.max(min, Math.min(max, v)); }
    function wrapIdx(i,n){ return ((i%n)+n)%n; }
    function circDist(a,b,n){ const d = Math.abs(a-b); return Math.min(d, n-d); }
    function randInt(rng, n){ return Math.floor(rng()*n); }
    function getCSS(varName){ return getComputedStyle(document.documentElement).getPropertyValue(varName).trim(); }
    function lerp(a,b,t){ return a + (b-a)*t; }
    function dist(a,b){ return Math.hypot(a.x-b.x, a.y-b.y); }
    function angleOf(p, cx, cy){ return Math.atan2(p.y-cy, p.x-cx); }
    function normAng(a){
      while(a <= -Math.PI) a += 2*Math.PI;
      while(a > Math.PI) a -= 2*Math.PI;
      return a;
    }
    function angDelta(from, to, cw){
      let d = normAng(to - from);
      if(cw){
        if(d > 0) d = d - 2*Math.PI;
      } else {
        if(d < 0) d = d + 2*Math.PI;
      }
      return d;
    }

    function chooseCenterCutPos(rng, positionsN){ return randInt(rng, positionsN); }

    function pickCutoutsForRing(params){
      const rng = params.rng;
      const positionsN = params.positionsN;
      const ringIndex = params.ringIndex;
      const centerPos = params.centerPos;
      const prevPair = params.prevPair;
      const diff = params.diff;
      const varAmt = params.varAmt;
      const tunAmt = params.tunAmt;
      const travAmt = params.travAmt;

      const stepBase = 1 + Math.floor((positionsN-1) * 0.25);
      const stepJitter = Math.floor((varAmt/100) * Math.max(1, Math.floor(positionsN/3)));
      const step = wrapIdx(stepBase + randInt(rng, stepJitter+1), positionsN);

      const desired1 = wrapIdx(centerPos + step*ringIndex, positionsN);

      const minSep = Math.max(1, Math.floor((travAmt/100) * Math.max(1, Math.floor(positionsN/2))));
      const sepJitter = Math.max(0, Math.floor((varAmt/100) * Math.floor(positionsN/4)));
      const desiredSep = clamp(minSep + randInt(rng, sepJitter+1), 1, Math.max(1, Math.floor(positionsN/2)));
      const desired2 = wrapIdx(desired1 + desiredSep, positionsN);

      const candidates = [];
      for(let a=0;a<positionsN;a++){
        for(let b=a+1;b<positionsN;b++){
          candidates.push([a,b]);
        }
      }

      const forbidFacing = diff >= 6;
      const facingDist = (positionsN % 2 === 0) ? (positionsN/2) : null;

      function pairHasFacing(pair){
        if(facingDist == null) return false;
        const d = circDist(pair[0], pair[1], positionsN);
        return d === facingDist;
      }

      function scorePair(pair){
        const a = pair[0];
        const b = pair[1];

        const close = Math.max(
          - (circDist(a, desired1, positionsN) + circDist(b, desired2, positionsN)),
          - (circDist(a, desired2, positionsN) + circDist(b, desired1, positionsN))
        );

        const sep = circDist(a,b,positionsN);
        const sepTarget = Math.max(1, Math.floor(positionsN/3) + Math.floor((travAmt/100)*(positionsN/6)));
        const travelReward = -Math.abs(sep - sepTarget);

        let tunnelPenalty = 0;
        if(prevPair){
          const match = (prevPair.includes(a) ? 1 : 0) + (prevPair.includes(b) ? 1 : 0);
          tunnelPenalty -= match * (tunAmt/100) * 6.0;

          const samePair = (prevPair.includes(a) && prevPair.includes(b) && prevPair.length===2);
          if(samePair) tunnelPenalty -= (tunAmt/100) * 8.0;
        }

        const centerPull = (circDist(a, centerPos, positionsN) + circDist(b, centerPos, positionsN));
        const predictPenalty = - (1 - (varAmt/100)) * (centerPull * 0.15);

        const facingPenalty = (forbidFacing && pairHasFacing(pair)) ? -999 : 0;
        const tie = (rng() - 0.5) * (varAmt/100) * 0.8;

        return close*0.9 + travelReward*0.8 + tunnelPenalty + predictPenalty + tie + facingPenalty;
      }

      let best = null;
      let bestScore = -1e9;
      for(const pair of candidates){
        const s = scorePair(pair);
        if(s > bestScore){ bestScore = s; best = pair; }
      }
      return best || [desired1, desired2].sort(function(x,y){ return x-y; });
    }

    function addRectRing(halfW, halfH, ringIndex, cutSides, base, wallTh, chamfer, ballDia, cutPct){
      const cx = render.options.width/2;
      const cy = render.options.height/2;
      const t = wallTh;

      const cutSet = new Set(cutSides || []);
      const sideTopBottom = halfW*2;
      const sideLeftRight = halfH*2;

      const baseMin = (ringIndex === base.centerRingIndex) ? ballDia*2.4 : ballDia*2.2;
      function cutLenFor(sideLen){ return Math.max(baseMin, sideLen * cutPct); }

      const fill = (ringIndex === 0) ? getCSS('--wall') : getCSS('--wall2');
      const opts = { isStatic:true, restitution:0.2, friction:0.02, render:{fillStyle:fill} };

      const bodies = [];
      if(cutSet.has(0)){
        const cutLen = cutLenFor(sideTopBottom);
        const seg = Math.max(8, (sideTopBottom - cutLen)/2);
        bodies.push(Bodies.rectangle(cx - (cutLen/2 + seg/2), cy - halfH, seg, t, opts));
        bodies.push(Bodies.rectangle(cx + (cutLen/2 + seg/2), cy - halfH, seg, t, opts));
      } else {
        bodies.push(Bodies.rectangle(cx, cy - halfH, sideTopBottom, t, opts));
      }

      if(cutSet.has(1)){
        const cutLen = cutLenFor(sideLeftRight);
        const seg = Math.max(8, (sideLeftRight - cutLen)/2);
        bodies.push(Bodies.rectangle(cx + halfW, cy - (cutLen/2 + seg/2), t, seg, opts));
        bodies.push(Bodies.rectangle(cx + halfW, cy + (cutLen/2 + seg/2), t, seg, opts));
      } else {
        bodies.push(Bodies.rectangle(cx + halfW, cy, t, sideLeftRight, opts));
      }

      if(cutSet.has(2)){
        const cutLen = cutLenFor(sideTopBottom);
        const seg = Math.max(8, (sideTopBottom - cutLen)/2);
        bodies.push(Bodies.rectangle(cx - (cutLen/2 + seg/2), cy + halfH, seg, t, opts));
        bodies.push(Bodies.rectangle(cx + (cutLen/2 + seg/2), cy + halfH, seg, t, opts));
      } else {
        bodies.push(Bodies.rectangle(cx, cy + halfH, sideTopBottom, t, opts));
      }

      if(cutSet.has(3)){
        const cutLen = cutLenFor(sideLeftRight);
        const seg = Math.max(8, (sideLeftRight - cutLen)/2);
        bodies.push(Bodies.rectangle(cx - halfW, cy - (cutLen/2 + seg/2), t, seg, opts));
        bodies.push(Bodies.rectangle(cx - halfW, cy + (cutLen/2 + seg/2), t, seg, opts));
      } else {
        bodies.push(Bodies.rectangle(cx - halfW, cy, t, sideLeftRight, opts));
      }

      if(chamfer > 0){
        const cap = Math.max(t*1.4, chamfer*0.9);
        const cornerOpts = { isStatic:true, render:{fillStyle:fill}, chamfer:{radius: clamp(chamfer, 0, 60)} };
        bodies.push(Bodies.rectangle(cx - halfW, cy - halfH, cap, cap, cornerOpts));
        bodies.push(Bodies.rectangle(cx + halfW, cy - halfH, cap, cap, cornerOpts));
        bodies.push(Bodies.rectangle(cx - halfW, cy + halfH, cap, cap, cornerOpts));
        bodies.push(Bodies.rectangle(cx + halfW, cy + halfH, cap, cap, cornerOpts));
      }
      Composite.add(engine.world, bodies);
      return bodies;
    }

    function addCircleRing(radiusMid, ringIndex, cutAngles, wallTh){
      const cx = render.options.width/2;
      const cy = render.options.height/2;
      const t = wallTh;

      const fill = (ringIndex === 0) ? getCSS('--wall') : getCSS('--wall2');
      const opts = { isStatic:true, restitution:0.2, friction:0.02, render:{fillStyle:fill} };

      const segCount = Math.max(32, Math.floor(radiusMid * 0.55));
      const dTheta = (2*Math.PI)/segCount;

      const cuts = (cutAngles || []).map(function(c){ return {a:c.a, w:c.w}; });
      function isInCut(theta){
        for(const c of cuts){
          let dt = Math.atan2(Math.sin(theta - c.a), Math.cos(theta - c.a));
          if(Math.abs(dt) <= c.w) return true;
        }
        return false;
      }

      const bodies = [];
      for(let i=0;i<segCount;i++){
        const theta = i*dTheta;
        if(isInCut(theta)) continue;
        const x = cx + Math.cos(theta)*radiusMid;
        const y = cy + Math.sin(theta)*radiusMid;
        const ang = theta + Math.PI/2;
        const len = radiusMid * dTheta * 1.18;
        bodies.push(Bodies.rectangle(x, y, len, t, Object.assign({}, opts, {angle: ang})));
      }
      Composite.add(engine.world, bodies);
      return bodies;
    }

    function addPolyRing(sides, apothemMid, ringIndex, cutEdges, base, wallTh, chamfer, ballDia, cutPct, rotation){
      const cx = render.options.width/2;
      const cy = render.options.height/2;
      const t = wallTh;
      const cutSet = new Set(cutEdges || []);
      const rot = Number(rotation) || 0;

      const rCirc = apothemMid / Math.cos(Math.PI/sides);
      const edgeLen = 2 * rCirc * Math.sin(Math.PI/sides);

      const baseMin = (ringIndex === base.centerRingIndex) ? ballDia*2.4 : ballDia*2.2;
      const cutLen = Math.max(baseMin, edgeLen * cutPct);
      const segLen = Math.max(8, (edgeLen - cutLen)/2);

      const fill = (ringIndex === 0) ? getCSS('--wall') : getCSS('--wall2');

      const bodies = [];
      for(let k=0;k<sides;k++){
        const theta = rot + (2*Math.PI*k)/sides;
        const nx = Math.cos(theta);
        const ny = Math.sin(theta);
        const centerX = cx + nx*apothemMid;
        const centerY = cy + ny*apothemMid;
        const ang = theta + Math.PI/2;

        const opts = { isStatic:true, restitution:0.2, friction:0.02, render:{fillStyle:fill}, angle: ang };

        if(cutSet.has(k)){
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          const off = (cutLen/2 + segLen/2);
          bodies.push(Bodies.rectangle(centerX - dx*off, centerY - dy*off, segLen, t, opts));
          bodies.push(Bodies.rectangle(centerX + dx*off, centerY + dy*off, segLen, t, opts));
        } else {
          bodies.push(Bodies.rectangle(centerX, centerY, edgeLen, t, opts));
        }
      }

      if(chamfer > 0){
        const cap = Math.max(t*1.25, chamfer*0.9);
        const capCham = clamp(chamfer, 0, 50);
        for(let v=0; v<sides; v++){
          const angV = rot + (2*Math.PI*v)/sides + Math.PI/sides;
          const vx = cx + Math.cos(angV)*rCirc;
          const vy = cy + Math.sin(angV)*rCirc;
          bodies.push(Bodies.rectangle(vx, vy, cap, cap, {
            isStatic:true,
            render:{fillStyle:fill},
            angle: angV,
            chamfer:{radius: capCham}
          }));
        }
      }

      Composite.add(engine.world, bodies);
      return bodies;
    }

    function setProbeUI(pathLabel, status, tSec, hits){
      onProbeUI(pathLabel, status, tSec, hits);
    }

    function clearProbe(){
      probeRunning = false;
      probeWaypointIdx = 0;
      probeStartMs = 0;
      probeWallHits = 0;
      if(probeBody){
        Composite.remove(engine.world, probeBody);
        probeBody = null;
      }
      engine.timing.timeScale = 1;
    }

    function spawnProbeAt(p){
      const c = getConfig();
      const ballDia = Number(c.ball);
      const pr = (Number(c.probeSize) * ballDia) / 2;
      probeBody = Bodies.circle(p.x, p.y, pr, {
        isSensor:true,
        isStatic:true,
        render:{fillStyle:getCSS('--probe'), opacity:0.88}
      });
      Composite.add(engine.world, probeBody);
    }

    function collidesWithWallsAt(p){
      if(!probeBody) return false;
      Body.setPosition(probeBody, p);
      const bodies = Composite.allBodies(engine.world).filter(function(b){
        return b !== probeBody && b !== centerSensor && b.isStatic && !b.isSensor;
      });
      const hits = Query.collides(probeBody, bodies);
      return hits && hits.length > 0;
    }

    function reachedCenter(p){
      if(!centerSensor || !probeBody) return false;
      Body.setPosition(probeBody, p);
      const hits = Query.collides(probeBody, [centerSensor]);
      return hits && hits.length > 0;
    }

    function cutIdxToAngle(meta, cutIdx){
      const n = meta.positionsN;
      if(meta.type === 'circle'){
        const slotAngle = (2*Math.PI)/n;
        return cutIdx * slotAngle;
      }
      if(n === 4){
        const map = [-Math.PI/2, 0, Math.PI/2, Math.PI];
        return map[cutIdx % 4];
      }
      return (2*Math.PI*cutIdx)/n;
    }

    function safeRadiusForMeta(meta){
      return Math.max(10, meta.rMid);
    }

    function ringPathBuild(){
      const c = getConfig();
      if(ringMeta.length === 0) return {name:'Ring-by-Ring', pts:[]};
      const cw = (c.dir === 'cw');
      const cx = cached.cx;
      const cy = cached.cy;

      const start = {x: cx - cached.outerSize*0.18, y: cy - cached.outerSize*0.30};
      let aCur = angleOf(start, cx, cy);

      const pts = [start];

      for(let i=1; i<=cached.usedRings; i++){
        const meta = ringMeta[i];
        if(!meta) continue;

        const r = safeRadiusForMeta(meta);
        const cutIdxs = meta.cutIdxs || [];
        if(cutIdxs.length === 0) continue;

        const angles = cutIdxs.map(function(idx){ return {idx:idx, a: cutIdxToAngle(meta, idx)}; });
        let best = angles[0];
        let bestAbs = 1e9;
        for(const cc of angles){
          const d = Math.abs(angDelta(aCur, cc.a, cw));
          if(d < bestAbs){ bestAbs = d; best = cc; }
        }
        const aTgt = best.a;

        const d = angDelta(aCur, aTgt, cw);
        const steps = Math.max(3, Math.ceil(Math.abs(d) / (Math.PI/10)));
        for(let s=1; s<=steps; s++){
          const aa = aCur + d*(s/steps);
          pts.push({x: cx + Math.cos(aa)*r, y: cy + Math.sin(aa)*r});
        }

        const inward = (i === cached.usedRings) ? (r*0.55) : (r - Math.max(18, Number(c.ball)*1.2));
        const rIn = Math.max(10, inward);
        pts.push({x: cx + Math.cos(aTgt)*rIn, y: cy + Math.sin(aTgt)*rIn});

        aCur = aTgt;
      }

      pts.push({x: cx, y: cy});
      return {name: 'Ring-by-Ring (' + (cw ? 'CC' : 'CCW') + ')', pts:pts};
    }

    function gridPathBuild(){
      const c = getConfig();
      const cx = cached.cx;
      const cy = cached.cy;
      const start = {x: cx - cached.outerSize*0.18, y: cy - cached.outerSize*0.30};
      const cell = Math.max(8, Math.floor(Number(c.ball) * 0.55));
      const pad = 10;
      const minX = cx - cached.outerSize/2 - pad;
      const minY = cy - cached.outerSize/2 - pad;
      const maxX = cx + cached.outerSize/2 + pad;
      const maxY = cy + cached.outerSize/2 + pad;
      const cols = Math.floor((maxX - minX)/cell);
      const rows = Math.floor((maxY - minY)/cell);

      function toIdx(x,y){ return y*cols + x; }
      function inBounds(x,y){ return x>=0 && y>=0 && x<cols && y<rows; }
      function toWorld(ix,iy){ return {x: minX + ix*cell + cell/2, y: minY + iy*cell + cell/2}; }
      function toGrid(p){ return {x: clamp(Math.floor((p.x - minX)/cell),0,cols-1), y: clamp(Math.floor((p.y - minY)/cell),0,rows-1)}; }

      const bodies = Composite.allBodies(engine.world).filter(function(b){
        return b.isStatic && !b.isSensor && b !== centerSensor;
      });
      function blockedAt(p){
        const r = (Number(c.probeSize) * Number(c.ball))/2;
        const samples = [
          {x:p.x, y:p.y},
          {x:p.x+r, y:p.y},
          {x:p.x-r, y:p.y},
          {x:p.x, y:p.y+r},
          {x:p.x, y:p.y-r}
        ];
        for(const sp of samples){
          const hit = Query.point(bodies, sp);
          if(hit && hit.length) return true;
        }
        return false;
      }

      const startG = toGrid(start);

      function isGoalCell(ix,iy){
        const p = toWorld(ix,iy);
        const dx = p.x - cx;
        const dy = p.y - cy;
        const rr = (centerSensor && centerSensor.circleRadius) || 40;
        return (dx*dx + dy*dy) <= (rr*rr);
      }

      const qx = new Int32Array(cols*rows);
      const qy = new Int32Array(cols*rows);
      let qh=0;
      let qt=0;

      const prev = new Int32Array(cols*rows);
      prev.fill(-1);
      const seen = new Uint8Array(cols*rows);

      const sIdx = toIdx(startG.x, startG.y);
      if(blockedAt(toWorld(startG.x,startG.y))){
        return {name:'Grid BFS (start blocked)', pts:[start]};
      }

      seen[sIdx] = 1;
      qx[qt]=startG.x;
      qy[qt]=startG.y;
      qt++;

      let goalIdx = -1;
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];

      while(qh<qt){
        const x = qx[qh];
        const y = qy[qh];
        qh++;
        const idx = toIdx(x,y);
        if(isGoalCell(x,y)){ goalIdx = idx; break; }
        for(const dd of dirs){
          const nx=x+dd[0];
          const ny=y+dd[1];
          if(!inBounds(nx,ny)) continue;
          const nIdx = toIdx(nx,ny);
          if(seen[nIdx]) continue;
          const p = toWorld(nx,ny);
          if(blockedAt(p)) continue;
          seen[nIdx]=1;
          prev[nIdx]=idx;
          qx[qt]=nx;
          qy[qt]=ny;
          qt++;
        }
        if(qt > cols*rows-2) break;
      }

      if(goalIdx < 0){
        return {name:'Grid BFS (no path)', pts:[start]};
      }

      const rev = [];
      let cur = goalIdx;
      while(cur >= 0 && cur !== sIdx){
        const x = cur % cols;
        const y = Math.floor(cur / cols);
        rev.push(toWorld(x,y));
        cur = prev[cur];
      }
      rev.push(toWorld(startG.x, startG.y));
      rev.reverse();

      function segmentClear(a,b){
        const steps = Math.max(4, Math.ceil(dist(a,b)/cell));
        for(let s=0; s<=steps; s++){
          const t = s/steps;
          const p = {x: lerp(a.x,b.x,t), y: lerp(a.y,b.y,t)};
          if(blockedAt(p)) return false;
        }
        return true;
      }
      const sm = [rev[0]];
      let i=0;
      while(i<rev.length-1){
        let j = rev.length-1;
        for(; j>i+1; j--){
          if(segmentClear(rev[i], rev[j])) break;
        }
        sm.push(rev[j]);
        i = j;
      }
      sm.push({x:cx, y:cy});
      return {name:'Grid BFS', pts:sm};
    }

    function ringPathBuildFromStart(start){
      const c = getConfig();
      if(ringMeta.length === 0) return {name:'Ring-by-Ring', pts:[]};
      const cw = (c.dir === 'cw');
      const cx = cached.cx;
      const cy = cached.cy;

      let aCur = angleOf(start, cx, cy);
      const pts = [{x:start.x, y:start.y}];

      for(let i=1; i<=cached.usedRings; i++){
        const meta = ringMeta[i];
        if(!meta) continue;

        const r = safeRadiusForMeta(meta);
        const cutIdxs = meta.cutIdxs || [];
        if(cutIdxs.length === 0) continue;

        const angles = cutIdxs.map(function(idx){ return {idx:idx, a: cutIdxToAngle(meta, idx)}; });
        let best = angles[0];
        let bestAbs = 1e9;
        for(const cc of angles){
          const d = Math.abs(angDelta(aCur, cc.a, cw));
          if(d < bestAbs){ bestAbs = d; best = cc; }
        }
        const aTgt = best.a;

        const d = angDelta(aCur, aTgt, cw);
        const steps = Math.max(3, Math.ceil(Math.abs(d) / (Math.PI/10)));
        for(let s=1; s<=steps; s++){
          const aa = aCur + d*(s/steps);
          pts.push({x: cx + Math.cos(aa)*r, y: cy + Math.sin(aa)*r});
        }

        const inward = (i === cached.usedRings) ? (r*0.55) : (r - Math.max(18, Number(c.ball)*1.2));
        const rIn = Math.max(10, inward);
        pts.push({x: cx + Math.cos(aTgt)*rIn, y: cy + Math.sin(aTgt)*rIn});
        aCur = aTgt;
      }

      pts.push({x: cx, y: cy});
      return {name: 'Ring-by-Ring (' + (cw ? 'CC' : 'CCW') + ')', pts:pts};
    }

    function gridPathBuildFromStart(start){
      const c = getConfig();
      const cx = cached.cx;
      const cy = cached.cy;
      const cell = Math.max(8, Math.floor(Number(c.ball) * 0.55));
      const pad = 10;
      const minX = cx - cached.outerSize/2 - pad;
      const minY = cy - cached.outerSize/2 - pad;
      const maxX = cx + cached.outerSize/2 + pad;
      const maxY = cy + cached.outerSize/2 + pad;
      const cols = Math.floor((maxX - minX)/cell);
      const rows = Math.floor((maxY - minY)/cell);

      function toIdx(x,y){ return y*cols + x; }
      function inBounds(x,y){ return x>=0 && y>=0 && x<cols && y<rows; }
      function toWorld(ix,iy){ return {x: minX + ix*cell + cell/2, y: minY + iy*cell + cell/2}; }
      function toGrid(p){ return {x: clamp(Math.floor((p.x - minX)/cell),0,cols-1), y: clamp(Math.floor((p.y - minY)/cell),0,rows-1)}; }

      const bodies = Composite.allBodies(engine.world).filter(function(b){
        return b.isStatic && !b.isSensor && b !== centerSensor;
      });
      function blockedAt(p){
        const r = (Number(c.probeSize) * Number(c.ball))/2;
        const samples = [
          {x:p.x, y:p.y},
          {x:p.x+r, y:p.y},
          {x:p.x-r, y:p.y},
          {x:p.x, y:p.y+r},
          {x:p.x, y:p.y-r}
        ];
        for(const sp of samples){
          const hit = Query.point(bodies, sp);
          if(hit && hit.length) return true;
        }
        return false;
      }

      const startG = toGrid(start);
      function isGoalCell(ix,iy){
        const p = toWorld(ix,iy);
        const dx = p.x - cx;
        const dy = p.y - cy;
        const rr = (centerSensor && centerSensor.circleRadius) || 40;
        return (dx*dx + dy*dy) <= (rr*rr);
      }

      const qx = new Int32Array(cols*rows);
      const qy = new Int32Array(cols*rows);
      let qh=0;
      let qt=0;

      const prev = new Int32Array(cols*rows);
      prev.fill(-1);
      const seen = new Uint8Array(cols*rows);

      const sIdx = toIdx(startG.x, startG.y);
      if(blockedAt(toWorld(startG.x,startG.y))){
        return {name:'Grid BFS (start blocked)', pts:[start]};
      }

      seen[sIdx] = 1;
      qx[qt]=startG.x;
      qy[qt]=startG.y;
      qt++;

      let goalIdx = -1;
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      while(qh<qt){
        const x = qx[qh];
        const y = qy[qh];
        qh++;
        const idx = toIdx(x,y);
        if(isGoalCell(x,y)){ goalIdx = idx; break; }
        for(const dd of dirs){
          const nx=x+dd[0];
          const ny=y+dd[1];
          if(!inBounds(nx,ny)) continue;
          const nIdx = toIdx(nx,ny);
          if(seen[nIdx]) continue;
          const p = toWorld(nx,ny);
          if(blockedAt(p)) continue;
          seen[nIdx]=1;
          prev[nIdx]=idx;
          qx[qt]=nx;
          qy[qt]=ny;
          qt++;
        }
        if(qt > cols*rows-2) break;
      }

      if(goalIdx < 0){
        return {name:'Grid BFS (no path)', pts:[start]};
      }

      const rev = [];
      let cur = goalIdx;
      while(cur >= 0 && cur !== sIdx){
        const x = cur % cols;
        const y = Math.floor(cur / cols);
        rev.push(toWorld(x,y));
        cur = prev[cur];
      }
      rev.push(toWorld(startG.x, startG.y));
      rev.reverse();

      function segmentClear(a,b){
        const steps = Math.max(4, Math.ceil(dist(a,b)/cell));
        for(let s=0; s<=steps; s++){
          const t = s/steps;
          const p = {x: lerp(a.x,b.x,t), y: lerp(a.y,b.y,t)};
          if(blockedAt(p)) return false;
        }
        return true;
      }

      const sm = [rev[0]];
      let i=0;
      while(i<rev.length-1){
        let j = rev.length-1;
        for(; j>i+1; j--){
          if(segmentClear(rev[i], rev[j])) break;
        }
        sm.push(rev[j]);
        i = j;
      }
      sm.push({x:cx, y:cy});
      return {name:'Grid BFS', pts:sm};
    }

    function thinPath(points, step){
      const s = Math.max(1, step || 2);
      return points.filter(function(_, i){ return i % s === 0; });
    }

    function orderPathSequentially(points){
      if(!points || points.length === 0) return [];
      const ordered = [points[0]];
      const remaining = points.slice(1);
      while(remaining.length){
        const last = ordered[ordered.length - 1];
        let bestIndex = 0;
        let bestDist = Infinity;
        for(let i=0;i<remaining.length;i++){
          const dx = remaining[i].x - last.x;
          const dy = remaining[i].y - last.y;
          const d = dx*dx + dy*dy;
          if(d < bestDist){
            bestDist = d;
            bestIndex = i;
          }
        }
        ordered.push(remaining.splice(bestIndex, 1)[0]);
      }
      return ordered;
    }

    function distToOutside(mask, N){
      const INF = 1e9;
      const dist = new Float32Array(N*N);
      const qx = new Int32Array(N*N);
      const qy = new Int32Array(N*N);
      let qh = 0;
      let qt = 0;
      for(let y=0;y<N;y++){
        for(let x=0;x<N;x++){
          const i = y*N + x;
          if(mask[i]){
            dist[i] = INF;
          } else {
            dist[i] = 0;
            qx[qt] = x;
            qy[qt] = y;
            qt++;
          }
        }
      }
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      while(qh < qt){
        const x = qx[qh];
        const y = qy[qh];
        qh++;
        const base = dist[y*N + x];
        for(const d of dirs){
          const nx = x + d[0];
          const ny = y + d[1];
          if(nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const ni = ny*N + nx;
          const cand = base + 1;
          if(cand < dist[ni]){
            dist[ni] = cand;
            qx[qt] = nx;
            qy[qt] = ny;
            qt++;
          }
        }
      }
      return dist;
    }

    function extractMedialPathFromBand(bandMask, N){
      const dist = distToOutside(bandMask, N);
      const path = [];
      for(let y=1;y<N-1;y++){
        for(let x=1;x<N-1;x++){
          const i = y*N + x;
          if(!bandMask[i]) continue;
          const d0 = dist[i];
          let isPeak = true;
          for(let yy=-1;yy<=1 && isPeak;yy++){
            for(let xx=-1;xx<=1;xx++){
              if(!xx && !yy) continue;
              const ni = (y+yy)*N + (x+xx);
              if(dist[ni] > d0){
                isPeak = false;
                break;
              }
            }
          }
          if(isPeak) path.push({gx:x, gy:y});
        }
      }
      return path;
    }

    function buildLayoutImageForTrace(N){
      const size = Math.min(render.options.width, render.options.height) - 8;
      const minX = cached.cx - size/2;
      const minY = cached.cy - size/2;
      const cell = size / N;
      const grid = {
        N:N,
        minX:minX,
        minY:minY,
        cell:cell,
        toScreen:function(gx, gy){
          return {
            x: minX + gx*cell + cell*0.5,
            y: minY + gy*cell + cell*0.5
          };
        }
      };

      const wallMask = new Uint8Array(N*N);
      const freeMask = new Uint8Array(N*N);
      const outside = new Uint8Array(N*N);
      const staticWalls = Composite.allBodies(engine.world).filter(function(b){
        return b.isStatic && !b.isSensor && b !== centerSensor;
      });

      for(let y=0;y<N;y++){
        for(let x=0;x<N;x++){
          const i = y*N + x;
          const p = grid.toScreen(x, y);
          const hit = Query.point(staticWalls, p);
          if(hit && hit.length){
            wallMask[i] = 1;
          } else {
            freeMask[i] = 1;
          }
        }
      }

      const qx = new Int32Array(N*N);
      const qy = new Int32Array(N*N);
      let qh = 0;
      let qt = 0;
      function enqueue(x,y){
        const i = y*N + x;
        if(outside[i]) return;
        if(!freeMask[i]) return;
        outside[i] = 1;
        qx[qt] = x;
        qy[qt] = y;
        qt++;
      }
      for(let x=0;x<N;x++){ enqueue(x,0); enqueue(x,N-1); }
      for(let y=0;y<N;y++){ enqueue(0,y); enqueue(N-1,y); }
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      while(qh < qt){
        const x = qx[qh];
        const y = qy[qh];
        qh++;
        for(const d of dirs){
          const nx = x + d[0];
          const ny = y + d[1];
          if(nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          enqueue(nx, ny);
        }
      }

      const corridor = new Uint8Array(N*N);
      for(let i=0;i<N*N;i++){
        if(freeMask[i] && !outside[i]) corridor[i] = 1;
      }

      const traceBands = [corridor.slice()];
      const img = corridor;
      return { img:img, N:N, grid:grid, ringCount:cached.usedRings, traceBands:traceBands };
    }

    function gridPathToScreen(path, grid){
      return path.map(function(p){ return grid.toScreen(p.gx, p.gy); });
    }

    function selectSegmentTowardCenter(ordered, from){
      if(!ordered || ordered.length === 0) return [];
      const center = {x:cached.cx, y:cached.cy};
      let startIndex = 0;
      let goalIndex = 0;
      let bestStart = Infinity;
      let bestGoal = Infinity;
      for(let i=0;i<ordered.length;i++){
        const ps = ordered[i];
        const ds = (ps.x-from.x)*(ps.x-from.x) + (ps.y-from.y)*(ps.y-from.y);
        if(ds < bestStart){ bestStart = ds; startIndex = i; }
        const dg = (ps.x-center.x)*(ps.x-center.x) + (ps.y-center.y)*(ps.y-center.y);
        if(dg < bestGoal){ bestGoal = dg; goalIndex = i; }
      }
      if(startIndex <= goalIndex) return ordered.slice(startIndex, goalIndex + 1);
      return ordered.slice(goalIndex, startIndex + 1).reverse();
    }

    function computeTracePath(state){
      const traceState = state || {};
      const mode = traceState.mode || 'solution';
      const from = traceState.from || (ballBody ? {x:ballBody.position.x, y:ballBody.position.y} : null);
      if(!from || !isFinite(from.x) || !isFinite(from.y)) return [];
      if(cached.usedRings <= 0 || !centerSensor || !render) return [];

      const layout = buildLayoutImageForTrace(180);
      if(!layout || !layout.traceBands || !layout.traceBands.length) return [];

      let medialPath = [];
      for(const band of layout.traceBands){
        const part = extractMedialPathFromBand(band, layout.N);
        if(part && part.length){
          medialPath = medialPath.concat(part);
        }
      }

      let screenPath = gridPathToScreen(medialPath, layout.grid);
      screenPath = thinPath(screenPath, 2);
      screenPath = orderPathSequentially(screenPath);
      screenPath = selectSegmentTowardCenter(screenPath, from);

      if(mode === 'predictive'){
        return screenPath.slice(0, Math.min(28, screenPath.length));
      }
      return screenPath;
    }

    function buildPath(){
      const c = getConfig();
      const res = (c.pathMode === 'ring') ? ringPathBuild() : gridPathBuild();
      pathName = res.name;
      pathPoints = res.pts || [];
      setProbeUI(pathName, pathPoints.length >= 2 ? 'PATH READY' : 'NO PATH', null, null);
    }

    function runProbe(){
      clearProbe();
      if(!pathPoints || pathPoints.length < 2) buildPath();
      if(!pathPoints || pathPoints.length < 2){
        setProbeUI(pathName, 'NO PATH', null, null);
        return;
      }
      spawnProbeAt(pathPoints[0]);
      probeRunning = true;
      probeStartMs = performance.now();
      probeWallHits = 0;
      probeWaypointIdx = 1;
      setProbeUI(pathName, 'RUNNING…', 0, 0);
    }

    function stopProbe(){
      clearProbe();
      setProbeUI(pathName, 'STOPPED', null, null);
    }

    function drawOverlay(){
      const c = getConfig();
      if(!render || !c.showPath) return;
      const ctx = render.context;
      if(!ctx || !pathPoints || pathPoints.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = getCSS('--path');
      ctx.moveTo(pathPoints[0].x, pathPoints[0].y);
      for(let i=1;i<pathPoints.length;i++){
        ctx.lineTo(pathPoints[i].x, pathPoints[i].y);
      }
      ctx.stroke();

      ctx.globalAlpha = 0.85;
      for(let i=0;i<pathPoints.length;i+=Math.max(1, Math.floor(pathPoints.length/18))){
        const p = pathPoints[i];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI*2);
        ctx.fillStyle = getCSS('--path');
        ctx.fill();
      }
      ctx.restore();
    }

    function build(){
      clearProbe();
      pathPoints = [];
      pathName = '—';
      ringMeta = [];

      Composite.clear(engine.world, false);
      engine.world.gravity.x = 0;
      engine.world.gravity.y = 1;

      const c = getConfig();

      const w = stage.clientWidth;
      const h = stage.clientHeight;

      if(!render){
        render = Render.create({
          element: stage,
          engine: engine,
          options: { width:w, height:h, wireframes:false, background:'transparent', pixelRatio: Math.min(2, window.devicePixelRatio || 1) }
        });
        Render.run(render);
        runner = Runner.create();
        Runner.run(runner, engine);
      } else {
        render.canvas.width = w * (render.options.pixelRatio || 1);
        render.canvas.height = h * (render.options.pixelRatio || 1);
        render.options.width = w;
        render.options.height = h;
        Render.lookAt(render, {min:{x:0,y:0}, max:{x:w,y:h}});
      }

      const cx = w/2;
      const cy = h/2;
      const ballDia = Number(c.ball);
      const ballRad = ballDia/2;
      const wallTh = Number(c.wall);
      const chamfer = Number(c.cham);
      const cutPct = Number(c.cut)/100;
      const minGap = 2*ballDia;

      const margin = 24;
      const outerSize = Math.min(w, h) - margin*2;
      const centerMin = 4.4 * ballDia;
      const requestedRings = Number(c.lvl);

      const varAmt = Number(c.variety);
      const tunAmt = Number(c.tunnel);
      const travAmt = Number(c.travel);
      const diff = Number(c.difficulty);

      const seedBase = Number(c.seed) | 0;
      const shapeHash = (String(c.shape).split('').reduce(function(a,ch){ return a + ch.charCodeAt(0); }, 0) * 131) | 0;
      const geomHash = ((requestedRings*911) ^ (ballDia*17) ^ (wallTh*29) ^ (Math.floor(cutPct*100)*7)) | 0;
      const rng = mulberry32((seedBase ^ shapeHash ^ geomHash) >>> 0);

      const shape = c.shape;

      let usedRings = 1;
      let gap = minGap;

      cached = {cx:cx, cy:cy, outerSize:outerSize, usedRings:1, shape:shape};
      centerSensor = null;

      if(shape === 'square' || shape === 'rect'){
        const isSquare = (shape === 'square');
        const r = isSquare ? 1.0 : Number(c.ratio);
        let outerW;
        let outerH;
        if(r >= 1){ outerW = outerSize; outerH = outerSize / r; }
        else { outerH = outerSize; outerW = outerSize * r; }
        if(isSquare){ outerH = outerW = outerSize; }
        const outerHalfW = outerW/2;
        const outerHalfH = outerH/2;
        const pocketHalf = centerMin/2;

        function feasibleRings(maxTry){
          for(let N=maxTry; N>=1; N--){
            const totalFreeX = (outerHalfW - pocketHalf) - (N+1)*wallTh;
            const totalFreeY = (outerHalfH - pocketHalf) - (N+1)*wallTh;
            if(totalFreeX <= 0 || totalFreeY <= 0) continue;
            const gaps = (N+1);
            const uniformGap = Math.min(totalFreeX, totalFreeY)/gaps;
            if(uniformGap >= minGap) return {N:N, uniformGap:uniformGap};
          }
          const totalFreeX = (outerHalfW - pocketHalf) - 2*wallTh;
          const totalFreeY = (outerHalfH - pocketHalf) - 2*wallTh;
          const uniformGap = Math.max(minGap, Math.min(totalFreeX, totalFreeY)/2);
          return {N:1, uniformGap:uniformGap};
        }
        const fit = feasibleRings(requestedRings);
        usedRings = fit.N;
        gap = fit.uniformGap;

        onRule(usedRings === requestedRings);
        onUsedRings(String(usedRings));

        onDetails(
          'Seed <b>' + c.seed + '</b> • Variety <b>' + varAmt + '</b> • Tunnel <b>' + tunAmt + '</b> • Travel <b>' + travAmt + '</b> • Diff <b>' + diff + '</b><br>' +
          'Uniform gap: <b>' + gap.toFixed(1) + 'px</b> (min ' + minGap.toFixed(1) + 'px) • Walls <b>' + wallTh + 'px</b>'
        );

        const base = { centerRingIndex: usedRings };
        const halfWAt = function(ringIndex){ return (outerHalfW - wallTh/2 - ringIndex*(wallTh+gap)); };
        const halfHAt = function(ringIndex){ return (outerHalfH - wallTh/2 - ringIndex*(wallTh+gap)); };

        ringMeta[0] = {type:'rect', rMid: Math.min(halfWAt(0), halfHAt(0)), cutIdxs:[], positionsN:4};
        addRectRing(halfWAt(0), halfHAt(0), 0, [], base, wallTh, chamfer, ballDia, cutPct);

        const positionsN = 4;
        const centerPos = chooseCenterCutPos(rng, positionsN);
        let prevPair = null;
        for(let ii=1;ii<=usedRings-1;ii++){
          const pair = pickCutoutsForRing({rng:rng, positionsN:positionsN, ringIndex:ii, centerPos:centerPos, prevPair:prevPair, diff:diff, varAmt:varAmt, tunAmt:tunAmt, travAmt:travAmt});
          ringMeta[ii] = {type:'rect', rMid: Math.min(halfWAt(ii), halfHAt(ii)), cutIdxs:pair, positionsN:positionsN};
          addRectRing(halfWAt(ii), halfHAt(ii), ii, pair, base, wallTh, chamfer, ballDia, cutPct);
          prevPair = pair;
        }
        const centerJit = Math.floor((varAmt/100) * 1.2);
        const centerCut = wrapIdx(centerPos + randInt(rng, centerJit+1), positionsN);
        ringMeta[usedRings] = {type:'rect', rMid: Math.min(halfWAt(usedRings), halfHAt(usedRings)), cutIdxs:[centerCut], positionsN:positionsN};
        addRectRing(halfWAt(usedRings), halfHAt(usedRings), usedRings, [centerCut], base, wallTh, chamfer, ballDia, cutPct);

        const zoneHalfW = halfWAt(usedRings) - wallTh/2 - gap;
        const zoneHalfH = halfHAt(usedRings) - wallTh/2 - gap;
        const zoneR = Math.max(centerMin/2, Math.min(zoneHalfW, zoneHalfH));
        centerSensor = Bodies.circle(cx, cy, zoneR, { isStatic:true, isSensor:true, render:{fillStyle:'rgba(0,0,0,0)', strokeStyle:'rgba(255,255,255,0.16)', lineWidth:2} });
        Composite.add(engine.world, centerSensor);

        ballBody = Bodies.circle(cx - outerW*0.30, cy - outerH*0.35, ballRad, {
          restitution:0.35,
          friction:0.02,
          frictionAir:0.012,
          density:0.004,
          render:{fillStyle:getCSS('--ball')}
        });
        Composite.add(engine.world, ballBody);

        cached = {cx:cx, cy:cy, outerSize:outerSize, usedRings:usedRings, shape:shape};
      }

      if(shape === 'circle'){
        const outerR = outerSize/2;
        const pocketR = centerMin/2;

        function feasibleRings(maxTry){
          for(let N=maxTry; N>=1; N--){
            const totalFree = (outerR - pocketR) - (N+1)*wallTh;
            if(totalFree <= 0) continue;
            const gaps = (N+1);
            const uniformGap = totalFree/gaps;
            if(uniformGap >= minGap) return {N:N, uniformGap:uniformGap};
          }
          const totalFree = (outerR - pocketR) - 2*wallTh;
          const uniformGap = Math.max(minGap, totalFree/2);
          return {N:1, uniformGap:uniformGap};
        }
        const fit = feasibleRings(requestedRings);
        usedRings = fit.N;
        gap = fit.uniformGap;

        onRule(usedRings === requestedRings);
        onUsedRings(String(usedRings));

        onDetails(
          'Seed <b>' + c.seed + '</b> • Variety <b>' + varAmt + '</b> • Tunnel <b>' + tunAmt + '</b> • Travel <b>' + travAmt + '</b> • Diff <b>' + diff + '</b><br>' +
          'Uniform gap: <b>' + gap.toFixed(1) + 'px</b> (min ' + minGap.toFixed(1) + 'px) • Walls <b>' + wallTh + 'px</b>'
        );

        const rAt = function(ringIndex){ return (outerR - wallTh/2 - ringIndex*(wallTh+gap)); };
        const slots = 24;
        const slotAngle = (2*Math.PI)/slots;

        function cutHalfWidth(radiusMid, isCenter){
          const baseMin = isCenter ? ballDia*2.4 : ballDia*2.2;
          const cutLen = Math.max(baseMin, (2*Math.PI*radiusMid) * cutPct * 0.18);
          return Math.asin(Math.min(0.95, cutLen/(2*radiusMid)));
        }

        ringMeta[0] = {type:'circle', rMid:rAt(0), cutIdxs:[], positionsN:slots};
        addCircleRing(rAt(0), 0, [], wallTh);

        const centerPos = chooseCenterCutPos(rng, slots);
        let prevPair = null;
        for(let ii=1;ii<=usedRings-1;ii++){
          const pair = pickCutoutsForRing({rng:rng, positionsN:slots, ringIndex:ii, centerPos:centerPos, prevPair:prevPair, diff:diff, varAmt:varAmt, tunAmt:tunAmt, travAmt:travAmt});
          const wAng = cutHalfWidth(rAt(ii), false);
          ringMeta[ii] = {type:'circle', rMid:rAt(ii), cutIdxs:pair, positionsN:slots};
          addCircleRing(rAt(ii), ii, [{a:pair[0]*slotAngle,w:wAng},{a:pair[1]*slotAngle,w:wAng}], wallTh);
          prevPair = pair;
        }

        const centerR = rAt(usedRings);
        const wCenter = cutHalfWidth(centerR, true);
        const centerJit = Math.floor((varAmt/100) * 2.0);
        const centerCutSlot = wrapIdx(centerPos + randInt(rng, centerJit+1), slots);
        ringMeta[usedRings] = {type:'circle', rMid:centerR, cutIdxs:[centerCutSlot], positionsN:slots};
        addCircleRing(centerR, usedRings, [{a:centerCutSlot*slotAngle,w:wCenter}], wallTh);

        const zoneR = Math.max(centerMin/2, (centerR - wallTh/2 - gap) * 0.98);
        centerSensor = Bodies.circle(cx, cy, zoneR, { isStatic:true, isSensor:true, render:{fillStyle:'rgba(0,0,0,0)', strokeStyle:'rgba(255,255,255,0.16)', lineWidth:2} });
        Composite.add(engine.world, centerSensor);

        ballBody = Bodies.circle(cx - outerR*0.20, cy - outerR*0.28, ballRad, {
          restitution:0.35,
          friction:0.02,
          frictionAir:0.012,
          density:0.004,
          render:{fillStyle:getCSS('--ball')}
        });
        Composite.add(engine.world, ballBody);

        cached = {cx:cx, cy:cy, outerSize:outerSize, usedRings:usedRings, shape:shape};
      }

      if(shape === 'tri' || shape === 'hex' || shape === 'pent'){
        const sides = (shape === 'hex') ? 6 : (shape === 'pent' ? 5 : 3);
        const R = outerSize/2;
        const ap0 = R * Math.cos(Math.PI/sides);
        const pocketHalf = centerMin/2;

        function feasibleRings(maxTry){
          for(let N=maxTry; N>=1; N--){
            const totalFree = (ap0 - pocketHalf) - (N+1)*wallTh;
            if(totalFree <= 0) continue;
            const gaps = (N+1);
            const uniformGap = totalFree/gaps;
            if(uniformGap >= minGap) return {N:N, uniformGap:uniformGap};
          }
          const totalFree = (ap0 - pocketHalf) - 2*wallTh;
          const uniformGap = Math.max(minGap, totalFree/2);
          return {N:1, uniformGap:uniformGap};
        }
        const fit = feasibleRings(requestedRings);
        usedRings = fit.N;
        gap = fit.uniformGap;

        onRule(usedRings === requestedRings);
        onUsedRings(String(usedRings));

        onDetails(
          'Seed <b>' + c.seed + '</b> • Variety <b>' + varAmt + '</b> • Tunnel <b>' + tunAmt + '</b> • Travel <b>' + travAmt + '</b> • Diff <b>' + diff + '</b><br>' +
          'Uniform gap: <b>' + gap.toFixed(1) + 'px</b> (min ' + minGap.toFixed(1) + 'px) • Walls <b>' + wallTh + 'px</b>'
        );

        const base = { centerRingIndex: usedRings };
        const apAt = function(ringIndex){ return (ap0 - wallTh/2 - ringIndex*(wallTh+gap)); };

        ringMeta[0] = {type:'poly', rMid: apAt(0), cutIdxs:[], positionsN:sides};
        const polyRotation = (shape === 'tri') ? (-Math.PI / 2) : 0;
        addPolyRing(sides, apAt(0), 0, [], base, wallTh, chamfer, ballDia, cutPct, polyRotation);

        const positionsN = sides;
        const centerPos = chooseCenterCutPos(rng, positionsN);
        let prevPair = null;

        for(let ii=1;ii<=usedRings-1;ii++){
          const pair = pickCutoutsForRing({rng:rng, positionsN:positionsN, ringIndex:ii, centerPos:centerPos, prevPair:prevPair, diff:diff, varAmt:varAmt, tunAmt:tunAmt, travAmt:travAmt});
          ringMeta[ii] = {type:'poly', rMid: apAt(ii), cutIdxs:pair, positionsN:positionsN};
          addPolyRing(sides, apAt(ii), ii, pair, base, wallTh, chamfer, ballDia, cutPct, polyRotation);
          prevPair = pair;
        }

        const centerJit = Math.floor((varAmt/100) * 1.2);
        const centerCut = wrapIdx(centerPos + randInt(rng, centerJit+1), positionsN);
        ringMeta[usedRings] = {type:'poly', rMid: apAt(usedRings), cutIdxs:[centerCut], positionsN:positionsN};
        addPolyRing(sides, apAt(usedRings), usedRings, [centerCut], base, wallTh, chamfer, ballDia, cutPct, polyRotation);

        const zoneAp = apAt(usedRings) - wallTh/2 - gap;
        const zoneR = Math.max(centerMin/2, zoneAp * 0.98);
        centerSensor = Bodies.circle(cx, cy, zoneR, { isStatic:true, isSensor:true, render:{fillStyle:'rgba(0,0,0,0)', strokeStyle:'rgba(255,255,255,0.16)', lineWidth:2} });
        Composite.add(engine.world, centerSensor);

        ballBody = Bodies.circle(cx - outerSize*0.12, cy - outerSize*0.22, ballRad, {
          restitution:0.35,
          friction:0.02,
          frictionAir:0.012,
          density:0.004,
          render:{fillStyle:getCSS('--ball')}
        });
        Composite.add(engine.world, ballBody);

        cached = {cx:cx, cy:cy, outerSize:outerSize, usedRings:usedRings, shape:shape};
      }

      setProbeUI('—','—',null,null);
      if(bus) bus.emit('engine:built', {usedRings:usedRings, shape:shape});
    }

    function resetBall(){
      if(!render || !ballBody) return;
      const w = render.options.width;
      const h = render.options.height;
      const outerSize = Math.min(w, h) - 48;
      Body.setPosition(ballBody, {x: w/2, y: h/2 - outerSize*0.20});
      Body.setVelocity(ballBody, {x:0,y:0});
      Body.setAngularVelocity(ballBody, 0);
    }

    function getBallState(){
      if(!ballBody) return null;
      return {
        x: ballBody.position.x,
        y: ballBody.position.y,
        vx: ballBody.velocity.x,
        vy: ballBody.velocity.y,
        a: ballBody.angle,
        av: ballBody.angularVelocity
      };
    }

    function setBallState(state){
      if(!ballBody || !state) return false;
      if(!isFinite(state.x) || !isFinite(state.y)) return false;
      Body.setPosition(ballBody, {x:Number(state.x), y:Number(state.y)});
      Body.setVelocity(ballBody, {x:Number(state.vx)||0, y:Number(state.vy)||0});
      Body.setAngle(ballBody, Number(state.a) || 0);
      Body.setAngularVelocity(ballBody, Number(state.av) || 0);
      return true;
    }

    function hasReachedCenter(){
      if(!ballBody || !centerSensor) return false;
      const hits = Query.collides(ballBody, [centerSensor]);
      return hits && hits.length > 0;
    }

    Events.on(engine, 'afterUpdate', function(){
      if(render) drawOverlay();
    });

    Events.on(engine, 'beforeUpdate', function(){
      const c = getConfig();
      const maxG = Number(c.tilt);

      if(probeRunning && probeBody){
        engine.world.gravity.x = 0;
        engine.world.gravity.y = 0;

        const now = performance.now();
        const dt = 1/60;
        const speed = Number(c.followSpeed);

        const cur = probeBody.position;
        const tgt = pathPoints[probeWaypointIdx];
        if(!tgt){
          const tSec = (now - probeStartMs)/1000;
          clearProbe();
          setProbeUI(pathName, 'DONE', tSec, probeWallHits);
          return;
        }

        const d = Math.hypot(tgt.x - cur.x, tgt.y - cur.y);
        const step = speed * dt;
        let next = tgt;
        if(d > step){
          const u = step / Math.max(1e-6, d);
          next = {x: cur.x + (tgt.x - cur.x)*u, y: cur.y + (tgt.y - cur.y)*u};
        } else {
          probeWaypointIdx++;
        }

        const hit = collidesWithWallsAt(next);
        if(hit) probeWallHits++;

        Body.setPosition(probeBody, next);

        if(reachedCenter(next)){
          const tSec = (now - probeStartMs)/1000;
          clearProbe();
          setProbeUI(pathName, 'PASS ✅', tSec, probeWallHits);
          return;
        }

        const tSec = (now - probeStartMs)/1000;
        if(tSec > 25){
          clearProbe();
          setProbeUI(pathName, 'TIMEOUT', tSec, probeWallHits);
          return;
        }

        if(Math.floor(tSec*10)%10===0){
          setProbeUI(pathName, 'RUNNING…', tSec, probeWallHits);
        }
        return;
      }

      const input = getInput ? getInput() : {keys:{left:false,right:false,up:false,down:false}, padVec:{x:0,y:0}};
      let gx = ((input.keys.right ? 1 : 0) - (input.keys.left ? 1 : 0));
      let gy = ((input.keys.down ? 1 : 0) - (input.keys.up ? 1 : 0));
      gx += input.padVec.x;
      gy += input.padVec.y;

      const mag = Math.hypot(gx, gy);
      if(mag > 0.001){
        gx = (gx / Math.max(1, mag)) * maxG;
        gy = (gy / Math.max(1, mag)) * maxG;
      } else {
        gx = 0;
        gy = 0;
      }
      engine.world.gravity.x = gx;
      engine.world.gravity.y = gy;
    });

    return {
      build: build,
      buildPath: buildPath,
      computeTracePath: computeTracePath,
      runProbe: runProbe,
      stopProbe: stopProbe,
      resetBall: resetBall,
      getBallState: getBallState,
      setBallState: setBallState,
      hasReachedCenter: hasReachedCenter,
      setWarn: onWarn
    };
  }

  global.MazeEngine = {create:createMazeEngine};
})(window);
