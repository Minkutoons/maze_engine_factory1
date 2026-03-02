(function(global){
  function createMazeBus(){
    const listeners = new Map();

    function on(event, handler){
      if(!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return function off(){
        const set = listeners.get(event);
        if(!set) return;
        set.delete(handler);
      };
    }

    function emit(event, payload){
      const set = listeners.get(event);
      if(!set) return;
      for(const handler of set){
        try {
          handler(payload);
        } catch (err) {
          console.error('[DEV LAB][BUS] handler error for', event, err);
        }
      }
    }

    return {on:on, emit:emit};
  }

  global.MazeBus = {create:createMazeBus};
})(window);
