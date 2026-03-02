(function(global){
  function normalizeTrace(trace){
    const src = (trace && typeof trace === 'object') ? trace : {};
    return {
      mode: (typeof src.mode === 'string') ? src.mode : 'off',
      pathData: Array.isArray(src.pathData) ? src.pathData : [],
      lastUpdated: Number(src.lastUpdated) || 0
    };
  }

  function normalizeActivePower(activePower){
    const src = (activePower && typeof activePower === 'object') ? activePower : {};
    return {
      type: (typeof src.type === 'string' && src.type) ? src.type : null,
      expiresAt: Number(src.expiresAt) || 0
    };
  }

  function normalizePowerUps(powerUps){
    if(!Array.isArray(powerUps)) return [];
    return powerUps
      .filter(function(p){ return p && p.position && isFinite(p.position.x) && isFinite(p.position.y); })
      .map(function(p){
        return {
          id: String(p.id || ''),
          type: String(p.type || ''),
          active: p.active !== false,
          position: {x:Number(p.position.x), y:Number(p.position.y)}
        };
      });
  }

  function createMazeStore(options){
    const key = (options && options.key) || 'maze-web-s2-state';

    function load(){
      try {
        const raw = localStorage.getItem(key);
        if(!raw) return null;
        const parsed = JSON.parse(raw);
        if(!(parsed && typeof parsed === 'object')) return null;
        return Object.assign({}, parsed, {
          trace: normalizeTrace(parsed.trace),
          powerUps: normalizePowerUps(parsed.powerUps),
          activePower: normalizeActivePower(parsed.activePower)
        });
      } catch (err) {
        console.warn('[DEV LAB][STORE] load failed', err);
        return null;
      }
    }

    function save(state){
      try {
        const normalized = Object.assign({}, state || {}, {
          trace: normalizeTrace(state && state.trace),
          powerUps: normalizePowerUps(state && state.powerUps),
          activePower: normalizeActivePower(state && state.activePower)
        });
        localStorage.setItem(key, JSON.stringify(normalized));
      } catch (err) {
        console.warn('[DEV LAB][STORE] save failed', err);
      }
    }

    function merge(partial){
      const current = load() || {};
      const merged = Object.assign({}, current, partial || {});
      save(merged);
      return merged;
    }

    function clear(){
      try {
        localStorage.removeItem(key);
      } catch (err) {
        console.warn('[DEV LAB][STORE] clear failed', err);
      }
    }

    return {load:load, save:save, merge:merge, clear:clear};
  }

  global.MazeStore = {create:createMazeStore};
})(window);
