/* Sportlab themes: whole-app looks (background + highlight colour) that anyone can pick in Profile. */
(function () {
  'use strict';

  const BASES = {
    midnight: { bg: '#020617', card: '#0f172a', line: '#1e293b', meta: '#020617' },
    carbon: { bg: '#080808', card: '#171717', line: '#262626', meta: '#080808' },
    ember: { bg: '#0e0908', card: '#1b1513', line: '#2b2421', meta: '#0e0908' },
    forest: { bg: '#030f0b', card: '#0b1d17', line: '#152d25', meta: '#030f0b' },
    plum: { bg: '#0c0619', card: '#18102a', line: '#271d3f', meta: '#0c0619' }
  };
  const ACCENTS = { cyan: '#22d3ee', violet: '#a78bfa', emerald: '#34d399', amber: '#fbbf24', rose: '#fb7185', blue: '#60a5fa' };
  const ACCENT_NAMES = { cyan: 'Ice', violet: 'Violet', emerald: 'Jade', amber: 'Gold', rose: 'Rose', blue: 'Ocean' };
  const TEMPLATES = [
    { id: 'midnight-ice', name: 'Midnight Ice', base: 'midnight', accent: 'cyan' },
    { id: 'ocean', name: 'Deep Ocean', base: 'midnight', accent: 'blue' },
    { id: 'carbon-gold', name: 'Carbon Gold', base: 'carbon', accent: 'amber' },
    { id: 'fight-night', name: 'Fight Night', base: 'carbon', accent: 'rose' },
    { id: 'jungle', name: 'Jungle', base: 'forest', accent: 'emerald' },
    { id: 'sunset', name: 'Sunset', base: 'ember', accent: 'rose' },
    { id: 'desert', name: 'Desert', base: 'ember', accent: 'amber' },
    { id: 'royal', name: 'Royal', base: 'plum', accent: 'violet' }
  ];

  const baseOf = state => (BASES[state.base] ? state.base : 'midnight');
  const accentOf = state => (ACCENTS[state.theme] ? state.theme : 'cyan');

  /** Put the saved look on the page (called on every render). */
  function apply(state) {
    const base = baseOf(state);
    document.documentElement.setAttribute('data-base', base);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', BASES[base].meta);
  }

  function preview(t, selected) {
    const b = BASES[t.base];
    const a = ACCENTS[t.accent];
    return `<button type="button" role="radio" aria-checked="${selected}" data-look="${t.id}"
      class="group rounded-2xl border-2 p-1.5 text-left transition-transform active:scale-95 ${selected ? 'border-white' : 'border-transparent hover:border-slate-600'}">
      <span class="block overflow-hidden rounded-xl" style="background:${b.bg};border:1px solid ${b.line}" aria-hidden="true">
        <span class="flex items-center gap-1 px-2 pt-2"><span class="h-2.5 w-2.5 rounded" style="background:${a}"></span><span class="h-1.5 w-8 rounded-full" style="background:${b.line}"></span></span>
        <span class="m-2 block rounded-lg p-2" style="background:${b.card};border:1px solid ${b.line}">
          <span class="block h-1.5 w-10 rounded-full" style="background:${b.line}"></span>
          <span class="mt-1.5 block h-3.5 rounded-md" style="background:linear-gradient(135deg, ${a}, ${a}cc)"></span>
        </span>
      </span>
      <span class="mt-1.5 flex items-center justify-between gap-1 px-0.5 text-xs font-semibold ${selected ? 'text-white' : 'text-slate-300'}">${t.name}${selected ? '<span aria-hidden="true">✓</span>' : ''}</span>
    </button>`;
  }

  function renderCard(state) {
    const base = baseOf(state);
    const accent = accentOf(state);
    return `<section class="rounded-3xl border border-slate-800 bg-slate-900/70 p-5" aria-labelledby="look-title">
      <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Your look</p>
      <h2 id="look-title" class="mt-1 font-display text-xl font-bold text-white">🎨 Pick your theme</h2>
      <p class="mt-1 text-sm text-slate-400">Changes the colours of the whole app on this device. Tap one to try it.</p>
      <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Theme">
        ${TEMPLATES.map(t => preview(t, t.base === base && t.accent === accent)).join('')}
      </div>
      <p class="mt-4 text-sm font-semibold text-slate-200">Highlight colour</p>
      <div class="mt-2 flex flex-wrap gap-2.5" role="radiogroup" aria-label="Highlight colour">
        ${Object.entries(ACCENTS).map(([id, color]) => `<button type="button" role="radio" aria-checked="${id === accent}" data-look-accent="${id}" title="${ACCENT_NAMES[id]}" aria-label="${ACCENT_NAMES[id]}"
          class="h-9 w-9 rounded-full transition-transform active:scale-90 ${id === accent ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''}" style="background:${color}"></button>`).join('')}
      </div>
      <p class="mt-4 text-sm font-semibold text-slate-200">Background</p>
      <div class="mt-2 flex flex-wrap gap-2.5" role="radiogroup" aria-label="Background">
        ${Object.entries(BASES).map(([id, b]) => `<button type="button" role="radio" aria-checked="${id === base}" data-look-base="${id}" title="${id[0].toUpperCase() + id.slice(1)}" aria-label="${id} background"
          class="h-9 w-9 rounded-full border border-slate-600 transition-transform active:scale-90 ${id === base ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''}" style="background:linear-gradient(135deg, ${b.card}, ${b.bg})"></button>`).join('')}
      </div>
    </section>`;
  }

  function bind(root, ctx) {
    const set = (changes) => {
      Object.assign(ctx.state, changes);
      ctx.save();
      ctx.render();
    };
    root.querySelectorAll('[data-look]').forEach(b => {
      b.onclick = () => { const t = TEMPLATES.find(x => x.id === b.dataset.look); if (t) set({ base: t.base, theme: t.accent }); };
    });
    root.querySelectorAll('[data-look-accent]').forEach(b => { b.onclick = () => set({ theme: b.dataset.lookAccent }); });
    root.querySelectorAll('[data-look-base]').forEach(b => { b.onclick = () => set({ base: b.dataset.lookBase }); });
  }

  window.SportlabThemes = { apply, renderCard, bind, TEMPLATES };
})();
