(function(global){
  function createMazeStore(options){
    const key = (options && options.key) || 'maze-web-s1-state';

    function load(){
      try {
        const raw = localStorage.getItem(key);
        if(!raw) return null;
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : null;
      } catch (err) {
        console.warn('[DEV LAB][STORE] load failed', err);
        return null;
      }
    }

    function save(state){
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch (err) {
        console.warn('[DEV LAB][STORE] save failed', err);
      }
    }

    return {load:load, save:save};
  }

  global.MazeStore = {create:createMazeStore};
})(window);
