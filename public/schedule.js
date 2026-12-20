/*
 * Sportlab monthly plan: a calendar of workouts on the days a member trains, rebuilt for every
 * new month. Sessions are generated from a seed, so the plan stores only its settings, the seed and
 * which days are done.
 *
 * Weeks progress through the month: Foundation → Build → Push (one level harder) → Recover
 * (one step shorter), and any days after the 28th are a Bonus week at the chosen settings.
 */
(function () {
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  // Monday-first calendar; UAE weekend is Saturday and Sunday.
  const CAL_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const DEFAULT_DAYS = [1, 3, 6];
  const DURATIONS = ['20 min', '30 min', '45 min', '60 min'];
  const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  const PHASES = [
    { name: 'Foundation', note: 'Learn the movements and settle into your pace.' },
    { name: 'Build', note: 'Same level, new exercises. Push a little harder each session.' },
    { name: 'Push', note: '' },
    { name: 'Recover', note: 'Shorter sessions so your body adapts and comes back stronger.' },
    { name: 'Bonus', note: 'Extra days to finish the month strong.' }
  ];

  let selectedDate = null;
  let pushTimer = null;
  let setupDays = null;
  let editing = false;
  let expanded = true; // lives on the Plan tab, where people come to see their calendar

  function pad(n) { return String(n).padStart(2, '0'); }
  function monthKey(iso) { return iso.slice(0, 7); }
  function monthName(key, opts) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', Object.assign({ month: 'long' }, opts || {}));
  }
  function dayLabel(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function weekdayOf(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
  }
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function datesFor(plan) {
    const [y, m] = plan.month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const out = [];
    for (let d = 1; d <= last; d += 1) {
      const iso = `${plan.month}-${pad(d)}`;
      if (iso >= startOf(plan) && plan.days.includes(weekdayOf(iso))) out.push(iso);
    }
    return out;
  }

  /** First day of the plan: the 1st, or the day it was made when created mid-month. */
  function startOf(plan) {
    return typeof plan.start === 'string' && plan.start.startsWith(plan.month) ? plan.start : `${plan.month}-01`;
  }

  /** Weeks count from the plan's first day, so a plan made mid-month still starts at Foundation. */
  function phaseIndex(plan, iso) {
    return Math.min(4, Math.floor((Number(iso.slice(8, 10)) - Number(startOf(plan).slice(8, 10))) / 7));
  }

  /** Settings for one day's session, with the week's progression applied. */
  function sessionSettings(plan, iso) {
    const phase = phaseIndex(plan, iso);
    let level = plan.level;
    let duration = plan.duration;
    let note = PHASES[phase].note;
    if (phase === 2) {
      const next = LEVELS[LEVELS.indexOf(plan.level) + 1];
      if (next) { level = next; note = `One level harder this week: ${next} sets, reps and rest.`; }
      else note = 'Hardest week of the month: same level, give every round your best.';
    }
    if (phase === 3) {
      const shorter = DURATIONS[DURATIONS.indexOf(plan.duration) - 1];
      if (shorter) duration = shorter;
      else note = 'Recovery week: keep the pace easy and focus on clean technique.';
    }
    return { phase, phaseName: PHASES[phase].name, note, level, duration };
  }

  function workoutFor(plan, iso) {
    // A day in another month uses the same settings, counted from that month's 1st.
    if (monthKey(iso) !== plan.month) plan = Object.assign({}, plan, { month: monthKey(iso), start: `${monthKey(iso)}-01` });
    const s = sessionSettings(plan, iso);
    const workout = window.SportlabWorkouts.generate({
      sport: plan.sport,
      level: s.level,
      duration: s.duration,
      location: plan.location,
      equipment: plan.equipment,
      seed: hash(`${plan.seed}:${iso}`)
    });
    return Object.assign(workout, { settings: s });
  }

  function hasAccess(ctx, sport) { return !ctx.paidDisciplines.has(sport) || ctx.ownedDisciplines.has(sport); }

  function validPlan(plan) {
    return plan && typeof plan === 'object' && /^\d{4}-\d{2}$/.test(plan.month) && typeof plan.sport === 'string'
      && Array.isArray(plan.days) && plan.days.length && Number.isFinite(plan.seed);
  }

  function newPlan(ctx, settings, month, start) {
    return {
      month,
      start,
      sport: settings.sport,
      level: LEVELS.includes(settings.level) ? settings.level : 'Beginner',
      duration: DURATIONS.includes(settings.duration) ? settings.duration : '30 min',
      location: settings.location === 'Gym' ? 'Gym' : 'Home',
      equipment: Array.isArray(settings.equipment) ? settings.equipment.slice() : [],
      days: settings.days.slice().sort((a, b) => a - b),
      seed: Math.floor(Math.random() * 2 ** 31),
      done: {},
      createdAt: new Date().toISOString()
    };
  }

  /** On a new month, build the next plan with the same settings (when the member still has access). */
  function rollOver(ctx) {
    const { state } = ctx;
    if (!validPlan(state.plan)) { state.plan = null; return; }
    if (!state.plan.done || typeof state.plan.done !== 'object' || Array.isArray(state.plan.done)) state.plan.done = {};
    const current = monthKey(ctx.todayISO());
    if (state.plan.month === current || state.plan.month > current) return;
    if (!hasAccess(ctx, state.plan.sport)) return;
    state.plan = Object.assign(newPlan(ctx, state.plan, current, `${current}-01`), { fresh: true, owner: state.plan.owner });
    selectedDate = null;
    commit(ctx);
  }

  function defaultSelection(plan, dates, today) {
    if (selectedDate && dates.includes(selectedDate)) return selectedDate;
    return dates.find(d => d >= today) || dates[dates.length - 1];
  }

  function renderSetup(ctx) {
    const f = ctx.state.workoutForm;
    const month = monthKey(ctx.todayISO());
    const days = setupDays || (ctx.state.plan && ctx.state.plan.days) || DEFAULT_DAYS;
    const locked = !hasAccess(ctx, f.sport);
    const esc = ctx.esc;
    return `
      <p class="text-sm text-slate-400">Pick the days you train. Sportlab schedules a full month of sessions, getting harder through the month, and makes a fresh plan for you on the 1st of every month.</p>
      <div class="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm">
        <span class="text-xs text-slate-500 block">Uses your Train tab settings</span>
        <span class="text-white font-semibold">${esc(f.sport)} · ${esc(f.level)} · ${esc(f.duration)} · ${esc(f.location === 'Gym' ? 'Gym' : 'Home')}</span>
      </div>
      <div>
        <span class="block text-xs text-slate-400 mb-2">Training days (${days.length} per week)</span>
        <div class="flex flex-wrap gap-2">${CAL_ORDER.map(d => {
          const on = days.includes(d);
          return `<button type="button" data-mplan-day="${d}" aria-pressed="${on}" class="min-w-[3.25rem] rounded-full border px-3 py-1.5 text-xs font-medium ${on ? 'border-cyan-400 bg-cyan-400/10 text-cyan-300' : 'border-slate-700 bg-slate-950 text-slate-400'}">${WEEKDAYS[d]}</button>`;
        }).join('')}</div>
      </div>
      ${locked
        ? `<p class="rounded-xl border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-200">${esc(f.sport)} isn't active on your account${ctx.inPlayApp ? '' : '. Unlock it on the Train tab, or pick Weightlifting or HIIT there, which are free'}.</p>`
        : ''}
      <div class="flex flex-wrap gap-2">
        <button type="button" data-mplan-create ${locked || !days.length ? 'disabled' : ''} class="rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50">Create my ${esc(monthName(month))} plan</button>
        ${editing ? '<button type="button" data-mplan-cancel class="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:border-cyan-400">Cancel</button>' : ''}
      </div>`;
  }

  function renderSession(ctx, plan, iso) {
    const esc = ctx.esc;
    const w = workoutFor(plan, iso);
    const done = !!plan.done[iso];
    const today = ctx.todayISO();
    return `
      <div class="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span class="text-xs font-semibold text-cyan-400">${esc(dayLabel(iso))}${iso === today ? ' · Today' : ''} · Week ${w.settings.phase + 1}: ${esc(w.settings.phaseName)}</span>
            <h3 class="font-bold text-white mt-1">${esc(w.sport)} · ${esc(w.level)} · ≈ ${esc(String(w.estimatedMinutes))} min</h3>
            <p class="text-xs text-slate-400 mt-1">${esc(w.settings.note)}</p>
          </div>
          ${done ? '<span class="rounded-full bg-cyan-400/15 px-3 py-1 text-xs font-semibold text-cyan-300">✓ Done</span>' : ''}
        </div>
        <ol class="space-y-1.5 text-sm">${w.sections.map(s => `
          <li class="flex gap-2"><span class="w-24 shrink-0 text-xs text-slate-500 pt-0.5">${esc(s.title)} · ${esc(String(s.minutes))}′</span><span class="text-slate-300">${s.items.map(i => esc(i.name)).join(' · ')}</span></li>`).join('')}
        </ol>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-mplan-start="${esc(iso)}" class="rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300">▶ Start guided session</button>
          <button type="button" data-mplan-done="${esc(iso)}" class="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:border-cyan-400">${done ? 'Mark as not done' : '✓ Mark as done'}</button>
        </div>
      </div>`;
  }

  function renderCalendar(ctx, plan, dates, selected) {
    const esc = ctx.esc;
    const today = ctx.todayISO();
    const [y, m] = plan.month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const lead = CAL_ORDER.indexOf(new Date(y, m - 1, 1).getDay());
    const cells = [];
    for (let i = 0; i < lead; i += 1) cells.push('<div></div>');
    for (let d = 1; d <= last; d += 1) {
      const iso = `${plan.month}-${pad(d)}`;
      const training = dates.includes(iso);
      const done = !!plan.done[iso];
      const isToday = iso === today;
      const missed = training && !done && iso < today;
      const base = 'relative flex aspect-square items-center justify-center rounded-lg text-xs tabular-nums';
      const ring = iso === selected ? ' ring-2 ring-cyan-300' : isToday ? ' ring-1 ring-slate-400' : '';
      if (iso < startOf(plan)) { cells.push(`<div class="${base} text-slate-700${ring}">${d}</div>`); continue; }
      if (!training) { cells.push(`<div class="${base} text-slate-600${ring}">${d}</div>`); continue; }
      const tone = done ? 'bg-cyan-400 text-slate-950 font-bold' : missed ? 'border border-slate-700 text-slate-500' : 'border border-cyan-400/50 bg-cyan-400/10 text-cyan-200 font-semibold';
      cells.push(`<button type="button" data-mplan-select="${iso}" aria-label="${esc(dayLabel(iso))}${done ? ', done' : missed ? ', missed' : ''}" aria-pressed="${iso === selected}" class="${base} ${tone}${ring}">${done ? '✓' : d}</button>`);
    }
    return `
      <div class="grid grid-cols-7 gap-1.5 text-center">
        ${CAL_ORDER.map(d => `<div class="text-[10px] uppercase tracking-wider text-slate-500">${WEEKDAYS[d]}</div>`).join('')}
        ${cells.join('')}
      </div>`;
  }

  /** Training weekdays: the member's recurring workouts in the day planner, else the plan's own days. */
  function plannerDays(ctx) {
    const a = ctx.state.agenda;
    const set = new Set();
    (a && Array.isArray(a.events) ? a.events : []).forEach(e => {
      if (e && e.type === 'workout' && e.on !== false && Array.isArray(e.days)) e.days.forEach(d => { if (Number.isInteger(d) && d >= 0 && d <= 6) set.add(d); });
    });
    return [...set].sort((x, y) => x - y);
  }

  /** The sport the member trains: the Train tab sport when it's unlocked, else their first membership. */
  function memberSport(ctx) {
    const f = ctx.state.workoutForm.sport;
    if (hasAccess(ctx, f)) return f;
    return [...ctx.ownedDisciplines][0] || f;
  }

  /** Keep a plan for this month in step with the member's sport and training days, without asking. */
  function ensurePlan(ctx) {
    rollOver(ctx);
    const { state } = ctx;
    const month = monthKey(ctx.todayISO());
    const sport = memberSport(ctx);
    if (!hasAccess(ctx, sport)) return null;
    const agendaDays = plannerDays(ctx);
    let plan = validPlan(state.plan) ? state.plan : null;
    if (!plan || plan.month !== month || plan.sport !== sport || !hasAccess(ctx, plan.sport)) {
      const keep = plan && plan.month === month ? plan.done : {};
      const days = agendaDays.length ? agendaDays : (plan && plan.days) || DEFAULT_DAYS;
      plan = newPlan(ctx, Object.assign({}, state.workoutForm, { sport, days }), month, `${month}-01`);
      plan.done = Object.assign({}, keep);
      state.plan = plan;
      commit(ctx);
    } else if (agendaDays.length && agendaDays.join() !== plan.days.join()) {
      plan.days = agendaDays;
      commit(ctx);
    }
    if (plan.fresh) { delete plan.fresh; ctx.save(); }
    return plan;
  }

  function render(ctx) {
    const plan = ensurePlan(ctx);
    if (!plan) return '';
    const esc = ctx.esc;
    const today = ctx.todayISO();
    // Follow the day the member picked in the planner above (today by default).
    const picked = window.SportlabPlanner && window.SportlabPlanner.selectedDay && window.SportlabPlanner.selectedDay();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(picked || '') ? picked : today;
    const dayName = day === today ? 'today' : new Date(`${day}T12:00:00`).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' });
    let body;
    if (plan.days.includes(weekdayOf(day))) {
      body = renderSession(ctx, plan, day);
    } else {
      let next = null;
      for (let i = 1; i <= 7 && !next; i += 1) {
        const d = new Date(`${day}T12:00:00`);
        d.setDate(d.getDate() + i);
        if (plan.days.includes(d.getDay())) next = d;
      }
      body = `
        <div class="rounded-xl border border-slate-800 bg-slate-950 px-4 py-6 text-center">
          <p class="text-4xl" aria-hidden="true">😴</p>
          <p class="font-display text-3xl font-bold text-white mt-2">Rest</p>
          <p class="text-sm text-slate-400 mt-1">No workout ${esc(day === today ? 'today' : 'on ' + dayName)}. Recover, eat well, drink water.</p>
          ${next ? `<p class="text-xs text-cyan-300 mt-3">Next workout: ${esc(next.toLocaleDateString('en', { weekday: 'long' }))} · ${esc(plan.sport)}</p>` : ''}
        </div>`;
    }
    return `
      <section id="monthly-plan" class="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">${day === today ? "Today's workout" : esc('Workout · ' + dayName)}</p>
          <p class="text-xs text-slate-400 mt-1">${esc(plan.sport)} · trains ${plan.days.map(d => WEEKDAYS[d]).join(', ')}</p>
        </div>
        ${body}
      </section>`;
  }

  function ensureSaved(ctx, iso) {
    const plan = ctx.state.plan;
    const id = `plan-${iso}`;
    if (!ctx.state.workouts.some(w => w.id === id)) {
      const w = workoutFor(plan, iso);
      ctx.state.workouts.unshift({
        id, sport: w.sport, level: w.level, duration: w.duration, location: w.location,
        date: ctx.todayISO(), estimatedMinutes: w.estimatedMinutes, sections: w.sections
      });
    }
    return id;
  }

  function bind(ctx) {
    const root = document.getElementById('monthly-plan');
    if (!root) return;
    const { state } = ctx;
    const open = root.querySelector('[data-mplan-open]');
    if (open) open.onclick = () => { expanded = true; ctx.render(); const el = document.getElementById('monthly-plan'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    root.querySelectorAll('[data-mplan-day]').forEach(btn => {
      btn.onclick = () => {
        const d = Number(btn.getAttribute('data-mplan-day'));
        const days = (setupDays || (state.plan && state.plan.days) || DEFAULT_DAYS).slice();
        setupDays = days.includes(d) ? days.filter(x => x !== d) : days.concat(d);
        ctx.render();
      };
    });
    const create = root.querySelector('[data-mplan-create]');
    if (create) create.onclick = () => {
      const f = state.workoutForm;
      const days = setupDays || (state.plan && state.plan.days) || DEFAULT_DAYS;
      if (!days.length || !hasAccess(ctx, f.sport)) return;
      state.plan = newPlan(ctx, Object.assign({}, f, { days }), monthKey(ctx.todayISO()), ctx.todayISO());
      setupDays = null; editing = false; selectedDate = null;
      ctx.track('plan_created');
      commit(ctx);
      ctx.render();
      const el = document.getElementById('monthly-plan');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const cancel = root.querySelector('[data-mplan-cancel]');
    if (cancel) cancel.onclick = () => { editing = false; setupDays = null; ctx.render(); };
    const edit = root.querySelector('[data-mplan-edit]');
    if (edit) edit.onclick = () => { editing = true; ctx.render(); };
    root.querySelectorAll('[data-mplan-select]').forEach(btn => {
      btn.onclick = () => {
        selectedDate = btn.getAttribute('data-mplan-select');
        if (state.plan.fresh) { delete state.plan.fresh; ctx.save(); }
        ctx.render();
      };
    });
    root.querySelectorAll('[data-mplan-done]').forEach(btn => {
      btn.onclick = () => {
        const iso = btn.getAttribute('data-mplan-done');
        if (state.plan.done[iso]) delete state.plan.done[iso];
        else state.plan.done[iso] = true;
        delete state.plan.fresh;
        commit(ctx);
        ctx.render();
      };
    });
    root.querySelectorAll('[data-mplan-start]').forEach(btn => {
      btn.onclick = () => {
        const id = ensureSaved(ctx, btn.getAttribute('data-mplan-start'));
        delete state.plan.fresh;
        ctx.save();
        ctx.render();
        // Open the guided player straight away, whichever tab the calendar is on.
        const workout = state.workouts.find(w => w.id === id);
        if (workout && window.SportlabWellness) window.SportlabWellness.startSession(ctx, workout);
      };
    });
  }

  /* ---------------- Account sync ---------------- */

  /** Record a change to the plan locally and send it to the member's account. */
  function commit(ctx) {
    const plan = ctx.state.plan;
    if (plan) {
      plan.updatedAt = new Date().toISOString();
      if (ctx.user && ctx.user.id) plan.owner = ctx.user.id;
    }
    ctx.save();
    push(ctx);
  }

  function push(ctx) {
    if (!ctx.user) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      const plan = ctx.state.plan;
      fetch('/api/plan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: plan || null }),
        keepalive: true
      }).catch(() => { /* saved on this device; sent again with the next change or sign-in */ });
    }, 600);
  }

  /**
   * After sign-in: take the account's plan when it is newer, or upload this device's plan when the
   * account has none or an older one. A plan made by a different account on this device is never
   * uploaded to this one.
   */
  async function sync(ctx) {
    const user = ctx.user;
    if (!user || !user.id) return;
    let server = null;
    try {
      const response = await fetch('/api/plan', { cache: 'no-store' });
      if (!response.ok) return;
      server = (await response.json()).plan || null;
    } catch {
      return;
    }
    if (!ctx.user || ctx.user.id !== user.id) return;
    let local = validPlan(ctx.state.plan) ? ctx.state.plan : null;
    if (local && local.owner && local.owner !== user.id) local = null;
    const stamp = p => Date.parse((p && (p.updatedAt || p.createdAt)) || 0) || 0;
    // A later month always wins (another device may already have made this month's plan).
    const serverWins = server && (!local || server.month > local.month
      || (server.month === local.month && stamp(server) >= stamp(local)));
    if (serverWins) {
      if (!local || stamp(server) !== stamp(local) || server.month !== local.month) {
        ctx.state.plan = Object.assign(server, { owner: user.id });
        selectedDate = null;
        ctx.save();
        ctx.render();
      }
    } else if (local) {
      local.owner = user.id;
      ctx.save();
      push(ctx);
    } else if (ctx.state.plan) {
      // Another account's plan on a shared device: don't show it to this member.
      ctx.state.plan = null;
      ctx.save();
      ctx.render();
    }
  }

  /** Called when a guided session finishes, so plan sessions tick themselves off. */
  function onSessionFinished(ctx, workout) {
    const plan = ctx.state.plan;
    if (!plan || !workout || typeof workout.id !== 'string' || !workout.id.startsWith('plan-')) return;
    const iso = workout.id.slice(5);
    if (monthKey(iso) !== plan.month) return;
    plan.done[iso] = true;
    commit(ctx);
  }

  window.SportlabPlan = { render, bind, onSessionFinished, sync, _test: { datesFor, sessionSettings, workoutFor, hash } };
})();
