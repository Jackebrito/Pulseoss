(function(){
  const originalFetch = window.fetch.bind(window);
  const rescueMarker = 'x-ae-line-day-rescue';
  const today = () => new Date().toISOString().slice(0,10);
  function validDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(String(d||''));}
  function savedDay(){
    try{
      const el = document.querySelector('#searchData');
      if(el && validDate(el.value)) return el.value;
      const v = localStorage.getItem('ae-agenda-selected-date');
      if(validDate(v)) return v;
    }catch(e){}
    return today();
  }
  function dateFromUrl(url){
    try{
      const u = new URL(url, location.origin);
      const data = u.searchParams.get('data');
      if(validDate(data)) return data;
      const inicio = u.searchParams.get('inicio');
      const fim = u.searchParams.get('fim');
      if(validDate(inicio) && (!fim || fim === inicio)) return inicio;
    }catch(e){}
    return savedDay();
  }
  function shouldRescue(url){
    try{
      const u = new URL(url, location.origin);
      const p = u.pathname;
      if(p === '/api/agenda/linha-dia-resgate') return false;
      return p === '/atividades/buscar' || p === '/agenda/dados' || p === '/api/agenda/dia' || p === '/api/agenda/periodo';
    }catch(e){return false;}
  }
  function arrayFromPayload(j){
    if(!j) return [];
    if(Array.isArray(j)) return j;
    return j.items || j.atividades || j.reunioes || [];
  }
  function isEmptyPayload(j){return arrayFromPayload(j).length === 0;}
  function normalizeItems(rescue){
    const list = rescue?.items || rescue?.items_resgate_forcado || rescue?.items_recuperacao_abertos || rescue?.items_dia_exato || [];
    return Array.isArray(list) ? list : [];
  }
  async function getRescue(day){
    const url = `/api/agenda/linha-dia-resgate?data=${encodeURIComponent(day)}&incluir_todos_abertos=true`;
    const r = await originalFetch(url,{cache:'no-store',headers:{[rescueMarker]:'1'}});
    const j = await r.json().catch(()=>({}));
    const items = normalizeItems(j);
    if(items.length){
      try{localStorage.setItem('ae-cache-agenda-day-'+day, JSON.stringify({ts:Date.now(), value:{items}}));}catch(e){}
    }
    return {json:j,items};
  }
  function cloneHeaders(resp){
    const h = new Headers(resp.headers || {});
    h.set('content-type','application/json; charset=utf-8');
    h.set('x-ae-line-day-rescued','1');
    return h;
  }
  window.fetch = async function(input, init){
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const headers = init && init.headers ? new Headers(init.headers) : new Headers();
    if(headers.get(rescueMarker) === '1' || !shouldRescue(url)) return originalFetch(input, init);
    const resp = await originalFetch(input, init);
    let json = null;
    try{ json = await resp.clone().json(); }catch(e){ return resp; }
    if(!isEmptyPayload(json)) return resp;
    try{
      const day = dateFromUrl(url);
      const rescue = await getRescue(day);
      if(!rescue.items.length) return resp;
      const patched = Object.assign({}, json, {
        status: json.status || 'ok',
        ok: json.ok !== false,
        items: rescue.items,
        atividades: rescue.items,
        reunioes: rescue.items,
        resumo: rescue.json.resumo || json.resumo || {},
        total: rescue.items.length,
        total_resgatado_frontend: rescue.items.length,
        origem_resgate_frontend: 'api/agenda/linha-dia-resgate'
      });
      console.warn('[AE] Linha do Dia recuperada pelo frontend:', rescue.items.length, 'item(ns) para', day);
      return new Response(JSON.stringify(patched), {status: resp.status, statusText: resp.statusText, headers: cloneHeaders(resp)});
    }catch(e){
      console.warn('[AE] Falha no resgate frontend da Linha do Dia', e);
      return resp;
    }
  };
  window.AE_LINE_DAY_RESCUE_ACTIVE = true;
})();
