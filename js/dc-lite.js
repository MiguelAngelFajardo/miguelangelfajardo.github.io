/* dc-lite: renderizador mínimo para las páginas de miguelangelfajardo.
   Lee la plantilla <template id="tpl">, la rellena con renderVals()
   y actualiza el DOM sin recrear los elementos que no cambian. */
(function () {
  'use strict';

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch) {
      this.state = Object.assign({}, this.state, typeof patch === 'function' ? patch(this.state) : patch);
      if (this.__app) this.__app.schedule();
    }
  }
  window.DCLogic = DCLogic;

  const HOLE = /\{\{\s*([^}]*?)\s*\}\}/g;
  const ONLY_HOLE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/;

  function lookup(expr, scope) {
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^'.*'$|^".*"$/.test(expr)) return expr.slice(1, -1);
    const parts = expr.split('.');
    let v;
    for (let i = scope.length - 1; i >= 0; i--) {
      if (scope[i] && Object.prototype.hasOwnProperty.call(scope[i], parts[0])) { v = scope[i][parts[0]]; break; }
    }
    for (let k = 1; k < parts.length; k++) { if (v == null) return undefined; v = v[parts[k]]; }
    return v;
  }
  function text(s, scope) {
    return s.replace(HOLE, (m, e) => { const v = lookup(e, scope); return v == null ? '' : String(v); });
  }

  /* Construye un árbol virtual simple a partir de la plantilla */
  function build(node, scope, out) {
    if (node.nodeType === 3) { out.push({ t: '#text', v: text(node.nodeValue, scope) }); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-for') {
      const m = ONLY_HOLE.exec(node.getAttribute('list') || '');
      const list = m ? lookup(m[1], scope) : null;
      const as = node.getAttribute('as') || 'item';
      (Array.isArray(list) ? list : []).forEach((item, i) => {
        const s = {}; s[as] = item; s.index = i;
        node.childNodes.forEach(c => build(c, scope.concat([s]), out));
      });
      return;
    }
    if (tag === 'sc-if') {
      const m = ONLY_HOLE.exec(node.getAttribute('value') || '');
      if (m && lookup(m[1], scope)) node.childNodes.forEach(c => build(c, scope, out));
      return;
    }
    const el = { t: tag, a: {}, on: {}, c: [] };
    for (const at of Array.from(node.attributes)) {
      const n = at.name, val = at.value;
      if (/^on[a-z]+$/i.test(n)) {
        const m = ONLY_HOLE.exec(val);
        const fn = m ? lookup(m[1], scope) : null;
        if (typeof fn === 'function') el.on[n.slice(2).toLowerCase()] = fn;
        continue;
      }
      if (n.startsWith('hint-')) continue;
      el.a[n] = text(val, scope);
    }
    const kids = tag === 'template' ? node.content.childNodes : node.childNodes;
    kids.forEach(c => build(c, scope, el.c));
    out.push(el);
  }

  const PASSIVE = { touchstart: false, touchmove: false };
  function create(v) {
    if (v.t === '#text') { const n = document.createTextNode(v.v); n.__v = v.v; return n; }
    const ns = v.t === 'svg' || v.inSvg ? 'http://www.w3.org/2000/svg' : null;
    const el = ns ? document.createElementNS(ns, v.t) : document.createElement(v.t);
    el.__a = {};
    if (v.t === 'video') {
      /* iOS: silenciar y marcar como inline ANTES de asignar la fuente */
      if ('muted' in v.a) { el.muted = true; el.defaultMuted = true; el.setAttribute('muted', ''); }
      if ('playsinline' in v.a) { el.playsInline = true; el.setAttribute('playsinline', ''); el.setAttribute('webkit-playsinline', ''); }
    }
    for (const k in v.a) { if (k !== 'src') el.setAttribute(k, v.a[k]); el.__a[k] = v.a[k]; }
    if ('src' in v.a) el.setAttribute('src', v.a.src);
    if (v.t === 'video' && 'autoplay' in v.a) {
      const go = () => { try { el.muted = true; const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} };
      el.addEventListener('loadedmetadata', go);
      el.addEventListener('canplay', go);
      setTimeout(go, 0);
    }
    bindEvents(el, v.on);
    v.c.forEach(c => { if (ns || v.t === 'svg') markSvg(c); el.appendChild(create(c)); });
    return el;
  }
  function markSvg(v) { if (v.t !== '#text') { v.inSvg = true; v.c.forEach(markSvg); } }
  function bindEvents(el, on) {
    el.__h = on;
    el.__b = el.__b || {};
    for (const type in on) {
      if (el.__b[type]) continue;
      el.__b[type] = true;
      el.addEventListener(type, e => { const f = el.__h && el.__h[type]; if (f) f(e); },
        type in PASSIVE ? { passive: PASSIVE[type] } : undefined);
    }
  }
  function same(n, v) {
    if (v.t === '#text') return n.nodeType === 3;
    return n.nodeType === 1 && n.tagName.toLowerCase() === v.t;
  }
  function patch(n, v) {
    if (v.t === '#text') { if (n.__v !== v.v) { n.nodeValue = v.v; n.__v = v.v; } return; }
    const old = n.__a || {};
    for (const k in v.a) if (old[k] !== v.a[k]) n.setAttribute(k, v.a[k]);
    for (const k in old) if (!(k in v.a)) n.removeAttribute(k);
    n.__a = v.a;
    bindEvents(n, v.on);
    if (n.tagName === 'svg' || n.namespaceURI === 'http://www.w3.org/2000/svg') v.c.forEach(markSvg);
    morphChildren(n, v.c);
  }
  function morphChildren(parent, vs) {
    const kids = Array.from(parent.childNodes);
    vs.forEach((v, i) => {
      const n = kids[i];
      if (n && same(n, v)) patch(n, v);
      else if (n) parent.replaceChild(create(v), n);
      else parent.appendChild(create(v));
    });
    for (let i = kids.length - 1; i >= vs.length; i--) parent.removeChild(kids[i]);
  }

  window.mountDC = function (Component, props) {
    const tpl = document.getElementById('tpl');
    const root = document.getElementById('app');
    const comp = new Component(props || {});
    if (!comp.state) comp.state = {};
    let queued = false;
    const app = {
      render() {
        queued = false;
        const vals = comp.renderVals ? comp.renderVals() : {};
        const out = [];
        tpl.content.childNodes.forEach(c => build(c, [vals], out));
        morphChildren(root, out);
      },
      schedule() { if (!queued) { queued = true; Promise.resolve().then(() => app.render()); } }
    };
    comp.__app = app;
    app.render();
    return comp;
  };
})();
