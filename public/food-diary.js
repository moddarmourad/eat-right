/* Sportlab food diary: a day log of meals with worldwide food search, barcode lookup and quick add.
   Used by index.html through window.SportlabDiary.render(ctx) and window.SportlabDiary.bind(ctx), where ctx
   gives { state, save, render, esc, targets, track, todayISO }. All data stays in this browser. */
(function () {
  const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
  const MAX_RECENT = 30;
  const KEEP_DAYS = 400;

  const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const round1 = value => Math.round(num(value) * 10) / 10;
  const fmtInt = value => Math.round(num(value)).toLocaleString();

  function isoFromDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function shiftDate(iso, days) {
    const date = new Date(`${iso}T00:00:00`);
    date.setDate(date.getDate() + days);
    return isoFromDate(date);
  }

  function ensure(state, todayISO) {
    if (!state.diary || typeof state.diary !== 'object' || Array.isArray(state.diary)) state.diary = {};
    if (!Array.isArray(state.recentFoods)) state.recentFoods = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(state.diaryDate || ''))) state.diaryDate = todayISO();
    const oldest = shiftDate(todayISO(), -KEEP_DAYS);
    Object.keys(state.diary).forEach(date => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < oldest || !Array.isArray(state.diary[date])) delete state.diary[date];
    });
  }

  function cleanFood(food) {
    const per = food && food.per100g ? food.per100g : {};
    return {
      id: String(food.id || `food-${Date.now()}`),
      name: String(food.name || 'Food').slice(0, 120),
      brand: food.brand ? String(food.brand).slice(0, 80) : '',
      source: food.source ? String(food.source) : '',
      per100g: {
        kcal: num(per.kcal), protein: num(per.protein), carbs: num(per.carbs), fat: num(per.fat),
        fiber: per.fiber == null ? null : num(per.fiber), sugar: per.sugar == null ? null : num(per.sugar)
      },
      servings: Array.isArray(food.servings)
        ? food.servings.filter(s => s && num(s.grams) > 0 && s.label).slice(0, 8).map(s => ({ label: String(s.label).slice(0, 40), grams: num(s.grams) }))
        : []
    };
  }

  function scaled(per100g, grams) {
    const factor = num(grams) / 100;
    return {
      kcal: num(per100g.kcal) * factor,
      protein: num(per100g.protein) * factor,
      carbs: num(per100g.carbs) * factor,
      fat: num(per100g.fat) * factor
    };
  }

  function sumEntries(entries) {
    return entries.reduce((total, entry) => {
      const n = scaled(entry.per100g || {}, entry.grams);
      total.kcal += n.kcal; total.protein += n.protein; total.carbs += n.carbs; total.fat += n.fat;
      return total;
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  }

  function dayLabel(iso, todayISO) {
    const today = todayISO();
    if (iso === today) return 'Today';
    if (iso === shiftDate(today, -1)) return 'Yesterday';
    if (iso === shiftDate(today, 1)) return 'Tomorrow';
    return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function ring(eaten, goal) {
    const r = 54;
    const c = 2 * Math.PI * r;
    const ratio = goal > 0 ? Math.min(eaten / goal, 1) : 0;
    const over = goal > 0 && eaten > goal;
    return `
      <svg viewBox="0 0 132 132" class="sl-ring" aria-hidden="true">
        <defs>
          <linearGradient id="sl-ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style="stop-color:${over ? '#fb7185' : 'rgb(var(--ac-300))'}"/>
            <stop offset="100%" style="stop-color:${over ? '#f43f5e' : 'rgb(var(--ac-alt))'}"/>
          </linearGradient>
        </defs>
        <circle cx="66" cy="66" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="12"/>
        <circle cx="66" cy="66" r="${r}" fill="none" stroke="url(#sl-ring-grad)" stroke-width="12" stroke-linecap="round"
          stroke-dasharray="${(c * ratio).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 66 66)" class="sl-ring-arc"/>
      </svg>`;
  }

  function render(ctx) {
    const { state, esc, todayISO } = ctx;
    ensure(state, todayISO);
    const isMember = !!(ctx.ownedDisciplines && ctx.ownedDisciplines.size);
    const targets = ctx.targets();
    const goal = targets ? targets : { calories: 2000, protein: 150, carbs: 200, fat: 67 };
    const entries = state.diary[state.diaryDate] || [];
    const total = sumEntries(entries);
    const remaining = goal.calories - total.kcal;
    const isToday = state.diaryDate === todayISO();
    const previous = state.diary[shiftDate(state.diaryDate, -1)] || [];
    const copyHtml = !entries.length && previous.length ? `
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-cyan-400/30 bg-cyan-400/5 px-4 py-3">
        <p class="text-sm text-slate-200">Eat the same as the day before? Copy ${previous.length} ${previous.length === 1 ? 'food' : 'foods'} (${fmtInt(sumEntries(previous).kcal)} kcal) in one tap.</p>
        <button type="button" data-diary-copy class="rounded-xl border border-cyan-400/40 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/10">Copy previous day</button>
      </div>` : '';

    const nowMeal = mealForNow();
    const recents = recentLogs(state, todayISO);
    const water = num(state.water && state.water[state.diaryDate]);

    const mealsHtml = MEALS.map(meal => {
      const items = entries.filter(entry => entry.meal === meal);
      const sub = sumEntries(items);
      const isNow = isToday && meal === nowMeal;
      return `
        <section class="sl-meal rounded-2xl border ${isNow ? 'sl-meal-now border-cyan-400/40' : 'border-slate-800'} bg-slate-900 overflow-hidden" aria-labelledby="meal-${meal}">
          <div class="flex items-center gap-3 px-4 py-3">
            <div class="min-w-0 flex-1">
              <h3 id="meal-${meal}" class="font-display text-base font-bold text-white leading-tight">${meal}${isNow ? ' <span class="ml-1 rounded-full bg-cyan-400/15 px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wider text-cyan-300">Now</span>' : ''}</h3>
              <p class="text-xs text-slate-400 tabular-nums">${items.length ? `${fmtInt(sub.kcal)} kcal · P ${fmtInt(sub.protein)} · C ${fmtInt(sub.carbs)} · F ${fmtInt(sub.fat)}` : 'Nothing yet'}</p>
            </div>
            <button type="button" data-diary-add="${meal}" aria-label="Add food to ${meal}" class="sl-plus flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl font-semibold">+</button>
          </div>
          ${items.length ? `<ul class="divide-y divide-slate-800 border-t border-slate-800">${items.map(entry => {
            const n = scaled(entry.per100g || {}, entry.grams);
            return `
              <li class="flex items-center gap-2 px-4 py-2.5">
                <button type="button" data-diary-edit="${esc(entry.id)}" class="min-w-0 flex-1 text-left rounded-lg -mx-1 px-1 py-0.5 hover:bg-slate-800/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
                  <span class="block truncate text-sm font-medium text-slate-100">${esc(entry.name)}</span>
                  <span class="block truncate text-xs text-slate-400">${entry.brand ? `${esc(entry.brand)} · ` : ''}${entry.time ? `${esc(entry.time)} · ` : ''}${esc(entry.label || `${round1(entry.grams)} g`)} · P ${round1(n.protein)} · C ${round1(n.carbs)} · F ${round1(n.fat)}</span>
                </button>
                <span class="text-sm font-semibold text-slate-200 tabular-nums">${fmtInt(n.kcal)}</span>
                <button type="button" data-diary-remove="${esc(entry.id)}" aria-label="Remove ${esc(entry.name)}" class="w-8 h-8 shrink-0 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-slate-800">✕</button>
              </li>`;
          }).join('')}</ul>` : ''}
        </section>`;
    }).join('');

    const macroChip = (label, value, target, color) => {
      const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
      return `
        <div class="min-w-0">
          <div class="flex items-baseline justify-between gap-1 text-xs">
            <span class="font-semibold text-slate-200">${label}</span>
            <span class="tabular-nums text-slate-400"><span class="text-white">${fmtInt(value)}</span>/${fmtInt(target)}g</span>
          </div>
          <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${Math.round(target)}" aria-valuenow="${Math.round(value)}">
            <div class="h-full rounded-full ${color} sl-bar" style="width:${pct.toFixed(1)}%"></div>
          </div>
        </div>`;
    };

    return `
      <section class="sl-card sl-hero sl-food-hero rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-5" aria-labelledby="diary-title">
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Food diary</p>
            <h1 id="diary-title" class="font-display text-2xl font-bold text-white">${esc(dayLabel(state.diaryDate, todayISO))}</h1>
          </div>
          <div class="flex items-center gap-1 rounded-2xl border border-slate-800 bg-slate-950 p-1" role="group" aria-label="Choose day">
            <button type="button" data-diary-day="-1" aria-label="Previous day" class="h-9 w-9 rounded-xl text-lg text-slate-300 hover:bg-slate-800 hover:text-white">‹</button>
            ${isToday ? '' : '<button type="button" data-diary-day="0" class="h-9 rounded-xl px-3 text-xs font-semibold text-cyan-300 hover:bg-slate-800">Today</button>'}
            <button type="button" data-diary-day="1" aria-label="Next day" class="h-9 w-9 rounded-xl text-lg text-slate-300 hover:bg-slate-800 hover:text-white">›</button>
          </div>
        </div>

        <div class="grid grid-cols-[auto,1fr] items-center gap-5">
          <div class="relative h-32 w-32 text-slate-100 sm:h-40 sm:w-40">
            ${ring(total.kcal, goal.calories)}
            <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span class="font-display text-[28px] font-bold leading-none tabular-nums ${remaining < 0 ? 'text-rose-300' : 'text-white'}">${fmtInt(Math.abs(remaining))}</span>
              <span class="mt-1 text-[11px] text-slate-400">${remaining < 0 ? 'kcal over' : 'kcal left'}</span>
            </div>
          </div>
          <div class="min-w-0 space-y-3">
            <p class="text-xs text-slate-400 tabular-nums"><span class="font-semibold text-white">${fmtInt(total.kcal)}</span> eaten · ${fmtInt(goal.calories)} goal</p>
            ${macroChip('Protein', total.protein, goal.protein, 'bg-rose-400')}
            ${macroChip('Carbs', total.carbs, goal.carbs, 'bg-amber-400')}
            ${macroChip('Fat', total.fat, goal.fat, 'bg-sky-400')}
          </div>
        </div>

        ${scanEnabled ? `<button type="button" data-meal-scan class="sl-scan-cta ${isMember ? '' : 'sl-scan-locked'} flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left">
          <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-950/30 text-2xl" aria-hidden="true">📸</span>
          <span class="min-w-0 flex-1">
            <span class="block text-base font-bold leading-tight">Scan my plate${isMember ? '' : ' <span class="ml-1 rounded-full bg-slate-950/30 px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide">🔒 Members</span>'}</span>
            <span class="block text-xs opacity-80">${isMember ? 'Snap a photo · every food and its macros, in seconds' : (ctx.inPlayApp ? 'For members: sign in with a member account' : 'Included with any membership · AED 50 / month')}</span>
          </span>
          <span class="text-xl font-bold" aria-hidden="true">›</span>
        </button>` : ''}
        <div class="grid grid-cols-4 gap-2" role="group" aria-label="Log quickly">
          <button type="button" data-food-quick="search" class="sl-action"><span aria-hidden="true">🔍</span>Search</button>
          <button type="button" data-food-quick="scan" class="sl-action"><span aria-hidden="true">🏷️</span>Barcode</button>
          <button type="button" data-food-quick="quick" class="sl-action"><span aria-hidden="true">✏️</span>Calories</button>
          <button type="button" data-water="250" class="sl-action sl-action-water"><span aria-hidden="true">💧</span><span class="tabular-nums">${water ? `${Number((water / 1000).toFixed(2))} L` : '+250 ml'}</span></button>
        </div>
        ${targets ? '' : '<p class="text-xs text-slate-400">Using a 2,000 kcal default. <button type="button" data-scroll-to="macro-form" class="font-semibold text-cyan-300 underline-offset-2 hover:underline">Set my own targets</button></p>'}
      </section>
      ${recents.length ? `
        <section aria-labelledby="log-again-title">
          <div class="mb-2 flex items-baseline justify-between px-1">
            <h2 id="log-again-title" class="text-sm font-bold text-white">Log again</h2>
            <span class="text-xs text-slate-500">One tap adds to ${isToday ? nowMeal : 'Snacks'}</span>
          </div>
          <div class="sl-rail -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            ${recents.map((item, index) => `
              <button type="button" data-log-again="${index}" class="sl-again shrink-0 max-w-[210px] rounded-2xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-left">
                <span class="flex items-center gap-2">
                  <span class="min-w-0 flex-1 truncate text-sm font-semibold text-white">${esc(item.name)}</span>
                  <span class="sl-again-plus flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold" aria-hidden="true">+</span>
                </span>
                <span class="block truncate text-xs text-slate-400">${esc(item.label || `${round1(item.grams)} g`)} · ${fmtInt(scaled(item.per100g || {}, item.grams).kcal)} kcal</span>
              </button>`).join('')}
          </div>
        </section>` : ''}
      ${copyHtml}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${mealsHtml}</div>`;
  }

  // The meal people are most likely logging right now.
  function mealForNow() {
    const hour = new Date().getHours();
    if (hour >= 4 && hour < 11) return 'Breakfast';
    if (hour >= 11 && hour < 16) return 'Lunch';
    if (hour >= 16 && hour < 18) return 'Snacks';
    return hour >= 18 && hour < 23 ? 'Dinner' : 'Snacks';
  }

  // Foods logged in the last three weeks, newest first, one per food and portion.
  function recentLogs(state, todayISO) {
    const from = shiftDate(todayISO(), -21);
    const seen = new Set();
    const out = [];
    Object.keys(state.diary).filter(date => date >= from).sort().reverse().forEach(date => {
      (state.diary[date] || []).slice().reverse().forEach(entry => {
        if (!entry || !entry.per100g || out.length >= 10) return;
        const key = `${entry.foodId || entry.name}|${round1(entry.grams)}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(entry);
      });
    });
    return out;
  }

  /* ---------- Add-food sheet (a separate overlay, so re-rendering the page never wipes it) ---------- */

  let sheet = null;
  let lastFocus = null;
  let searchTimer = null;
  let searchAbort = null;
  let scanStream = null;
  let scanTimer = null;
  let searchedThisSheet = false;

  function closeSheet() {
    stopScan();
    clearTimeout(searchTimer);
    if (searchAbort) searchAbort.abort();
    if (sheet) sheet.remove();
    sheet = null;
    document.documentElement.classList.remove('sl-sheet-open');
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  function stopScan() {
    clearInterval(scanTimer);
    scanTimer = null;
    if (scanStream) scanStream.getTracks().forEach(track => track.stop());
    scanStream = null;
  }

  function openSheet(ctx, meal, editEntry, startTab) {
    closeSheet();
    lastFocus = document.activeElement;
    searchedThisSheet = false;
    const { esc } = ctx;
    sheet = document.createElement('div');
    sheet.id = 'diary-sheet';
    sheet.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center sl-sheet-backdrop';
    sheet.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="sheet-title" class="sl-sheet w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
        <div class="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
          <div class="min-w-0">
            <h2 id="sheet-title" class="font-display text-xl font-bold text-white">${editEntry ? 'Edit food' : 'Add food'}</h2>
            <label class="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-400">to
              <select id="sheet-meal" class="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-semibold text-cyan-300">
                ${MEALS.map(m => `<option value="${m}" ${m === meal ? 'selected' : ''}>${m}</option>`).join('')}
              </select>
            </label>
          </div>
          <button type="button" id="sheet-close" aria-label="Close" class="w-10 h-10 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white text-lg">✕</button>
        </div>
        <div id="sheet-tabs" class="flex gap-1 mx-5 rounded-xl border border-slate-800 bg-slate-950 p-1 text-sm" role="tablist">
          <button type="button" role="tab" data-sheet-tab="search" class="flex-1 rounded-lg px-3 py-1.5 font-semibold">Search</button>
          <button type="button" role="tab" data-sheet-tab="barcode" class="flex-1 rounded-lg px-3 py-1.5 font-semibold">Barcode</button>
          <button type="button" role="tab" data-sheet-tab="quick" class="flex-1 rounded-lg px-3 py-1.5 font-semibold">Quick add</button>
        </div>
        <div id="sheet-body" class="flex-1 overflow-y-auto px-5 py-4"></div>
      </div>`;
    document.body.appendChild(sheet);
    document.documentElement.classList.add('sl-sheet-open');

    sheet.addEventListener('click', event => { if (event.target === sheet) closeSheet(); });
    sheet.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); closeSheet(); return; }
      if (event.key === 'Tab') {
        const focusable = [...sheet.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    sheet.querySelector('#sheet-close').onclick = closeSheet;
    sheet.querySelectorAll('[data-sheet-tab]').forEach(button => {
      button.onclick = () => showTab(ctx, button.getAttribute('data-sheet-tab'));
    });

    if (editEntry) {
      sheet.querySelector('#sheet-tabs').hidden = true;
      showDetail(ctx, cleanFood({ ...editEntry, id: editEntry.foodId || editEntry.id }), editEntry);
    } else if (startTab === 'scan') {
      // Opened from the Scan shortcut: go straight to the camera.
      setActiveTab('barcode');
      showBarcode(ctx, true);
    } else {
      showTab(ctx, startTab || 'search');
    }
  }

  function currentMeal() {
    const select = sheet && sheet.querySelector('#sheet-meal');
    return select && MEALS.includes(select.value) ? select.value : 'Snacks';
  }

  function setActiveTab(tab) {
    sheet.querySelectorAll('[data-sheet-tab]').forEach(button => {
      const active = button.getAttribute('data-sheet-tab') === tab;
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.className = `flex-1 rounded-lg px-3 py-1.5 font-semibold transition-colors ${active ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'}`;
    });
  }

  function showTab(ctx, tab) {
    stopScan();
    setActiveTab(tab);
    if (tab === 'barcode') return showBarcode(ctx, false);
    if (tab === 'quick') return showQuick(ctx);
    return showSearch(ctx);
  }

  function foodRow(esc, food, index) {
    const p = food.per100g;
    const serving = food.servings[0];
    const servingKcal = serving ? (p.kcal * serving.grams) / 100 : null;
    return `
      <li>
        <button type="button" data-food-index="${index}" class="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-800/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-semibold text-slate-100">${esc(food.name)}</span>
            <span class="block truncate text-xs text-slate-400">${food.brand ? `${esc(food.brand)} · ` : ''}${serving ? `${esc(serving.label)} = ${fmtInt(servingKcal)} kcal · ` : ''}100 g = ${fmtInt(p.kcal)} kcal</span>
          </span>
          <span class="shrink-0 text-[10px] font-semibold uppercase tracking-wider ${sourceTag(food)[1]}">${esc(sourceTag(food)[0])}</span>
        </button>
      </li>`;
  }

  function showSearch(ctx) {
    const { state, esc } = ctx;
    const body = sheet.querySelector('#sheet-body');
    body.innerHTML = `
      <label for="food-search" class="sr-only">Search foods</label>
      <div class="relative">
        <input id="food-search" type="search" autocomplete="off" maxlength="80" placeholder="Search any food, brand or dish" class="w-full rounded-xl border border-slate-700 bg-slate-950 pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400">
        <svg class="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      </div>
      <p id="food-status" role="status" class="mt-3 text-xs text-slate-400"></p>
      <ul id="food-results" class="mt-1 -mx-2 space-y-0.5"></ul>`;
    const input = body.querySelector('#food-search');
    const status = body.querySelector('#food-status');
    const list = body.querySelector('#food-results');
    let shown = [];

    const showList = foods => {
      shown = foods;
      list.innerHTML = foods.map((food, index) => foodRow(esc, food, index)).join('');
      list.querySelectorAll('[data-food-index]').forEach(button => {
        button.onclick = () => showDetail(ctx, shown[Number(button.getAttribute('data-food-index'))]);
      });
    };
    const showRecent = () => {
      const recent = state.recentFoods.map(cleanFood);
      status.textContent = recent.length ? 'Recent foods' : 'Search millions of foods from around the world: raw foods, dishes and packaged brands.';
      showList(recent);
    };

    input.oninput = () => {
      clearTimeout(searchTimer);
      const q = input.value.trim();
      if (q.length < 2) { if (searchAbort) searchAbort.abort(); showRecent(); return; }
      status.textContent = 'Searching…';
      searchTimer = setTimeout(async () => {
        if (searchAbort) searchAbort.abort();
        searchAbort = new AbortController();
        try {
          const response = await fetch(`/api/food/search?q=${encodeURIComponent(q)}`, { signal: searchAbort.signal });
          const data = await response.json().catch(() => ({}));
          if (!sheet || input.value.trim() !== q) return;
          if (!response.ok) throw new Error(data.error || 'Search failed.');
          const foods = (data.foods || []).map(cleanFood);
          status.textContent = foods.length ? `${foods.length} results for “${q}” · values per 100 g` : `No foods found for “${q}”. Try another spelling, or use Quick add.`;
          showList(foods);
          if (!searchedThisSheet) { searchedThisSheet = true; ctx.track('food_search'); }
        } catch (error) {
          if (error.name === 'AbortError' || !sheet) return;
          status.textContent = navigator.onLine === false ? 'You are offline. Recent foods and Quick add still work.' : 'Search is unavailable right now. Try again in a moment.';
          showList([]);
        }
      }, 350);
    };
    showRecent();
    input.focus();
  }

  const SOURCE_TAG = {
    USDA: ['Verified', 'text-cyan-300'],
    Sportlab: ['Recipe avg', 'text-cyan-300'],
    'Open Food Facts': ['Label', 'text-slate-400'],
    Community: ['Community', 'text-amber-300'],
    Custom: ['Yours', 'text-amber-300'],
    Estimate: ['Photo estimate', 'text-amber-300'],
    Coach: ['Coach estimate', 'text-amber-300']
  };

  // Branded rows from Sportlab are typical label values, not recipe averages.
  function sourceTag(food) {
    if (food.source === 'Sportlab' && food.brand) return ['Typical', 'text-cyan-300'];
    return SOURCE_TAG[food.source] || [food.source || '', 'text-slate-400'];
  }

  let zxingLoading = null;
  function loadZxing() {
    if (window.ZXing) return Promise.resolve(window.ZXing);
    if (!zxingLoading) {
      zxingLoading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/zxing-library.min.js';
        script.async = true;
        script.onload = () => (window.ZXing ? resolve(window.ZXing) : reject(new Error('Scanner failed to load.')));
        script.onerror = () => { zxingLoading = null; reject(new Error('Scanner failed to load.')); };
        document.head.appendChild(script);
      });
    }
    return zxingLoading;
  }

  // Returns a function that reads one frame and resolves to a barcode string or null.
  async function makeReader(video) {
    if ('BarcodeDetector' in window) {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'].filter(f => supported.includes(f));
        if (formats.includes('ean_13')) {
          const detector = new window.BarcodeDetector({ formats });
          return async () => {
            const codes = await detector.detect(video);
            return codes.length ? codes[0].rawValue : null;
          };
        }
      } catch (error) { /* fall back to ZXing */ }
    }
    const Z = await loadZxing();
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });
    return async () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return null;
      // Read the middle band of the picture, where the scan frame is.
      const cropW = Math.round(w * 0.9), cropH = Math.round(h * 0.5);
      canvas.width = Math.min(cropW, 1280);
      canvas.height = Math.round(canvas.width * cropH / cropW);
      g.drawImage(video, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, canvas.width, canvas.height);
      try {
        const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
        return reader.decode(bitmap).getText();
      } catch (error) {
        return null;
      } finally {
        reader.reset();
      }
    };
  }

  function showBarcode(ctx, startCamera) {
    stopScan();
    const { esc } = ctx;
    const body = sheet.querySelector('#sheet-body');
    const canCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    body.innerHTML = `
      ${canCamera ? `
        <div id="scan-view" class="hidden relative overflow-hidden rounded-2xl bg-black aspect-[4/3]">
          <video id="barcode-video" class="absolute inset-0 w-full h-full object-cover" playsinline muted></video>
          <div class="sl-scan-frame" aria-hidden="true"><span class="sl-scan-line"></span></div>
          <div class="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3">
            <button type="button" id="scan-torch" hidden aria-pressed="false" class="rounded-full bg-black/60 px-4 py-2 text-sm font-semibold text-white backdrop-blur">🔦 Flashlight</button>
            <button type="button" id="scan-stop" class="ml-auto rounded-full bg-black/60 px-4 py-2 text-sm font-semibold text-white backdrop-blur">Stop</button>
          </div>
        </div>
        <button type="button" id="barcode-scan" class="w-full rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300">📷 Scan with camera</button>
        <p class="mt-3 mb-1 text-center text-xs text-slate-400">or type the number under the barcode</p>` : ''}
      <form id="barcode-form" class="space-y-2">
        <label for="barcode-input" class="${canCamera ? 'sr-only' : 'block text-sm font-medium text-slate-200'}">Barcode number</label>
        <div class="flex gap-2">
          <input id="barcode-input" inputmode="numeric" autocomplete="off" maxlength="14" required placeholder="e.g. 6291003000000" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400 tabular-nums">
          <button type="submit" class="rounded-xl border border-cyan-400/40 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/10">Look up</button>
        </div>
      </form>
      <p id="barcode-status" role="status" class="mt-3 text-sm text-slate-400"></p>
      <div id="barcode-missing"></div>`;
    const status = body.querySelector('#barcode-status');
    const input = body.querySelector('#barcode-input');
    const missing = body.querySelector('#barcode-missing');

    const lookup = async code => {
      missing.innerHTML = '';
      status.textContent = `Looking up ${code}…`;
      try {
        const response = await fetch(`/api/food/barcode?code=${encodeURIComponent(code)}`);
        const data = await response.json().catch(() => ({}));
        if (!sheet) return;
        if (response.ok && data.food) { stopScan(); showDetail(ctx, cleanFood(data.food)); return; }
        if (response.status === 404) { status.textContent = ''; showAddProduct(ctx, missing, code); return; }
        status.textContent = data.error || 'Lookup is unavailable right now. Try again in a moment.';
      } catch (error) {
        if (sheet) status.textContent = 'Lookup is unavailable right now. Check your connection.';
      }
    };
    body.querySelector('#barcode-form').onsubmit = event => {
      event.preventDefault();
      const code = input.value.replace(/\D/g, '');
      if (code.length < 6 || code.length > 14) { status.textContent = 'Enter 6 to 14 digits.'; return; }
      lookup(code);
    };

    const scanButton = body.querySelector('#barcode-scan');
    if (scanButton) scanButton.onclick = async () => {
      const view = body.querySelector('#scan-view');
      const video = body.querySelector('#barcode-video');
      const torch = body.querySelector('#scan-torch');
      status.textContent = 'Starting camera…';
      try {
        scanStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
        if (!sheet) { stopScan(); return; }
        const track = scanStream.getVideoTracks()[0];
        const caps = track && track.getCapabilities ? track.getCapabilities() : {};
        if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (caps.torch) {
          torch.hidden = false;
          torch.onclick = async () => {
            const on = torch.getAttribute('aria-pressed') !== 'true';
            try {
              await track.applyConstraints({ advanced: [{ torch: on }] });
              torch.setAttribute('aria-pressed', on ? 'true' : 'false');
              torch.textContent = on ? '🔦 Light on' : '🔦 Flashlight';
              torch.classList.toggle('sl-torch-on', on);
            } catch (error) { status.textContent = 'This camera’s flashlight cannot be controlled from the browser.'; }
          };
        }
        video.srcObject = scanStream;
        view.classList.remove('hidden');
        scanButton.classList.add('hidden');
        await video.play();
        status.textContent = caps.torch ? 'Hold the barcode inside the frame. Dark? Turn on the flashlight.' : 'Hold the barcode inside the frame, about 15 cm away.';
        const read = await makeReader(video);
        let busy = false;
        scanTimer = setInterval(async () => {
          if (busy || !scanStream) return;
          busy = true;
          try {
            const raw = await read();
            const code = raw ? String(raw).replace(/\D/g, '') : '';
            if (code.length >= 6 && code.length <= 14 && scanStream) {
              stopScan();
              if (navigator.vibrate) navigator.vibrate(120);
              view.classList.add('hidden');
              scanButton.classList.remove('hidden');
              scanButton.textContent = '📷 Scan another';
              input.value = code;
              lookup(code);
            }
          } finally { busy = false; }
        }, 220);
      } catch (error) {
        stopScan();
        view.classList.add('hidden');
        scanButton.classList.remove('hidden');
        status.textContent = error && error.name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or type the number.'
          : 'Could not start the camera. Type the number under the barcode instead.';
      }
      const stop = body.querySelector('#scan-stop');
      if (stop) stop.onclick = () => { stopScan(); view.classList.add('hidden'); scanButton.classList.remove('hidden'); status.textContent = ''; };
    };
    if (startCamera && scanButton) scanButton.click(); else input.focus();
  }

  function showAddProduct(ctx, container, code) {
    container.innerHTML = `
      <form id="add-product" class="mt-2 space-y-3 rounded-2xl border border-amber-300/30 bg-amber-300/5 p-4">
        <div>
          <p class="font-semibold text-white">Not in any database yet</p>
          <p class="text-xs text-slate-400 mt-0.5">Copy the nutrition label once. It goes in your diary now, and everyone who scans ${ctx.esc(code)} after you will find it.</p>
        </div>
        <label class="block text-xs text-slate-400">Product name
          <input name="name" required minlength="2" maxlength="80" placeholder="e.g. Al Ain Water 500 ml" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500">
        </label>
        <label class="block text-xs text-slate-400">Brand (optional)
          <input name="brand" maxlength="60" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
        </label>
        <fieldset class="text-xs text-slate-400">
          <legend class="mb-1">The label's numbers are</legend>
          <div class="flex gap-2">
            <label class="flex-1 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200"><input type="radio" name="basis" value="100g" checked class="text-cyan-400 bg-transparent"> per 100 g / ml</label>
            <label class="flex-1 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200"><input type="radio" name="basis" value="serving" class="text-cyan-400 bg-transparent"> per serving</label>
          </div>
        </fieldset>
        <label class="block text-xs text-slate-400">Serving size in grams <span data-serving-hint>(optional)</span>
          <input name="servingGrams" type="number" inputmode="decimal" min="0.1" max="3000" step="any" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums">
        </label>
        <div class="grid grid-cols-2 gap-3">
          ${[['kcal', 'Calories (kcal)'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)']].map(([n, l]) => `
            <label class="text-xs text-slate-400">${l}
              <input name="${n}" type="number" inputmode="decimal" min="0" step="any" required class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums">
            </label>`).join('')}
        </div>
        <p id="add-product-error" role="alert" class="text-sm text-rose-300"></p>
        <button type="submit" class="w-full rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300">Save product</button>
      </form>`;
    const form = container.querySelector('#add-product');
    const error = form.querySelector('#add-product-error');
    const hint = form.querySelector('[data-serving-hint]');
    form.querySelectorAll('input[name=basis]').forEach(radio => {
      radio.onchange = () => {
        const perServing = form.elements.basis.value === 'serving';
        form.elements.servingGrams.required = perServing;
        hint.textContent = perServing ? '(required)' : '(optional)';
      };
    });
    form.elements.name.focus();
    form.onsubmit = async event => {
      event.preventDefault();
      error.textContent = '';
      const values = Object.fromEntries(new FormData(form).entries());
      const payload = { ...values, barcode: code, servingLabel: values.servingGrams ? `1 serving (${values.servingGrams} g)` : '' };
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      button.textContent = 'Saving…';
      try {
        const response = await fetch('/api/food/custom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await response.json().catch(() => ({}));
        if (!sheet) return;
        if (response.ok && data.food) { showDetail(ctx, cleanFood(data.food)); return; }
        if (response.status === 422 || response.status === 400) { error.textContent = data.error || 'Check the numbers.'; return; }
        // Saving for everyone failed: still let the user log it on this device.
        const factor = values.basis === 'serving' ? 100 / Number(values.servingGrams) : 1;
        showDetail(ctx, cleanFood({
          id: `custom:${code}`, name: values.name, brand: values.brand, source: 'Custom',
          per100g: { kcal: values.kcal * factor, protein: values.protein * factor, carbs: values.carbs * factor, fat: values.fat * factor },
          servings: values.servingGrams ? [{ label: payload.servingLabel, grams: Number(values.servingGrams) }] : []
        }));
      } catch (err) {
        if (sheet) error.textContent = 'Could not save. Check your connection.';
      } finally {
        button.disabled = false;
        button.textContent = 'Save product';
      }
    };
  }

  function showQuick(ctx) {
    const body = sheet.querySelector('#sheet-body');
    const field = (name, label, attrs) => `
      <label class="text-xs text-slate-400">${label}
        <input name="${name}" type="number" inputmode="decimal" min="0" step="0.1" ${attrs || ''} class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums outline-none focus:border-cyan-400">
      </label>`;
    body.innerHTML = `
      <form id="quick-form" class="grid grid-cols-2 gap-3">
        <label class="col-span-2 text-xs text-slate-400">Name
          <input name="name" type="text" maxlength="80" placeholder="e.g. Homemade shawarma" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400">
        </label>
        ${field('kcal', 'Calories (kcal)', 'required max="5000"')}
        ${field('protein', 'Protein (g)', 'max="500"')}
        ${field('carbs', 'Carbs (g)', 'max="1000"')}
        ${field('fat', 'Fat (g)', 'max="500"')}
        <button type="submit" class="sl-btn col-span-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300">Add to <span data-meal-name>${esc_(currentMeal())}</span></button>
      </form>`;
    const form = body.querySelector('#quick-form');
    form.onsubmit = event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form).entries());
      const kcal = num(values.kcal);
      if (kcal <= 0) return;
      addEntry(ctx, {
        foodId: `quick-${Date.now()}`,
        name: String(values.name || '').trim() || 'Quick add',
        brand: '',
        grams: 100,
        label: 'Quick add',
        per100g: { kcal, protein: num(values.protein), carbs: num(values.carbs), fat: num(values.fat) }
      }, null, false);
    };
    syncMealLabel();
    form.elements.name.focus();
  }

  function esc_(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function syncMealLabel() {
    const select = sheet.querySelector('#sheet-meal');
    const update = () => sheet.querySelectorAll('[data-meal-name]').forEach(el => { el.textContent = currentMeal(); });
    select.onchange = update;
    update();
  }

  function showDetail(ctx, food, editEntry) {
    stopScan();
    const { esc } = ctx;
    const body = sheet.querySelector('#sheet-body');
    const units = [{ label: 'grams', grams: 1 }].concat(food.servings);
    let unitIndex = 0;
    let quantity = 100;
    if (editEntry) {
      const match = units.findIndex((u, i) => i > 0 && editEntry.label && editEntry.label.endsWith(u.label));
      if (match > 0) { unitIndex = match; quantity = round1(editEntry.grams / units[match].grams); }
      else quantity = round1(editEntry.grams);
    } else if (food.servings.length) {
      unitIndex = 1; quantity = 1;
    }
    const p = food.per100g;
    body.innerHTML = `
      ${editEntry ? '' : '<button type="button" id="detail-back" class="mb-3 text-sm font-semibold text-cyan-300 hover:underline">‹ Back</button>'}
      <h3 class="font-display text-xl font-bold text-white">${esc(food.name)}</h3>
      <p class="text-xs text-slate-400 mt-0.5">${food.brand ? `${esc(food.brand)} · ` : ''}${esc(food.source || 'Custom')} · per 100 g: ${fmtInt(p.kcal)} kcal, P ${round1(p.protein)} g, C ${round1(p.carbs)} g, F ${round1(p.fat)} g</p>
      <form id="detail-form" class="mt-4 space-y-4">
        <div class="grid grid-cols-[7rem,1fr] gap-3">
          <label class="text-xs text-slate-400">Amount
            <input name="qty" type="number" inputmode="decimal" min="0.1" max="5000" step="any" required value="${quantity}" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums outline-none focus:border-cyan-400">
          </label>
          <label class="text-xs text-slate-400">Unit
            <select name="unit" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
              ${units.map((u, i) => `<option value="${i}" ${i === unitIndex ? 'selected' : ''}>${i === 0 ? 'grams (g)' : `${esc(u.label)} (${round1(u.grams)} g)`}</option>`).join('')}
            </select>
          </label>
        </div>
        <div id="detail-preview" class="rounded-2xl border border-cyan-400/25 bg-slate-950 p-4" aria-live="polite"></div>
        <button type="submit" class="sl-btn w-full rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300">${editEntry ? 'Save changes' : 'Add to <span data-meal-name></span>'}</button>
      </form>`;
    const form = body.querySelector('#detail-form');
    const preview = body.querySelector('#detail-preview');
    const grams = () => num(form.elements.qty.value) * units[Number(form.elements.unit.value)].grams;
    const update = () => {
      const g = grams();
      const n = scaled(p, g);
      preview.innerHTML = `
        <div class="flex items-baseline justify-between">
          <span class="font-display text-3xl font-bold text-white tabular-nums">${fmtInt(n.kcal)}<span class="ml-1 text-sm font-semibold text-slate-400">kcal</span></span>
          <span class="text-xs text-slate-400 tabular-nums">${round1(g)} g</span>
        </div>
        <div class="mt-3 grid grid-cols-3 gap-2 text-center">
          ${[['Protein', n.protein, 'bg-rose-400'], ['Carbs', n.carbs, 'bg-amber-400'], ['Fat', n.fat, 'bg-sky-400']].map(([label, value, dot]) => `
            <div class="rounded-xl bg-slate-900 border border-slate-800 px-2 py-2">
              <span class="flex items-center justify-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400"><span class="w-2 h-2 rounded-full ${dot}" aria-hidden="true"></span>${label}</span>
              <span class="font-semibold text-white tabular-nums">${round1(value)} g</span>
            </div>`).join('')}
        </div>`;
    };
    form.elements.qty.oninput = update;
    form.elements.unit.onchange = () => {
      const index = Number(form.elements.unit.value);
      form.elements.qty.value = index === 0 ? 100 : 1;
      update();
    };
    form.onsubmit = event => {
      event.preventDefault();
      const g = grams();
      if (!(g > 0) || g > 20000) return;
      const index = Number(form.elements.unit.value);
      const qty = round1(form.elements.qty.value);
      addEntry(ctx, {
        foodId: food.id,
        name: food.name,
        brand: food.brand,
        grams: round1(g),
        label: index === 0 ? `${round1(g)} g` : `${qty} × ${units[index].label}`,
        per100g: { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat },
        servings: food.servings,
        source: food.source
      }, editEntry, true);
    };
    const back = body.querySelector('#detail-back');
    if (back) back.onclick = () => showTab(ctx, 'search');
    syncMealLabel();
    update();
    form.elements.qty.focus();
    form.elements.qty.select();
  }

  function addEntry(ctx, data, editEntry, remember) {
    const { state, todayISO } = ctx;
    ensure(state, todayISO);
    const date = state.diaryDate;
    const meal = currentMeal();
    const list = state.diary[date] || (state.diary[date] = []);
    const entry = {
      id: editEntry ? editEntry.id : `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      meal,
      foodId: data.foodId,
      name: data.name,
      brand: data.brand || '',
      source: data.source || '',
      grams: data.grams,
      label: data.label,
      per100g: data.per100g,
      servings: data.servings || []
    };
    const existing = editEntry ? list.findIndex(item => item.id === editEntry.id) : -1;
    if (existing >= 0) list[existing] = entry; else list.push(entry);
    if (remember) {
      const food = cleanFood({ id: data.foodId, name: data.name, brand: data.brand, source: data.source, per100g: data.per100g, servings: data.servings });
      state.recentFoods = [food].concat(state.recentFoods.filter(item => item && item.id !== food.id)).slice(0, MAX_RECENT);
    }
    if (!editEntry) ctx.track('food_logged');
    ctx.save();
    closeSheet();
    ctx.render();
  }

  /* ---------- Meal scan: photo of a plate -> every food, matched to the database, editable before logging ---------- */

  let scan = null; // { items, meal, time, photo }
  let scanEnabled = false;
  let scanChecked = false;
  function checkScan(ctx) {
    if (scanChecked) return;
    scanChecked = true;
    fetch('/api/food/scan').then(r => r.json()).then(data => {
      if (data && data.enabled) { scanEnabled = true; if (document.getElementById('diary-title') && !sheet) ctx.render(); }
    }).catch(() => { scanChecked = false; });
  }

  function pickPhoto(ctx, meal) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (file) startScan(ctx, meal, file);
    };
    input.click();
  }

  // Shrink the photo before upload: 1280 px is plenty to tell rice from couscous, and keeps it near 200 KB.
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo could not be opened.')); };
      img.src = url;
    });
  }

  function scanShell(ctx, title) {
    closeSheet();
    lastFocus = document.activeElement;
    sheet = document.createElement('div');
    sheet.id = 'diary-sheet';
    sheet.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center sl-sheet-backdrop';
    sheet.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="scan-title" class="sl-sheet w-full sm:max-w-lg max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
        <div class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 id="scan-title" class="font-display text-xl font-bold text-white">${title}</h2>
          <button type="button" id="sheet-close" aria-label="Close" class="w-10 h-10 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white text-lg">✕</button>
        </div>
        <div id="sheet-body" class="flex-1 overflow-y-auto px-5 pb-4"></div>
        <div id="scan-foot"></div>
      </div>`;
    document.body.appendChild(sheet);
    document.documentElement.classList.add('sl-sheet-open');
    sheet.addEventListener('click', event => { if (event.target === sheet) closeSheet(); });
    sheet.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeSheet(); } });
    sheet.querySelector('#sheet-close').onclick = closeSheet;
    return sheet.querySelector('#sheet-body');
  }

  function nowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function startScan(ctx, meal, file) {
    const body = scanShell(ctx, 'Meal scan');
    let photo;
    try { photo = await shrinkPhoto(file); } catch (error) { body.innerHTML = `<p class="py-6 text-sm text-rose-300">${esc_(error.message)}</p>`; return; }
    if (!sheet) return;
    body.innerHTML = `
      <div class="sl-scan-photo relative overflow-hidden rounded-2xl border border-slate-800">
        <img src="${photo}" alt="Your meal" class="block max-h-64 w-full object-cover">
        <div class="sl-scan-beam" aria-hidden="true"></div>
      </div>
      <p role="status" class="mt-4 text-center text-sm font-semibold text-cyan-200">Finding every food on your plate…</p>
      <p class="mt-1 text-center text-xs text-slate-500">Matching each one to the food database. This takes about 20–30 seconds.</p>`;
    try {
      const response = await fetch('/api/food/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: photo })
      });
      const data = await response.json().catch(() => ({}));
      if (!sheet) return;
      if (response.status === 401) {
        body.innerHTML = `
          <div class="py-6 text-center space-y-3">
            <p class="text-3xl" aria-hidden="true">🔐</p>
            <p class="text-sm text-slate-200">Sign in to scan your meals. It is free.</p>
            <button type="button" id="scan-signin" class="sl-btn rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950">Sign in</button>
          </div>`;
        body.querySelector('#scan-signin').onclick = () => {
          closeSheet();
          const tab = document.querySelector('[data-main-tab="profile"]');
          if (tab) tab.click();
        };
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Meal scan failed.');
      ctx.track('meal_scanned');
      scan = {
        ctx,
        meal,
        time: nowTime(),
        photo,
        notes: data.notes || '',
        items: (data.items || []).map(item => fromScanned(item))
      };
      renderScan(ctx);
    } catch (error) {
      if (!sheet) return;
      body.innerHTML = `
        <div class="py-6 text-center space-y-3">
          <p class="text-sm text-rose-300">${esc_(navigator.onLine === false ? 'You are offline. Meal scan needs a connection.' : error.message)}</p>
          <button type="button" id="scan-retry" class="rounded-xl border border-cyan-400/40 px-4 py-2 text-sm font-semibold text-cyan-200">Try another photo</button>
        </div>`;
      body.querySelector('#scan-retry').onclick = () => pickPhoto(ctx, meal);
    }
  }

  function estimateFood(item) {
    return cleanFood({ id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: item.name, brand: '', source: 'Estimate', per100g: item.estimate || {}, servings: [] });
  }

  function fromScanned(item) {
    const candidates = (item.candidates || []).map(cleanFood);
    const food = item.match ? cleanFood(item.match) : estimateFood(item);
    return {
      key: Math.random().toString(36).slice(2, 9),
      name: item.name,
      type: item.type || 'other',
      portion: item.portion || '',
      confidence: Number(item.confidence) || 0,
      partlyHidden: !!item.partlyHidden,
      alternatives: item.alternatives || [],
      text: item.text || '',
      estimate: item.estimate || null,
      grams: Math.max(1, Math.round(num(item.grams) || 100)),
      food,
      matched: !!item.match,
      candidates,
      include: true,
      open: !item.match || Number(item.confidence) < 0.6
    };
  }

  function matchBadge(item) {
    if (!item.matched) return ['Photo estimate', 'bg-amber-400/15 text-amber-200'];
    const src = item.food.source;
    if (src === 'USDA' || src === 'Sportlab') return ['Verified', 'bg-cyan-400/15 text-cyan-200'];
    if (src === 'Open Food Facts') return ['Label data', 'bg-slate-700/60 text-slate-200'];
    return ['Member-added', 'bg-amber-400/15 text-amber-200'];
  }

  function scanTotals() {
    return scan.items.filter(i => i.include).reduce((t, i) => {
      const n = scaled(i.food.per100g, i.grams);
      t.kcal += n.kcal; t.protein += n.protein; t.carbs += n.carbs; t.fat += n.fat; t.count += 1;
      return t;
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0, count: 0 });
  }

  function itemCard(item, index) {
    const n = scaled(item.food.per100g, item.grams);
    const [badge, badgeClass] = matchBadge(item);
    const unsure = item.confidence < 0.6;
    return `
      <li class="sl-scan-item rounded-2xl border ${item.include ? 'border-slate-800 bg-slate-950' : 'border-slate-800/60 bg-slate-950/40 opacity-60'} p-3" data-scan-item="${index}">
        <div class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-sm font-bold text-white">${esc_(item.name)}</span>
              <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeClass}">${badge}</span>
              ${unsure ? '<span class="rounded-full bg-rose-400/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200">Check this</span>' : ''}
            </div>
            <p class="mt-0.5 truncate text-xs text-slate-400">${esc_(item.type)}${item.portion ? ` · ${esc_(item.portion)}` : ''}${item.partlyHidden ? ' · partly hidden' : ''}</p>
            <p class="truncate text-[11px] text-slate-500">${item.matched ? `Matched: ${esc_(item.food.name)}${item.food.brand ? ` (${esc_(item.food.brand)})` : ''}` : 'Not in the database yet: using the photo estimate'}</p>
          </div>
          <label class="flex h-8 items-center gap-1 text-[11px] text-slate-400"><input type="checkbox" data-scan-include="${index}" ${item.include ? 'checked' : ''} class="h-4 w-4 accent-cyan-400"><span class="sr-only">Include ${esc_(item.name)}</span></label>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <button type="button" data-scan-step="${index}" data-step="-10" aria-label="10 grams less" class="h-9 w-9 shrink-0 rounded-xl border border-slate-700 text-lg text-slate-200">−</button>
          <label class="relative w-24 shrink-0">
            <span class="sr-only">Grams of ${esc_(item.name)}</span>
            <input type="number" inputmode="decimal" min="1" max="3000" step="1" value="${item.grams}" data-scan-grams="${index}" class="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 pl-3 pr-7 text-sm font-semibold text-white tabular-nums outline-none focus:border-cyan-400">
            <span class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">g</span>
          </label>
          <button type="button" data-scan-step="${index}" data-step="10" aria-label="10 grams more" class="h-9 w-9 shrink-0 rounded-xl border border-slate-700 text-lg text-slate-200">+</button>
          <span class="ml-auto text-right tabular-nums" data-scan-macros="${index}">
            <span class="block text-sm font-bold text-white">${fmtInt(n.kcal)} kcal</span>
            <span class="block text-[11px] text-slate-400">P ${round1(n.protein)} · C ${round1(n.carbs)} · F ${round1(n.fat)}</span>
          </span>
        </div>
        <details class="sl-scan-fix mt-2" ${item.open ? 'open' : ''}>
          <summary class="cursor-pointer text-xs font-semibold text-cyan-300">Not right? Change the match</summary>
          <div class="mt-2 space-y-2">
            ${item.candidates.length ? `
              <ul class="space-y-1">
                ${item.candidates.map((food, ci) => `
                  <li><button type="button" data-scan-pick="${index}" data-pick="${ci}" class="flex w-full items-center gap-2 rounded-xl border ${food.id === item.food.id ? 'border-cyan-400/60 bg-cyan-400/10' : 'border-slate-800 bg-slate-900'} px-3 py-2 text-left">
                    <span class="min-w-0 flex-1 truncate text-xs text-slate-100">${esc_(food.name)}${food.brand ? ` <span class="text-slate-500">· ${esc_(food.brand)}</span>` : ''}</span>
                    <span class="shrink-0 text-[10px] font-semibold uppercase ${sourceTag(food)[1]}">${esc_(sourceTag(food)[0])}</span>
                    <span class="shrink-0 text-[11px] text-slate-400 tabular-nums">${fmtInt(food.per100g.kcal)}/100g</span>
                  </button></li>`).join('')}
              </ul>` : ''}
            ${item.alternatives.length ? `
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] text-slate-500">Could also be:</span>
                ${item.alternatives.map(alt => `<button type="button" data-scan-alt="${index}" data-q="${esc_(alt)}" class="rounded-full border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-400">${esc_(alt)}</button>`).join('')}
              </div>` : ''}
            <form data-scan-search="${index}" class="flex gap-2">
              <input name="q" type="search" maxlength="80" placeholder="Search by name or barcode number" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400">
              <button type="submit" class="rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white">Find</button>
            </form>
            <p class="text-[11px] text-slate-500" data-scan-status="${index}" role="status"></p>
          </div>
        </details>
      </li>`;
  }

  function renderScan(ctx) {
    if (!sheet || !scan) return;
    const body = sheet.querySelector('#sheet-body');
    const keepScroll = body.scrollTop;
    body.innerHTML = `
      <div class="flex items-center gap-3">
        <img src="${scan.photo}" alt="" class="h-16 w-16 shrink-0 rounded-xl object-cover">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-white">${scan.items.length ? `Found ${scan.items.length} ${scan.items.length === 1 ? 'food' : 'foods'}` : 'No food found in this photo'}</p>
          <p class="text-xs text-slate-400">Portions are estimates from the photo. Adjust grams for accuracy.</p>
        </div>
      </div>
      <div class="mt-3 grid grid-cols-2 gap-2">
        <label class="text-[11px] text-slate-400">Meal
          <select id="scan-meal" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-cyan-300">
            ${MEALS.map(m => `<option value="${m}" ${m === scan.meal ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </label>
        <label class="text-[11px] text-slate-400">Time
          <input id="scan-time" type="time" value="${scan.time}" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-white">
        </label>
      </div>
      <ul class="mt-3 space-y-2">${scan.items.map(itemCard).join('')}</ul>
      <section class="mt-3 rounded-2xl border border-dashed border-slate-700 p-3" aria-labelledby="scan-missing-title">
        <h3 id="scan-missing-title" class="text-sm font-bold text-white">Missed something?</h3>
        <p class="text-[11px] text-slate-400">Oil, a drink, a sauce, a dessert… add it so nothing is left out.</p>
        <form id="scan-add" class="mt-2 flex gap-2">
          <input name="q" type="search" maxlength="80" placeholder="Food name or barcode number" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400">
          <button type="submit" class="rounded-xl bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950">Add</button>
        </form>
        <p id="scan-add-status" class="mt-1 text-[11px] text-slate-500" role="status"></p>
        <ul id="scan-add-results" class="mt-1 space-y-1"></ul>
      </section>
      <button type="button" id="scan-again" class="mt-3 w-full rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200">📸 Scan another photo</button>`;
    body.scrollTop = keepScroll;
    renderFoot(ctx);
    bindScan(ctx, body);
  }

  function renderFoot(ctx) {
    ctx = ctx || (scan && scan.ctx);
    const foot = sheet && sheet.querySelector('#scan-foot');
    if (!foot) return;
    const t = scanTotals();
    foot.className = 'border-t border-slate-800 bg-slate-900/95 px-5 py-3';
    foot.innerHTML = `
      <div class="mb-2 flex items-baseline justify-between text-xs tabular-nums">
        <span class="font-display text-xl font-bold text-white">${fmtInt(t.kcal)} <span class="text-xs font-semibold text-slate-400">kcal</span></span>
        <span class="text-slate-400">P <b class="text-white">${round1(t.protein)}</b> · C <b class="text-white">${round1(t.carbs)}</b> · F <b class="text-white">${round1(t.fat)}</b> g</span>
      </div>
      <button type="button" id="scan-save" ${t.count ? '' : 'disabled'} class="sl-btn w-full rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">Log ${t.count} ${t.count === 1 ? 'item' : 'items'} to ${esc_(scan.meal)}</button>`;
    foot.querySelector('#scan-save').onclick = () => saveScan(ctx);
  }

  function updateItemLive(index) {
    const item = scan.items[index];
    const el = sheet.querySelector(`[data-scan-macros="${index}"]`);
    if (el) {
      const n = scaled(item.food.per100g, item.grams);
      el.innerHTML = `<span class="block text-sm font-bold text-white">${fmtInt(n.kcal)} kcal</span><span class="block text-[11px] text-slate-400">P ${round1(n.protein)} · C ${round1(n.carbs)} · F ${round1(n.fat)}</span>`;
    }
    renderFoot();
  }

  async function lookup(q) {
    const code = q.replace(/\s+/g, '');
    if (/^\d{6,14}$/.test(code)) {
      const response = await fetch(`/api/food/barcode?code=${code}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'No food found for this barcode.');
      return [cleanFood(data.food)];
    }
    const response = await fetch(`/api/food/search?q=${encodeURIComponent(q)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Search failed.');
    return (data.foods || []).map(cleanFood).slice(0, 6);
  }

  function useFood(item, food) {
    item.food = food;
    item.matched = true;
    if (!item.candidates.some(c => c.id === food.id)) item.candidates = [food].concat(item.candidates).slice(0, 6);
    item.open = false;
  }

  function bindScan(ctx, body) {
    body.querySelector('#scan-meal').onchange = event => { scan.meal = event.target.value; renderFoot(ctx); };
    body.querySelector('#scan-time').onchange = event => { scan.time = event.target.value || nowTime(); };
    body.querySelector('#scan-again').onclick = () => pickPhoto(ctx, scan.meal);
    body.querySelectorAll('[data-scan-include]').forEach(box => {
      box.onchange = () => { scan.items[Number(box.dataset.scanInclude)].include = box.checked; renderScan(ctx); };
    });
    body.querySelectorAll('[data-scan-grams]').forEach(input => {
      input.oninput = () => {
        const index = Number(input.dataset.scanGrams);
        const g = num(input.value);
        if (g > 0 && g <= 3000) { scan.items[index].grams = Math.round(g); updateItemLive(index); }
      };
    });
    body.querySelectorAll('[data-scan-step]').forEach(button => {
      button.onclick = () => {
        const index = Number(button.dataset.scanStep);
        const item = scan.items[index];
        item.grams = Math.min(3000, Math.max(1, item.grams + Number(button.dataset.step)));
        const input = body.querySelector(`[data-scan-grams="${index}"]`);
        if (input) input.value = item.grams;
        updateItemLive(index);
        try { if (navigator.vibrate) navigator.vibrate(5); } catch (error) { /* unsupported */ }
      };
    });
    body.querySelectorAll('[data-scan-pick]').forEach(button => {
      button.onclick = () => {
        const item = scan.items[Number(button.dataset.scanPick)];
        useFood(item, item.candidates[Number(button.dataset.pick)]);
        renderScan(ctx);
      };
    });
    const searchInto = async (index, q) => {
      const status = body.querySelector(`[data-scan-status="${index}"]`);
      if (q.length < 2) return;
      if (status) status.textContent = 'Searching…';
      try {
        const foods = await lookup(q);
        if (!sheet) return;
        const item = scan.items[index];
        if (!foods.length) { if (status) status.textContent = `Nothing found for “${q}”. Try another name.`; return; }
        item.candidates = foods;
        item.open = true;
        if (/^\d{6,14}$/.test(q.replace(/\s+/g, ''))) useFood(item, foods[0]);
        renderScan(ctx);
      } catch (error) {
        if (status) status.textContent = error.message;
      }
    };
    body.querySelectorAll('[data-scan-alt]').forEach(button => {
      button.onclick = () => {
        const index = Number(button.dataset.scanAlt);
        scan.items[index].name = button.dataset.q.charAt(0).toUpperCase() + button.dataset.q.slice(1);
        searchInto(index, button.dataset.q);
      };
    });
    body.querySelectorAll('[data-scan-search]').forEach(form => {
      form.onsubmit = event => {
        event.preventDefault();
        searchInto(Number(form.dataset.scanSearch), form.elements.q.value.trim());
      };
    });
    const addForm = body.querySelector('#scan-add');
    addForm.onsubmit = async event => {
      event.preventDefault();
      const q = addForm.elements.q.value.trim();
      const status = body.querySelector('#scan-add-status');
      const list = body.querySelector('#scan-add-results');
      if (q.length < 2) return;
      status.textContent = 'Searching…';
      try {
        const foods = await lookup(q);
        if (!sheet) return;
        status.textContent = foods.length ? 'Tap the one you had:' : `Nothing found for “${q}”.`;
        list.innerHTML = foods.map((food, i) => `
          <li><button type="button" data-scan-addpick="${i}" class="flex w-full items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-left">
            <span class="min-w-0 flex-1 truncate text-xs text-slate-100">${esc_(food.name)}${food.brand ? ` <span class="text-slate-500">· ${esc_(food.brand)}</span>` : ''}</span>
            <span class="shrink-0 text-[10px] font-semibold uppercase ${sourceTag(food)[1]}">${esc_(sourceTag(food)[0])}</span>
            <span class="shrink-0 text-[11px] text-slate-400 tabular-nums">${fmtInt(food.per100g.kcal)}/100g</span>
          </button></li>`).join('');
        list.querySelectorAll('[data-scan-addpick]').forEach(button => {
          button.onclick = () => {
            const food = foods[Number(button.dataset.scanAddpick)];
            const serving = food.servings[0];
            scan.items.push({
              key: Math.random().toString(36).slice(2, 9), name: food.name, type: 'other', portion: serving ? serving.label : '',
              confidence: 1, partlyHidden: false, alternatives: [], text: '', estimate: null,
              grams: Math.round(serving ? serving.grams : 100), food, matched: true, candidates: foods, include: true, open: false, added: true
            });
            renderScan(ctx);
          };
        });
      } catch (error) {
        status.textContent = error.message;
      }
    };
  }

  function saveScan(ctx) {
    const { state, todayISO } = ctx;
    ensure(state, todayISO);
    const chosen = scan.items.filter(i => i.include && i.grams > 0);
    if (!chosen.length) return;
    const list = state.diary[state.diaryDate] || (state.diary[state.diaryDate] = []);
    chosen.forEach((item, i) => {
      const food = item.food;
      list.push({
        id: `e-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        meal: scan.meal,
        time: scan.time,
        foodId: food.id,
        name: item.matched ? food.name : item.name,
        brand: food.brand || '',
        source: item.matched ? food.source : 'Estimate',
        grams: Math.round(item.grams),
        label: `${Math.round(item.grams)} g`,
        per100g: { kcal: food.per100g.kcal, protein: food.per100g.protein, carbs: food.per100g.carbs, fat: food.per100g.fat },
        servings: food.servings || [],
        scanned: true
      });
    });
    const total = scanTotals();
    const meal = scan.meal;
    ctx.track('food_logged');
    ctx.save();
    scan = null;
    closeSheet();
    ctx.render();
    try { if (navigator.vibrate) navigator.vibrate([10, 40, 10]); } catch (error) { /* unsupported */ }
    if (window.SportlabWellness && window.SportlabWellness.toast) window.SportlabWellness.toast(`Logged ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'} to ${meal} · ${fmtInt(total.kcal)} kcal`);
  }

  function bind(ctx) {
    const { state, todayISO } = ctx;
    document.querySelectorAll('[data-diary-day]').forEach(button => {
      button.onclick = () => {
        const step = Number(button.getAttribute('data-diary-day'));
        state.diaryDate = step === 0 ? todayISO() : shiftDate(state.diaryDate, step);
        ctx.save();
        ctx.render();
      };
    });
    document.querySelectorAll('[data-diary-copy]').forEach(button => {
      button.onclick = () => {
        const previous = state.diary[shiftDate(state.diaryDate, -1)] || [];
        state.diary[state.diaryDate] = previous.map((entry, i) => ({ ...entry, id: `e-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}` }));
        ctx.track('food_logged');
        ctx.save();
        ctx.render();
      };
    });
    document.querySelectorAll('[data-diary-add]').forEach(button => {
      button.onclick = () => openSheet(ctx, button.getAttribute('data-diary-add'));
    });
    const logMeal = () => (state.diaryDate === todayISO() ? mealForNow() : 'Snacks');
    document.querySelectorAll('[data-food-quick]').forEach(button => {
      button.onclick = () => openSheet(ctx, logMeal(), null, button.getAttribute('data-food-quick'));
    });
    checkScan(ctx);
    document.querySelectorAll('[data-meal-scan]').forEach(button => {
      button.onclick = () => {
        if (!ctx.ownedDisciplines || !ctx.ownedDisciplines.size) {
          if (ctx.inPlayApp) {
            if (window.SportlabWellness && window.SportlabWellness.toast) window.SportlabWellness.toast('Scan my plate is for members. Sign in with a member account.');
            return;
          }
          ctx.goUnlock('Unlock any discipline to use Scan my plate. It is included in every membership, with the AI coach and meal generator.');
          return;
        }
        pickPhoto(ctx, logMeal());
      };
    });
    const recents = recentLogs(state, todayISO);
    document.querySelectorAll('[data-log-again]').forEach(button => {
      button.onclick = () => {
        const source = recents[Number(button.getAttribute('data-log-again'))];
        if (!source) return;
        const meal = logMeal();
        const list = state.diary[state.diaryDate] || (state.diary[state.diaryDate] = []);
        list.push({ ...source, id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, meal });
        ctx.track('food_logged');
        ctx.save();
        ctx.render();
        try { if (navigator.vibrate) navigator.vibrate(10); } catch (error) { /* unsupported */ }
        if (window.SportlabWellness && window.SportlabWellness.toast) window.SportlabWellness.toast(`Added ${source.name} to ${meal}`);
      };
    });
    document.querySelectorAll('[data-diary-remove]').forEach(button => {
      button.onclick = () => {
        const id = button.getAttribute('data-diary-remove');
        state.diary[state.diaryDate] = (state.diary[state.diaryDate] || []).filter(entry => entry.id !== id);
        if (!state.diary[state.diaryDate].length) delete state.diary[state.diaryDate];
        ctx.save();
        ctx.render();
      };
    });
    document.querySelectorAll('[data-diary-edit]').forEach(button => {
      button.onclick = () => {
        const entry = (state.diary[state.diaryDate] || []).find(item => item.id === button.getAttribute('data-diary-edit'));
        if (entry) openSheet(ctx, entry.meal, entry);
      };
    });
    document.querySelectorAll('[data-scroll-to]').forEach(button => {
      button.onclick = () => {
        const target = document.getElementById(button.getAttribute('data-scroll-to'));
        if (!target) return;
        const panel = target.closest('details');
        if (panel) panel.open = true;
        target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
        const first = target.querySelector('select, input');
        if (first) first.focus({ preventScroll: true });
      };
    });
  }

  window.SportlabDiary = { render, bind, ensure, close: closeSheet };
})();
