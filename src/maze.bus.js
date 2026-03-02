(function(global){
  const EVENTS = {
    TRACE_UPDATE: 'TRACE_UPDATE',
    TRACE_CLEARED: 'TRACE_CLEARED',
    TRACE_MODE_CHANGED: 'TRACE_MODE_CHANGED',
    POWER_SPAWNED: 'POWER_SPAWNED',
    POWER_COLLECTED: 'POWER_COLLECTED',
    POWER_ACTIVATED: 'POWER_ACTIVATED',
    POWER_DEACTIVATED: 'POWER_DEACTIVATED'
  };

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

    function once(event, handler){
      const unsubscribe = on(event, function(payload){
        unsubscribe();
        handler(payload);
      });
      return unsubscribe;
    }

    function off(event, handler){
      const set = listeners.get(event);
      if(!set) return;
      set.delete(handler);
      if(set.size === 0) listeners.delete(event);
    }

    function emit(event, payload){
      const set = listeners.get(event);
      if(!set) return;
      for(const handler of set){
        try {
          handler(payload);
        } catch (err) {
          console.error('[DEV LAB][BUS] handler error for', event, err);
          if(event !== 'ui:error'){
            emit('ui:error', {message:'Event handler failed', event:event, detail:err});
          }
        }
      }
    }

    function clear(event){
      if(typeof event === 'string'){
        listeners.delete(event);
        return;
      }
      listeners.clear();
    }

    return {
      on:on,
      once:once,
      off:off,
      emit:emit,
      clear:clear,
      events:EVENTS
    };
  }

  global.MazeBus = {create:createMazeBus, EVENTS:EVENTS};
})(window);
