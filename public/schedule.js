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

  const SPORT_ICONS = { 'Weightlifting': '🏋️', 'HIIT': '⚡', 'Boxing': '🥊', 'Muay Thai': '🦵', 'MMA': '👊', 'BJJ': '🥋', 'Wrestling': '🤼', 'CrossFit': '🔥', 'Hyrox': '🏃' };
  const PART_STYLE = [
    [/warm/i, '🔥', '#fbbf24', 'Get warm'],
    [/main|round|skill|strength|wod|station/i, '💪', '#22d3ee', 'Main work'],
    [/finish|amrap|emom|burn|conditioning/i, '⚡', '#f472b6', 'Finisher'],
    [/cool|stretch|mobility/i, '🧘', '#34d399', 'Cool down']
  ];
  function partStyle(title) {
    const hit = PART_STYLE.find(([re]) => re.test(title));
    return hit ? { icon: hit[1], color: hit[2] } : { icon: '💪', color: '#22d3ee' };
  }

  function injectStyles() {
    if (document.getElementById('sl-wo-css')) return;
    const css = `
      .sl-wo{display:flex;flex-direction:column;gap:14px}
      .sl-wo-hero{position:relative;overflow:hidden;border-radius:18px;padding:18px;border:1px solid rgba(34,211,238,.25);background:linear-gradient(135deg,rgba(34,211,238,.16),rgba(15,23,42,.6) 55%,rgba(244,114,182,.10))}
      .sl-wo-top{display:flex;align-items:center;gap:14px}
      .sl-wo-icon{flex:none;width:56px;height:56px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:30px;background:rgba(2,6,23,.55);border:1px solid rgba(148,163,184,.2)}
      .sl-wo-date{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#67e8f9}
      .sl-wo-title{font-size:24px;line-height:1.15;font-weight:800;color:#fff;margin-top:2px}
      .sl-wo-done{margin-left:auto;flex:none;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700;background:rgba(52,211,153,.15);color:#6ee7b7}
      .sl-wo-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
      .sl-wo-chip{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 12px;font-size:13px;font-weight:600;color:#e2e8f0;background:rgba(2,6,23,.55);border:1px solid rgba(148,163,184,.18)}
      .sl-wo-weeks{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:14px}
      .sl-wo-wk{border-radius:10px;padding:6px 4px;text-align:center;font-size:11px;font-weight:600;color:#64748b;background:rgba(2,6,23,.45);border:1px solid transparent}
      .sl-wo-wk b{display:block;font-size:10px;font-weight:600;opacity:.8}
      .sl-wo-wk.on{color:#0f172a;background:#22d3ee;box-shadow:0 0 18px rgba(34,211,238,.35)}
      .sl-wo-wk.past{color:#94a3b8}
      .sl-wo-note{margin-top:12px;font-size:13px;color:#cbd5e1;display:flex;gap:8px}
      .sl-wo-parts{display:grid;gap:12px}
      @media(min-width:760px){.sl-wo-parts{grid-template-columns:1fr 1fr}}
      .sl-wo-part{border-radius:16px;background:rgba(2,6,23,.6);border:1px solid rgba(148,163,184,.14);border-top:3px solid var(--c);padding:14px 14px 10px}
      .sl-wo-ph{display:flex;align-items:center;gap:10px;margin-bottom:8px}
      .sl-wo-pi{width:34px;height:34px;flex:none;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px;background:color-mix(in srgb,var(--c) 18%,transparent)}
      .sl-wo-pn{font-size:11px;font-weight:700;color:var(--c);letter-spacing:.05em;text-transform:uppercase}
      .sl-wo-pt{font-size:15px;font-weight:700;color:#fff;line-height:1.2}
      .sl-wo-min{margin-left:auto;flex:none;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent)}
      .sl-wo-pnote{font-size:12px;color:#94a3b8;margin:-2px 0 8px}
      .sl-wo-ex{display:flex;gap:10px;padding:9px 0;border-top:1px solid rgba(148,163,184,.1)}
      .sl-wo-ex:first-of-type{border-top:0}
      .sl-wo-n{flex:none;width:22px;height:22px;border-radius:999px;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;color:#0f172a;background:var(--c)}
      .sl-wo-en{font-size:14px;font-weight:600;color:#f1f5f9;line-height:1.3}
      .sl-wo-ed{display:inline-block;margin-top:4px;font-size:12px;font-weight:600;color:#e2e8f0;background:rgba(148,163,184,.12);border-radius:6px;padding:2px 8px}
      .sl-wo-cue{font-size:12px;color:#94a3b8;margin-top:4px}
      .sl-wo-act{display:flex;flex-wrap:wrap;gap:10px}
      .sl-wo-go{flex:1 1 220px;border-radius:14px;padding:14px 18px;font-size:16px;font-weight:800;color:#0f172a;background:linear-gradient(90deg,#67e8f9,#22d3ee);box-shadow:0 8px 24px rgba(34,211,238,.3)}
      .sl-wo-mark{flex:1 1 140px;max-width:100%;border-radius:14px;padding:14px 18px;font-size:14px;font-weight:700;color:#e2e8f0;border:1px solid rgba(148,163,184,.3)}
      .sl-wo-mark.is-done{color:#6ee7b7;border-color:rgba(52,211,153,.5)}
      .sl-wo-days{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
      .sl-wo-day{min-width:34px;text-align:center;border-radius:8px;padding:3px 0;font-size:11px;font-weight:700;color:#475569;background:rgba(2,6,23,.5)}
      .sl-wo-day.on{color:#0f172a;background:#67e8f9}
      .sl-wo-day.sel{outline:2px solid #fff;outline-offset:1px}
      @media(max-width:380px){.sl-wo-title{font-size:20px}.sl-wo-icon{width:48px;height:48px;font-size:26px}}`;
    const el = document.createElement('style');
    el.id = 'sl-wo-css';
    el.textContent = css;
    document.head.appendChild(el);
  }

  function renderSession(ctx, plan, iso) {
    injectStyles();
    const esc = ctx.esc;
    const w = workoutFor(plan, iso);
    const done = !!plan.done[iso];
    const today = ctx.todayISO();
    const when = iso === today ? 'Today' : new Date(`${iso}T12:00:00`).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' });
    const phase = Math.min(3, w.settings.phase);
    const weeks = PHASES.slice(0, 4).map((p, i) => `<div class="sl-wo-wk${i === phase ? ' on' : i < phase ? ' past' : ''}"><b>Week ${i + 1}</b>${esc(p.name)}</div>`).join('');
    const parts = w.sections.map(sec => {
      const st = partStyle(sec.title);
      const [name, ...rest] = sec.title.split(' · ');
      return `
        <div class="sl-wo-part" style="--c:${st.color}">
          <div class="sl-wo-ph">
            <span class="sl-wo-pi" aria-hidden="true">${st.icon}</span>
            <div class="min-w-0"><div class="sl-wo-pt">${esc(name)}</div>${rest.length ? `<div class="sl-wo-pn">${esc(rest.join(' · '))}</div>` : ''}</div>
            <span class="sl-wo-min">${esc(String(sec.minutes))} min</span>
          </div>
          ${sec.note ? `<p class="sl-wo-pnote">${esc(sec.note)}</p>` : ''}
          ${sec.items.map((it, i) => `
          <div class="sl-wo-ex">
            <span class="sl-wo-n">${i + 1}</span>
            <div class="min-w-0">
              <div class="sl-wo-en">${esc(it.name)}</div>
              ${it.detail ? `<span class="sl-wo-ed">${esc(it.detail)}</span>` : ''}
              ${it.cue ? `<div class="sl-wo-cue">💡 ${esc(it.cue)}</div>` : ''}
            </div>
          </div>`).join('')}
        </div>`;
    }).join('');
    return `
      <div class="sl-wo">
        <div class="sl-wo-hero">
          <div class="sl-wo-top">
            <span class="sl-wo-icon" aria-hidden="true">${SPORT_ICONS[w.sport] || '💪'}</span>
            <div class="min-w-0">
              <div class="sl-wo-date">${esc(when)}</div>
              <div class="sl-wo-title">${esc(w.sport)} workout</div>
            </div>
            ${done ? '<span class="sl-wo-done">✓ Done</span>' : ''}
          </div>
          <div class="sl-wo-chips">
            <span class="sl-wo-chip">⏱ ${esc(String(w.estimatedMinutes))} min</span>
            <span class="sl-wo-chip">📈 ${esc(w.level)}</span>
            <span class="sl-wo-chip">🧩 ${w.sections.length} parts</span>
            <span class="sl-wo-chip">${w.location === 'Gym' ? '🏢 Gym' : '🏠 Home'}</span>
          </div>
          <div class="sl-wo-weeks" aria-label="Week ${phase + 1} of 4: ${esc(w.settings.phaseName)}">${weeks}</div>
          ${w.settings.note ? `<p class="sl-wo-note"><span aria-hidden="true">🎯</span><span>${esc(w.settings.note)}</span></p>` : ''}
        </div>
        <div class="sl-wo-act">
          <button type="button" data-mplan-start="${esc(iso)}" class="sl-wo-go">▶ Start guided session</button>
          <button type="button" data-mplan-done="${esc(iso)}" class="sl-wo-mark${done ? ' is-done' : ''}">${done ? '✓ Done · undo' : '✓ Mark as done'}</button>
        </div>
        <div class="sl-wo-parts">${parts}</div>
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
    injectStyles();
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
          <div class="sl-wo-days" aria-label="Training days">${CAL_ORDER.map(d => `<span class="sl-wo-day${plan.days.includes(d) ? ' on' : ''}${d === weekdayOf(day) ? ' sel' : ''}">${WEEKDAYS[d]}</span>`).join('')}</div>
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
