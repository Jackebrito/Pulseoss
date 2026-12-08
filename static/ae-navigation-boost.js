(function(){
  'use strict';
  const VERSION = '4000-acompanhamentos-prod';
  const SESSION_KEY = 'ae-session-cache-v1';
  const SESSION_TTL_MS = 2 * 60 * 1000;
  function now(){ return Date.now(); }
  function readJson(key){ try { return JSON.parse(localStorage.getItem(key)||'null'); } catch(e){ return null; } }
  function writeJson(key,val){ try { localStorage.setItem(key, JSON.stringify(val)); } catch(e){} }
  function fresh(obj,ttl){ return !!(obj && obj.ts && (now() - obj.ts) < ttl); }
  function idle(fn,delay){
    if ('requestIdleCallback' in window) requestIdleCallback(fn,{timeout: delay || 1200});
    else setTimeout(fn, delay || 450);
  }
  async function warmSession(force){
    const cached = readJson(SESSION_KEY);
    if (!force && fresh(cached, SESSION_TTL_MS)) return cached;
    try {
      const r = await fetch('/api/auth/me', {credentials:'same-origin', cache:'no-store'});
      const j = await r.json().catch(()=>null);
      if (r.ok && j) {
        j.ts = now();
        writeJson(SESSION_KEY, j);
        return j;
      }
    } catch(e) {}
    return cached || null;
  }

  // Build 3991: prefetch de HTML e preload de scripts foram desativados.
  // O sistema agora carrega somente a tela solicitada pelo usuario, evitando
  // requests concorrentes e downloads duplicados por query strings de build.
  function warmScripts(){ return false; }
  function warmPages(){ return false; }
  function prefetchPage(){ return false; }
  function start(){ /* Session is loaded by the page/sidebar when needed. */ }
  window.AENavigationBoost = {version: VERSION, warmSession, warmScripts, warmPages, prefetchPage, disabledShellRouter: true};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();
