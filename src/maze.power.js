(function(global){
  const POWER_TYPES = {
    FIREBALL: 'fireball',
    SUPERBALL: 'superball',
    ROCKET: 'rocket'
  };

  const POWER_CONFIG = {
    fireball: {
      durationMs: 7000,
      color: '255,120,40',
      speedMultiplier: 1,
      trailLen: 10,
      auraScale: 1.15
    },
    superball: {
      durationMs: 8000,
      color: '120,220,255',
      speedMultiplier: 1,
      trailLen: 14,
      auraScale: 1.30
    },
    rocket: {
      durationMs: 6000,
      color: '255,220,120',
      speedMultiplier: 1.8,
      trailLen: 22,
      auraScale: 1.2
    }
  };

  function randomId(){
    if(global.crypto && typeof global.crypto.randomUUID === 'function'){
      return global.crypto.randomUUID();
    }
    return 'pwr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function createPower(type, position){
    return {
      id: randomId(),
      type: type,
      position: {x: Number(position.x), y: Number(position.y)},
      active: true
    };
  }

  function getDuration(type){
    const conf = POWER_CONFIG[type] || POWER_CONFIG[POWER_TYPES.FIREBALL];
    return conf.durationMs;
  }

  function getConfig(type){
    return POWER_CONFIG[type] || POWER_CONFIG[POWER_TYPES.FIREBALL];
  }

  function mulberry32(a){
    return function(){
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seededIndex(seed, salt, len){
    if(len <= 0) return 0;
    const s = ((Number(seed) || 0) ^ (Number(salt) || 0)) >>> 0;
    const rng = mulberry32(s);
    return Math.floor(rng() * len);
  }

  global.MazePower = {
    POWER_TYPES: POWER_TYPES,
    POWER_CONFIG: POWER_CONFIG,
    createPower: createPower,
    getDuration: getDuration,
    getConfig: getConfig,
    seededIndex: seededIndex
  };
})(window);
