/* Sportlab Plan: a member's dashboard and day calendar (walks, workouts, meals, sleep…), with push
   notifications and a colour theme. Used by index.html through window.SportlabPlanner.render(ctx) and
   .bind(ctx), where ctx is the app's diaryCtx. Events live in state.agenda and sync to the account so the
   server can send push notifications at the right time, even when the app is closed. */
(function () {
  const TYPES = {
    walk: { emoji: '🚶', label: 'Walk', chip: 'bg-emerald-400/15 text-emerald-200', rail: 'bg-emerald-400' },
    workout: { emoji: '🥊', label: 'Workout', chip: 'bg-cyan-400/15 text-cyan-200', rail: 'bg-cyan-400' },
    meal: { emoji: '🍽️', label: 'Meal', chip: 'bg-amber-400/15 text-amber-200', rail: 'bg-amber-400' },
    shake: { emoji: '🥤', label: 'Protein', chip: 'bg-rose-400/15 text-rose-200', rail: 'bg-rose-400' },
    water: { emoji: '💧', label: 'Water', chip: 'bg-sky-400/15 text-sky-200', rail: 'bg-sky-400' },
    stretch: { emoji: '🧘', label: 'Stretch', chip: 'bg-violet-400/15 text-violet-200', rail: 'bg-violet-400' },
    sleep: { emoji: '😴', label: 'Sleep', chip: 'bg-indigo-400/15 text-indigo-200', rail: 'bg-indigo-400' },
    weigh: { emoji: '⚖️', label: 'Weigh-in', chip: 'bg-fuchsia-400/15 text-fuchsia-200', rail: 'bg-fuchsia-400' },
    pill: { emoji: '💊', label: 'Supplement', chip: 'bg-lime-400/15 text-lime-200', rail: 'bg-lime-400' },
    custom: { emoji: '⭐', label: 'Other', chip: 'bg-slate-700/60 text-slate-200', rail: 'bg-slate-400' }
  };
  const THEMES = [
    { id: 'cyan', name: 'Ice', color: '#22d3ee' },
    { id: 'violet', name: 'Violet', color: '#a78bfa' },
    { id: 'emerald', name: 'Jade', color: '#34d399' },
    { id: 'amber', name: 'Gold', color: '#fbbf24' },
    { id: 'rose', name: 'Rose', color: '#fb7185' },
    { id: 'blue', name: 'Ocean', color: '#60a5fa' }
  ];
  const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const QUOTES = [
    'Discipline is choosing what you want most over what you want now.',
    'Small days add up to big months.',
    'Show up. The rest follows.',
    'Champions are made when nobody is watching.',
    'Every round you finish is a round you won.'
  ];

  let selected = null; // ISO date shown in the timeline
  let view = 'day';
  let tick = null;
  let syncTimer = null;

  /* ---------- dates & times ---------- */
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const shift = (iso, days) => { const d = dateOf(iso); d.setDate(d.getDate() + days); return isoOf(d); };
  const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const fromMin = m => { const v = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`; };
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  function fmtTime(t) {
    const m = toMin(t); const h = Math.floor(m / 60); const mm = pad(m % 60);
    return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function inWords(minutes) {
    if (minutes < 1) return 'now';
    const h = Math.floor(minutes / 60); const m = minutes % 60;
    return h ? `in ${h}h${m ? ` ${m}m` : ''}` : `in ${m} min`;
  }
  function mondayOf(iso) { const d = dateOf(iso); const back = (d.getDay() + 6) % 7; return shift(iso, -back); }

  /* ---------- state ---------- */
  function ensure(state, todayISO) {
    const a = state.agenda;
    if (!a || typeof a !== 'object' || Array.isArray(a)) state.agenda = { setup: false, events: [], done: {}, push: false };
    const ag = state.agenda;
    if (!Array.isArray(ag.events)) ag.events = [];
    ag.events = ag.events.filter(e => e && TYPES[e.type] && /^\d{2}:\d{2}$/.test(e.time) && Array.isArray(e.days));
    if (!ag.done || typeof ag.done !== 'object' || Array.isArray(ag.done)) ag.done = {};
    if (!ag.skip || typeof ag.skip !== 'object' || Array.isArray(ag.skip)) ag.skip = {};
    const oldest = shift(todayISO(), -120);
    Object.keys(ag.done).forEach(k => { if (k < oldest) delete ag.done[k]; });
    const yesterday = shift(todayISO(), -1);
    Object.keys(ag.skip).forEach(k => { if (k < yesterday) delete ag.skip[k]; });
    ag.events = ag.events.filter(e => !e.date || (/^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= oldest));
    if (!selected) selected = todayISO();
  }

  function eventsOn(state, iso) {
    const wd = dateOf(iso).getDay();
    const skipped = (state.agenda.skip && state.agenda.skip[iso]) || {};
    return state.agenda.events
      .filter(e => e.on !== false && !skipped[e.id] && (e.date ? e.date === iso : e.days.includes(wd)))
      .sort((a, b) => toMin(a.time) - toMin(b.time));
  }
  function isDone(state, iso, id) { return !!(state.agenda.done[iso] && state.agenda.done[iso][id]); }
  function dayScore(state, iso) {
    // Days before the plan existed are neither done nor missed.
    if (state.agenda.since && iso < state.agenda.since) return null;
    const list = eventsOn(state, iso);
    if (!list.length) return null;
    const done = list.filter(e => isDone(state, iso, e.id)).length;
    return { done, total: list.length, pct: done / list.length };
  }
  function streak(state, todayISO) {
    // Days in a row (ending today or yesterday) where at least 60% of the plan was ticked off.
    let iso = todayISO(); let count = 0;
    const s = dayScore(state, iso);
    if (!s || s.pct < 0.6) iso = shift(iso, -1);
    for (let i = 0; i < 365; i += 1) {
      const sc = dayScore(state, iso);
      if (sc && sc.pct >= 0.6) { count += 1; iso = shift(iso, -1); }
      else if (!sc) { if (state.agenda.since && iso < state.agenda.since) break; iso = shift(iso, -1); if (i > 14 && !count) break; }
      else break;
    }
    return count;
  }

  function newId() { return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }

  /** The starter schedule from a few answers: wake, training, bed time and training days. */
  function buildStarter(ctx, answers) {
    const { state } = ctx;
    const sport = (state.plan && state.plan.sport) || [...ctx.ownedDisciplines][0] || (state.workoutForm && state.workoutForm.sport) || 'Workout';
    const trainMin = parseInt((state.plan && state.plan.duration) || '45', 10) || 45;
    const all = [0, 1, 2, 3, 4, 5, 6];
    const train = answers.days.length ? answers.days : [1, 3, 6];
    const rest = all.filter(d => !train.includes(d));
    const wake = toMin(answers.wake); const gym = toMin(answers.train); const bed = toMin(answers.bed);
    const ev = (type, title, time, minutes, days, remind) => ({ id: newId(), type, title, time: fromMin(time), minutes, days, remind, on: true });
    const list = [
      ev('weigh', 'Weigh-in', wake + 10, 5, [1], 0),
      answers.walk ? ev('walk', 'Morning walk', wake + 25, 30, all, 0) : null,
      answers.meals ? ev('meal', 'Breakfast', wake + 60, 20, all, 0) : null,
      answers.meals ? ev('meal', 'Lunch', Math.max(wake + 300, 750), 30, all, 0) : null,
      ev('workout', `${sport} session`, gym, trainMin, train, 30),
      answers.meals ? ev('shake', 'Recovery shake', gym + trainMin + 10, 5, train, 0) : null,
      answers.walk && rest.length ? ev('walk', 'Active recovery walk', Math.min(gym, 1080), 25, rest, 0) : null,
      answers.meals ? ev('meal', 'Dinner', Math.min(bed - 150, Math.max(gym + trainMin + 60, 1140)), 30, all, 0) : null,
      answers.stretch ? ev('stretch', 'Stretch & mobility', bed - 45, 15, all, 0) : null,
      ev('sleep', 'Lights out', bed, 480, all, 15)
    ].filter(Boolean);
    state.agenda.events = list;
    state.agenda.setup = true;
    state.agenda.since = ctx.todayISO();
  }

  /* ---------- sync & push ---------- */
  function androidApp() {
    try { return localStorage.getItem('sl-android-app') === '2'; } catch (error) { return false; }
  }
  /** Gives the Android widget its own read-only key, then hands it to the app (and only this app). */
  async function linkWidget(ctx, btn) {
    const toast = msg => window.SportlabWellness && window.SportlabWellness.toast && window.SportlabWellness.toast(msg);
    btn.disabled = true;
    try {
      await sync(ctx);
      const res = await fetch('/api/widget/token', { method: 'POST', credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) { toast(data.error || 'The widget could not be linked. Try again.'); return; }
      ctx.state.agenda.widget = true;
      ctx.save();
      ctx.render();
      window.location.href = `intent://link?token=${encodeURIComponent(data.token)}#Intent;scheme=sportlab-widget;package=app.vercel.eat_right.twa;end`;
    } catch (error) {
      toast('No connection. Try again when you are online.');
    } finally {
      btn.disabled = false;
    }
  }
  function syncSoon(ctx) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => sync(ctx), 1200);
  }
  async function sync(ctx) {
    const a = ctx.state.agenda;
    if (!ctx.user) return;
    const today = ctx.todayISO();
    // The server only needs to know what not to remind about: items done or skipped.
    const done = {};
    [shift(today, -1), today, shift(today, 1)].forEach(d => {
      const merged = Object.assign({}, a.done[d] || {}, (a.skip && a.skip[d]) || {});
      if (Object.keys(merged).length) done[d] = merged;
    });
    try {
      await fetch('/api/agenda', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: a.events, done, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dubai' })
      });
    } catch (error) { /* retried on the next change */ }
  }

  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function iosNeedsInstall() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    return ios && !standalone;
  }
  function b64ToBytes(b64) {
    const pad64 = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad64).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  async function enablePush(ctx, doneMessage) {
    const toast = msg => window.SportlabWellness && window.SportlabWellness.toast && window.SportlabWellness.toast(msg);
    if (iosNeedsInstall()) { toast('On iPhone: tap Share → Add to Home Screen, open Sportlab from there, then turn this on.'); return; }
    if (!pushSupported()) { toast('This browser cannot receive notifications. Try Chrome, or the Sportlab app.'); return; }
    const permission = await Notification.requestPermission().catch(() => 'denied');
    if (permission !== 'granted') { toast('Notifications are blocked. Allow them in your browser settings for this site.'); return; }
    try {
      const keyRes = await fetch('/api/push');
      const { publicKey } = await keyRes.json();
      if (!publicKey) throw new Error('Push is not set up yet.');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      const res = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dubai' })
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not turn on notifications.');
      ctx.state.agenda.push = true;
      ctx.save();
      await sync(ctx);
      toast(doneMessage || '🔔 Notifications on. We will ping you for every item in your plan.');
      ctx.render();
    } catch (error) {
      toast(error.message || 'Could not turn on notifications.');
    }
  }
  async function testPush() {
    const res = await fetch('/api/push', { method: 'PATCH' }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    const toast = msg => window.SportlabWellness && window.SportlabWellness.toast && window.SportlabWellness.toast(msg);
    toast(res && res.ok ? 'Test sent. It should pop up in a few seconds.' : (data.error || 'Could not send a test.'));
  }

  /* ---------- rendering ---------- */
  function ring(pct, size) {
    const r = 42; const c = 2 * Math.PI * r;
    return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" class="sl-plan-ring">
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="9"/>
      <circle cx="50" cy="50" r="${r}" fill="none" style="stroke:rgb(var(--ac-400))" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${(c * Math.min(1, pct)).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)" class="sl-ring-arc"/></svg>`;
  }

  function nextUp(state, todayISO) {
    const today = todayISO(); const now = nowMin();
    const list = eventsOn(state, today);
    const current = list.find(e => !isDone(state, today, e.id) && toMin(e.time) <= now && now < toMin(e.time) + Math.min(e.minutes || 15, 240));
    if (current) return { event: current, iso: today, inMin: 0, live: true };
    const later = list.find(e => !isDone(state, today, e.id) && toMin(e.time) > now);
    if (later) return { event: later, iso: today, inMin: toMin(later.time) - now };
    const tomorrow = shift(today, 1);
    const first = eventsOn(state, tomorrow)[0];
    return first ? { event: first, iso: tomorrow, inMin: 1440 - now + toMin(first.time) } : null;
  }

  function teaser(ctx) {
    const { esc } = ctx;
    const sample = [
      ['06:45', 'walk', 'Morning walk', '30 min'], ['07:30', 'meal', 'Breakfast', ''], ['18:00', 'workout', 'Boxing session', '45 min'],
      ['19:00', 'shake', 'Recovery shake', ''], ['21:45', 'stretch', 'Stretch & mobility', '15 min'], ['22:30', 'sleep', 'Lights out', '']
    ];
    return `
      <section class="sl-card relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6" aria-labelledby="plan-lock-title">
        <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Members only</p>
        <h1 id="plan-lock-title" class="mt-1 font-display text-3xl font-bold text-white">Your day, planned for you</h1>
        <p class="mt-2 text-sm text-slate-300">${ctx.inPlayApp ? 'Members get' : 'Become a member and Sportlab builds'} a daily schedule (walks, workouts, meals, sleep)${ctx.inPlayApp ? ' with reminders at the right time. Sign in with a member account to use it.' : ' and pings your phone at the right time.'}</p>
        <ul class="mt-5 space-y-2 opacity-60 blur-[1px] select-none" aria-hidden="true">
          ${sample.map(([t, type, title, dur]) => `
            <li class="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950 px-3 py-2.5">
              <span class="w-12 text-xs font-semibold text-slate-400 tabular-nums">${t}</span>
              <span class="h-8 w-1 rounded-full ${TYPES[type].rail}"></span>
              <span class="text-lg">${TYPES[type].emoji}</span>
              <span class="flex-1 text-sm font-semibold text-white">${esc(title)}</span>
              <span class="text-xs text-slate-500">${dur}</span>
            </li>`).join('')}
        </ul>
        ${ctx.inPlayApp ? '' : '<button type="button" data-plan-unlock class="sl-cta mt-5 w-full rounded-2xl bg-cyan-400 px-5 py-4 text-base font-bold text-slate-950">🔓 Unlock my plan · AED 50 / 6 months</button>'}
        <p class="mt-2 text-center text-xs text-slate-500">Includes your discipline's workouts, the daily planner, the monthly workout calendar and reminders.</p>
      </section>`;
  }

  function wizard(ctx) {
    const { state } = ctx;
    const planDays = state.plan && Array.isArray(state.plan.days) ? state.plan.days : [1, 3, 6];
    return `
      <section class="sl-card rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-5" aria-labelledby="plan-setup-title">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Let's build your day</p>
          <h1 id="plan-setup-title" class="mt-1 font-display text-3xl font-bold text-white">4 quick answers</h1>
          <p class="mt-1 text-sm text-slate-400">You can change anything afterwards.</p>
        </div>
        <form id="plan-setup" class="space-y-5">
          <div class="grid grid-cols-3 gap-2">
            <label class="text-xs text-slate-400">⏰ I wake up<input name="wake" type="time" value="06:30" required class="sl-time mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-1.5 py-2.5 text-center text-sm font-semibold text-white"></label>
            <label class="text-xs text-slate-400">🥊 I train at<input name="train" type="time" value="18:00" required class="sl-time mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-1.5 py-2.5 text-center text-sm font-semibold text-white"></label>
            <label class="text-xs text-slate-400">😴 I sleep at<input name="bed" type="time" value="22:30" required class="sl-time mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-1.5 py-2.5 text-center text-sm font-semibold text-white"></label>
          </div>
          <fieldset>
            <legend class="text-xs text-slate-400">Training days</legend>
            <div class="mt-2 grid grid-cols-7 gap-1.5">
              ${WEEK.map(d => `<label class="sl-daypick"><input type="checkbox" name="days" value="${d}" ${planDays.includes(d) ? 'checked' : ''} class="sr-only"><span>${DAY_SHORT[d].slice(0, 2)}</span></label>`).join('')}
            </div>
          </fieldset>
          <fieldset class="grid grid-cols-3 gap-2">
            <legend class="mb-2 text-xs text-slate-400">Also plan</legend>
            ${[['walk', '🚶 Walks'], ['meals', '🍽️ Meals'], ['stretch', '🧘 Stretch']].map(([k, l]) => `
              <label class="sl-optpick"><input type="checkbox" name="${k}" checked class="sr-only"><span>${l}</span></label>`).join('')}
          </fieldset>
          <button type="submit" class="sl-cta w-full rounded-2xl bg-cyan-400 px-5 py-4 text-base font-bold text-slate-950">✨ Build my plan</button>
        </form>
      </section>`;
  }

  function themePicker(state) {
    const current = state.theme || 'cyan';
    return `
      <div class="flex items-center gap-2" role="radiogroup" aria-label="App colour">
        ${THEMES.map(t => `<button type="button" role="radio" aria-checked="${t.id === current}" data-theme-pick="${t.id}" title="${t.name}" aria-label="${t.name} theme" class="sl-swatch" style="--sw:${t.color}"></button>`).join('')}
      </div>`;
  }

  function render(ctx) {
    const { state, esc, todayISO } = ctx;
    ensure(state, todayISO);
    const member = ctx.ownedDisciplines.size > 0;
    if (!member) return teaser(ctx);
    if (!state.agenda.setup || !state.agenda.events.length) return wizard(ctx);

    const today = todayISO();
    const name = ctx.user && ctx.user.name ? ctx.user.name.split(' ')[0] : '';
    const hour = new Date().getHours();
    const hello = hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const sc = dayScore(state, today) || { done: 0, total: 0, pct: 0 };
    const up = nextUp(state, todayISO);
    const st = streak(state, todayISO);
    const water = Number(state.water && state.water[today]) || 0;
    const lastKg = Array.isArray(state.weights) && state.weights.length ? Number(state.weights[state.weights.length - 1].kg) || 0 : 0;
    const monday = mondayOf(selected);
    const weekDays = Array.from({ length: 7 }, (_, i) => shift(monday, i));
    const list = eventsOn(state, selected);
    const isToday = selected === today;
    const now = nowMin();
    const quote = QUOTES[dateOf(today).getDate() % QUOTES.length];
    const pushOn = state.agenda.push && pushSupported() && Notification.permission === 'granted';

    const upCard = up ? (() => {
      const e = up.event; const T = TYPES[e.type];
      return `
        <div class="sl-nextup relative overflow-hidden rounded-2xl p-4">
          <p class="text-[11px] font-semibold uppercase tracking-[.18em] opacity-80">${up.live ? 'Happening now' : up.iso === today ? 'Next up' : 'Tomorrow'}</p>
          <div class="mt-1 flex items-center gap-3">
            <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-950/25 text-2xl" aria-hidden="true">${T.emoji}</span>
            <div class="min-w-0 flex-1">
              <p class="truncate font-display text-xl font-bold leading-tight">${esc(e.title)}</p>
              <p class="text-sm opacity-80">${fmtTime(e.time)}${e.minutes ? ` · ${e.minutes >= 60 && e.type === 'sleep' ? `${Math.round(e.minutes / 60)} h` : `${e.minutes} min`}` : ''} · <span data-countdown="${up.iso}|${e.time}">${up.live ? 'now' : inWords(up.inMin)}</span></p>
            </div>
          </div>
          <div class="mt-3 flex gap-2">
            ${e.type === 'workout' ? '<button type="button" data-plan-train class="flex-1 rounded-xl bg-slate-950 px-3 py-2.5 text-sm font-bold text-white">▶ Start workout</button>' : ''}
            ${up.iso === today ? `<button type="button" data-plan-done="${esc(e.id)}" data-date="${today}" class="flex-1 rounded-xl bg-slate-950/25 px-3 py-2.5 text-sm font-bold">✓ Mark done</button>` : ''}
          </div>
        </div>`;
    })() : '';

    const timeline = list.length ? list.map((e, index) => {
      const T = TYPES[e.type];
      const done = isDone(state, selected, e.id);
      const start = toMin(e.time);
      const past = isToday && start + Math.min(e.minutes || 15, 240) <= now;
      const live = isToday && start <= now && now < start + Math.min(e.minutes || 15, 240);
      const showNow = isToday && !live && start > now && (index === 0 || toMin(list[index - 1].time) <= now);
      return `
        ${showNow ? `<li class="sl-nowline" aria-label="Now"><span>${fmtTime(fromMin(now))}</span></li>` : ''}
        <li class="sl-ev ${done ? 'sl-ev-done' : ''} ${live ? 'sl-ev-live' : ''} flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950 px-3 py-2.5">
          <span class="w-14 shrink-0 text-xs font-semibold tabular-nums ${past && !done ? 'text-slate-500' : 'text-slate-300'}">${fmtTime(e.time)}</span>
          <span class="h-9 w-1 shrink-0 rounded-full ${T.rail}" aria-hidden="true"></span>
          <button type="button" data-plan-edit="${esc(e.id)}" class="flex min-w-0 flex-1 items-center gap-2.5 text-left">
            <span class="text-xl" aria-hidden="true">${T.emoji}</span>
            <span class="min-w-0">
              <span class="block truncate text-sm font-semibold text-white">${esc(e.title)}</span>
              <span class="block truncate text-[11px] text-slate-400">${e.minutes ? `${e.type === 'sleep' ? `${Math.round(e.minutes / 60)} h` : `${e.minutes} min`}` : T.label}${e.remind != null && e.remind >= 0 ? ` · 🔔 ${e.remind ? `${e.remind} min before` : 'on time'}` : ''}${e.date ? ' · one-time' : ''}${live ? ' · <b class="text-cyan-300">now</b>' : ''}</span>
            </span>
          </button>
          ${selected <= today ? `<button type="button" data-plan-done="${esc(e.id)}" data-date="${selected}" aria-pressed="${done}" aria-label="${done ? 'Mark not done' : 'Mark done'}: ${esc(e.title)}" class="sl-check">${done ? '✓' : ''}</button>` : ''}
        </li>`;
    }).join('') : '<li class="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-center text-sm text-slate-400">Nothing planned. Rest day 😌</li>';

    const monthView = (() => {
      const first = dateOf(`${selected.slice(0, 7)}-01`);
      const lead = (first.getDay() + 6) % 7;
      const daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const cells = [];
      const typesSeen = new Set();
      for (let i = 0; i < lead; i += 1) cells.push('<span class="sl-mcell-empty" aria-hidden="true"></span>');
      for (let d = 1; d <= daysIn; d += 1) {
        const iso = `${selected.slice(0, 7)}-${pad(d)}`;
        const s = dayScore(state, iso);
        const list = eventsOn(state, iso);
        list.forEach(e => typesSeen.add(e.type));
        const pct = s ? s.pct : 0;
        const tone = iso > today || !s ? '' : pct >= 0.99 ? 'sl-mday-full' : pct >= 0.6 ? 'sl-mday-good' : pct > 0 ? 'sl-mday-some' : iso === today ? '' : 'sl-mday-miss';
        const badge = iso > today || !s ? '' : pct >= 0.99 ? '<b class="sl-mbadge sl-mbadge-full" aria-hidden="true">✓</b>'
          : pct > 0 ? `<b class="sl-mbadge" aria-hidden="true">${s.done}/${s.total}</b>` : iso === today ? '' : '<b class="sl-mbadge sl-mbadge-miss" aria-hidden="true">•</b>';
        // Phones: the day's main thing in full (the workout, or Rest) plus a coloured dot per other item.
        const main = list.find(e => e.type === 'workout');
        const mainLabel = main ? (main.title || 'Workout').replace(/\s+session$/i, '') : (list.length ? 'Rest' : '');
        const mainDone = main && isDone(state, iso, main.id);
        const dotTypes = [...new Set(list.filter(e => e !== main).map(e => e.type))];
        const phone = list.length ? `<span class="sl-mphone">
            <span class="sl-mmain ${main ? `${TYPES.workout.chip}` : 'sl-mmain-rest'} ${mainDone ? 'sl-mpill-done' : ''}"><em>${esc(mainLabel)}</em></span>
            <span class="sl-mdots" aria-hidden="true">${dotTypes.slice(0, 8).map(t => `<i class="${TYPES[t].rail}"></i>`).join('')}</span>
          </span>` : '';
        const room = list.length > 4 ? 3 : 4;
        const ordered = main ? [main, ...list.filter(e => e !== main)] : list;
        const pills = ordered.slice(0, room).map(e => {
          const T = TYPES[e.type];
          const done = isDone(state, iso, e.id);
          return `<span class="sl-mpill ${T.chip} ${done ? 'sl-mpill-done' : ''}"><i class="${T.rail}" aria-hidden="true"></i><span aria-hidden="true">${T.emoji}</span><em>${esc(e.title || T.label)}</em></span>`;
        }).join('');
        const more = list.length - room > 0 ? `<span class="sl-mmore">+${list.length - room} more</span>` : '';
        const names = list.map(e => `${fmtTime(e.time)} ${e.title || TYPES[e.type].label}`).join(', ');
        cells.push(`<button type="button" data-plan-day="${iso}" data-keep-view="1" class="sl-mcell ${tone} ${iso === today ? 'sl-mday-today' : ''} ${iso === selected ? 'sl-mday-sel' : ''} ${iso < today ? 'sl-mcell-past' : ''}" aria-pressed="${iso === selected}" aria-label="${dateOf(iso).toDateString()}${s ? `, ${s.done} of ${s.total} done` : ''}${names ? `: ${esc(names)}` : ', nothing planned'}">
          <span class="sl-mtop"><span class="sl-mnum">${d}</span>${badge}</span>
          ${phone}<span class="sl-mlist">${pills}${more}</span></button>`);
      }
      const keys = Object.keys(TYPES).filter(k => typesSeen.has(k));
      const dayTitle = isToday ? 'Today' : dateOf(selected).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
      return `
        <div class="flex items-center justify-between">
          <button type="button" data-plan-month="-1" class="h-10 w-10 rounded-xl text-xl text-slate-300 hover:bg-slate-800" aria-label="Previous month">‹</button>
          <div class="text-center">
            <p class="font-display text-lg font-bold text-white">${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p>
            ${selected.slice(0, 7) !== today.slice(0, 7) ? '<button type="button" data-plan-today class="text-[11px] font-semibold text-cyan-300">Back to today</button>' : ''}
          </div>
          <button type="button" data-plan-month="1" class="h-10 w-10 rounded-xl text-xl text-slate-300 hover:bg-slate-800" aria-label="Next month">›</button>
        </div>
        <div class="sl-mgrid sl-mhead" aria-hidden="true">${WEEK.map(d => `<span>${DAY_SHORT[d]}</span>`).join('')}</div>
        <div class="sl-mgrid">${cells.join('')}</div>
        ${keys.length ? `<div class="flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-slate-300">${keys.map(k => `<span class="flex items-center gap-1"><i class="sl-tkey ${TYPES[k].rail}" aria-hidden="true"></i>${TYPES[k].emoji} ${TYPES[k].label}</span>`).join('')}</div>` : ''}
        <div class="flex flex-wrap gap-3 text-[11px] text-slate-400">
          <span class="flex items-center gap-1"><b class="sl-mbadge sl-mbadge-full">✓</b>All done</span>
          <span class="flex items-center gap-1"><b class="sl-mbadge">2/4</b>Part done</span>
          <span class="flex items-center gap-1"><b class="sl-mbadge sl-mbadge-miss">•</b>Missed</span>
        </div>
        <div class="sl-mday-panel rounded-2xl border border-slate-800 bg-slate-950/60 p-3 space-y-2" aria-live="polite">
          <p class="text-sm font-bold text-white">${dayTitle}</p>
          <ul class="space-y-2">${timeline}</ul>
        </div>`;
    })();

    return `
      <section class="sl-card sl-plan-hero relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-4" aria-labelledby="plan-hello">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">${dateOf(today).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 id="plan-hello" class="mt-1 font-display text-3xl font-bold text-white leading-tight">${hello}${name ? `, ${esc(name)}` : ''}</h1>
            <p class="mt-1 text-xs italic text-slate-400">“${esc(quote)}”</p>
          </div>
          <div class="relative shrink-0 text-slate-100">
            ${ring(sc.pct, 84)}
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span class="font-display text-xl font-bold tabular-nums text-white">${sc.done}/${sc.total}</span>
              <span class="text-[10px] text-slate-400">today</span>
            </div>
          </div>
        </div>
        ${upCard}
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl border border-slate-800 bg-slate-950 px-2 py-3"><span class="block font-display text-2xl font-bold text-white tabular-nums">${st}🔥</span><span class="text-[11px] text-slate-400">day streak</span></div>
          <div class="rounded-2xl border border-slate-800 bg-slate-950 px-2 py-3"><span class="block font-display text-2xl font-bold text-white tabular-nums">${lastKg ? `${Number(lastKg.toFixed(1))}` : '–'}</span><span class="text-[11px] text-slate-400">${lastKg ? 'kg' : 'log weight'}</span></div>
          <div class="rounded-2xl border border-slate-800 bg-slate-950 px-2 py-3"><span class="block font-display text-2xl font-bold text-white tabular-nums">${Number((water / 1000).toFixed(1))}L</span><span class="text-[11px] text-slate-400">water</span></div>
        </div>
        ${pushOn ? `
          <div class="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-400/5 px-3 py-2 text-xs text-emerald-200">
            <span>🔔 Notifications are on for your plan</span>
            <button type="button" data-plan-testpush class="font-semibold underline-offset-2 hover:underline">Send a test</button>
          </div>` : `
          <button type="button" data-plan-push class="sl-pushcta flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left">
            <span class="text-2xl" aria-hidden="true">🔔</span>
            <span class="min-w-0 flex-1"><span class="block text-sm font-bold text-white">Turn on notifications</span><span class="block text-xs text-slate-300">${iosNeedsInstall() ? 'iPhone: add Sportlab to your Home Screen first' : 'Get pinged for every walk, workout and meal, even with the app closed'}</span></span>
            <span class="text-cyan-300" aria-hidden="true">›</span>
          </button>`}
      </section>

      ${window.SportlabCoach ? window.SportlabCoach.card(ctx) : ''}
      ${androidApp() ? `
      <section class="sl-card flex items-center gap-3 rounded-3xl border border-slate-800 bg-slate-900 p-4" aria-label="Home-screen widget">
        <span class="text-2xl" aria-hidden="true">📱</span>
        <span class="min-w-0 flex-1"><span class="block text-sm font-bold text-white">Home-screen widget</span><span class="block text-xs text-slate-400">${state.agenda.widget ? 'Linked. Long-press your home screen → Widgets → Sportlab.' : 'See your next walk, workout or meal without opening the app.'}</span></span>
        <button type="button" data-plan-widget class="shrink-0 rounded-xl ${state.agenda.widget ? 'border border-slate-700 text-slate-300' : 'bg-cyan-400 text-slate-950'} px-3 py-2 text-xs font-bold">${state.agenda.widget ? 'Relink' : 'Link'}</button>
      </section>` : ''}

      <section class="sl-card rounded-3xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4" aria-labelledby="plan-cal-title">
        <div class="flex items-center justify-between gap-2">
          <h2 id="plan-cal-title" class="font-display text-xl font-bold text-white">My calendar</h2>
          <div class="flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs font-semibold" role="tablist">
            <button type="button" role="tab" data-plan-view="day" aria-selected="${view === 'day'}" class="rounded-lg px-3 py-1.5 ${view === 'day' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400'}">Day</button>
            <button type="button" role="tab" data-plan-view="month" aria-selected="${view === 'month'}" class="rounded-lg px-3 py-1.5 ${view === 'month' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400'}">Month</button>
          </div>
        </div>
        ${view === 'month' ? monthView : `
          <div class="grid grid-cols-7 gap-1.5" role="group" aria-label="Choose a day">
            ${weekDays.map(iso => {
              const s = dayScore(state, iso);
              const pct = s ? s.pct : 0;
              return `<button type="button" data-plan-day="${iso}" class="sl-wday ${iso === selected ? 'sl-wday-sel' : ''} ${iso === today ? 'sl-wday-today' : ''}" aria-pressed="${iso === selected}">
                <span class="text-[10px] uppercase tracking-wider">${DAY_SHORT[dateOf(iso).getDay()].slice(0, 2)}</span>
                <span class="font-display text-lg font-bold leading-none">${dateOf(iso).getDate()}</span>
                <i style="--p:${Math.round(pct * 100)}%" aria-hidden="true"></i>
              </button>`;
            }).join('')}
          </div>
          <div class="flex items-center justify-between">
            <button type="button" data-plan-week="-7" class="text-xs font-semibold text-slate-400 hover:text-white">‹ Last week</button>
            <p class="text-xs font-semibold text-slate-300">${isToday ? 'Today' : dateOf(selected).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</p>
            <button type="button" data-plan-week="7" class="text-xs font-semibold text-slate-400 hover:text-white">Next week ›</button>
          </div>
          <ul class="space-y-2">${timeline}</ul>`}
        <button type="button" data-plan-add class="w-full rounded-2xl border border-dashed border-cyan-400/40 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/5">+ Add to my plan</button>
      </section>

      <section class="sl-card rounded-3xl border border-slate-800 bg-slate-900 p-4 sm:p-5" aria-labelledby="plan-theme-title">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="plan-theme-title" class="font-display text-lg font-bold text-white">🎨 My theme</h2>
            <p class="text-xs text-slate-400">Pick the colour of your Sportlab.</p>
          </div>
          ${themePicker(state)}
        </div>
        <div class="mt-3 flex flex-wrap gap-2 text-xs">
          <button type="button" data-plan-rebuild class="rounded-xl border border-slate-700 px-3 py-2 font-semibold text-slate-300 hover:border-cyan-400">↺ Rebuild my plan</button>
        </div>
      </section>`;
  }

  /* ---------- event editor sheet ---------- */
  function openEditor(ctx, event) {
    const { state, esc } = ctx;
    const isNew = !event;
    const e = event || { id: newId(), type: 'walk', title: '', time: fromMin(Math.ceil((nowMin() + 30) / 15) * 15), minutes: 30, days: [dateOf(selected).getDay()], remind: 0, on: true };
    const sheet = document.createElement('div');
    sheet.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center sl-sheet-backdrop';
    sheet.innerHTML = `
      <form role="dialog" aria-modal="true" aria-labelledby="ev-title" class="sl-sheet w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-4 text-slate-100">
        <div class="flex items-center justify-between">
          <h2 id="ev-title" class="font-display text-xl font-bold text-white">${isNew ? 'Add to my plan' : 'Edit'}</h2>
          <button type="button" data-ev-close aria-label="Close" class="h-10 w-10 rounded-xl text-lg text-slate-300 hover:bg-slate-800">✕</button>
        </div>
        <div class="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Type">
          ${Object.entries(TYPES).map(([k, T]) => `<label class="sl-typepick"><input type="radio" name="type" value="${k}" ${k === e.type ? 'checked' : ''} class="sr-only"><span><b aria-hidden="true">${T.emoji}</b>${T.label}</span></label>`).join('')}
        </div>
        <label class="block text-xs text-slate-400">Name
          <input name="title" maxlength="40" value="${esc(e.title)}" placeholder="e.g. Morning walk" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500">
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="text-xs text-slate-400">Time<input name="time" type="time" required value="${e.time}" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-semibold text-white"></label>
          <label class="text-xs text-slate-400">How long
            <select name="minutes" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
              ${[0, 5, 10, 15, 20, 30, 45, 60, 75, 90, 120, 480].map(m => `<option value="${m}" ${m === Number(e.minutes) ? 'selected' : ''}>${m === 0 ? '—' : m === 480 ? '8 hours' : `${m} min`}</option>`).join('')}
            </select>
          </label>
        </div>
        ${e.date ? `<p class="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-300">📌 One-time: ${dateOf(e.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>` : ''}
        <fieldset ${e.date ? 'hidden' : ''}>
          <legend class="text-xs text-slate-400">Repeat on</legend>
          <div class="mt-2 grid grid-cols-7 gap-1.5">
            ${WEEK.map(d => `<label class="sl-daypick"><input type="checkbox" name="days" value="${d}" ${e.days.includes(d) ? 'checked' : ''} class="sr-only"><span>${DAY_SHORT[d].slice(0, 2)}</span></label>`).join('')}
          </div>
          <div class="mt-2 flex gap-3 text-xs">
            <button type="button" data-days="all" class="font-semibold text-cyan-300">Every day</button>
            <button type="button" data-days="week" class="font-semibold text-cyan-300">Mon–Fri</button>
          </div>
        </fieldset>
        <label class="block text-xs text-slate-400">🔔 Notify me
          <select name="remind" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
            ${[[-1, 'Off'], [0, 'At the time'], [5, '5 min before'], [10, '10 min before'], [15, '15 min before'], [30, '30 min before'], [60, '1 hour before']].map(([v, l]) => `<option value="${v}" ${Number(e.remind ?? -1) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <div class="flex gap-2">
          ${isNew ? '' : '<button type="button" data-ev-delete class="rounded-xl border border-rose-400/40 px-4 py-3 text-sm font-semibold text-rose-200">Delete</button>'}
          <button type="submit" class="sl-cta flex-1 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950">${isNew ? 'Add' : 'Save'}</button>
        </div>
      </form>`;
    document.body.appendChild(sheet);
    document.documentElement.classList.add('sl-sheet-open');
    const form = sheet.querySelector('form');
    const close = () => { sheet.remove(); document.documentElement.classList.remove('sl-sheet-open'); };
    sheet.addEventListener('click', ev => { if (ev.target === sheet) close(); });
    sheet.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); });
    sheet.querySelector('[data-ev-close]').onclick = close;
    sheet.querySelectorAll('[data-days]').forEach(b => {
      b.onclick = () => {
        const set = b.dataset.days === 'all' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
        form.querySelectorAll('input[name=days]').forEach(i => { i.checked = set.includes(Number(i.value)); });
      };
    });
    form.querySelectorAll('input[name=type]').forEach(r => {
      r.onchange = () => { if (!form.elements.title.value.trim() || Object.values(TYPES).some(T => T.label === form.elements.title.value)) form.elements.title.value = TYPES[r.value].label; };
    });
    const del = sheet.querySelector('[data-ev-delete]');
    if (del) del.onclick = () => {
      state.agenda.events = state.agenda.events.filter(x => x.id !== e.id);
      ctx.save(); syncSoon(ctx); close(); ctx.render();
    };
    form.onsubmit = ev => {
      ev.preventDefault();
      const days = e.date ? [dateOf(e.date).getDay()] : [...form.querySelectorAll('input[name=days]:checked')].map(i => Number(i.value));
      if (!days.length) { form.querySelector('fieldset').classList.add('sl-shake'); return; }
      const type = form.elements.type.value;
      const next = {
        id: e.id, type,
        title: form.elements.title.value.trim().slice(0, 40) || TYPES[type].label,
        time: form.elements.time.value || e.time,
        minutes: Number(form.elements.minutes.value) || 0,
        days, remind: Number(form.elements.remind.value), on: true,
        ...(e.date ? { date: e.date } : {})
      };
      const i = state.agenda.events.findIndex(x => x.id === e.id);
      if (i >= 0) state.agenda.events[i] = next; else state.agenda.events.push(next);
      ctx.save(); syncSoon(ctx); close(); ctx.render();
      if (window.SportlabWellness && window.SportlabWellness.toast) window.SportlabWellness.toast(isNew ? `Added ${next.title} at ${fmtTime(next.time)}` : 'Saved');
    };
    setTimeout(() => form.elements.title.focus(), 50);
  }

  /* ---------- events ---------- */
  function bind(ctx) {
    const { state, todayISO } = ctx;
    if (state.activeTab !== 'plan') { clearInterval(tick); tick = null; return; }
    ensure(state, todayISO);
    const toast = msg => window.SportlabWellness && window.SportlabWellness.toast && window.SportlabWellness.toast(msg);
    const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (error) { /* unsupported */ } };

    const unlock = document.querySelector('[data-plan-unlock]');
    if (unlock) unlock.onclick = () => {
      state.activeTab = 'workouts'; ctx.save(); ctx.render();
      const card = document.getElementById('workout-builder') || document.getElementById('membership');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const setup = document.getElementById('plan-setup');
    if (setup) setup.onsubmit = ev => {
      ev.preventDefault();
      const f = setup.elements;
      buildStarter(ctx, {
        wake: f.wake.value || '06:30', train: f.train.value || '18:00', bed: f.bed.value || '22:30',
        days: [...setup.querySelectorAll('input[name=days]:checked')].map(i => Number(i.value)),
        walk: f.walk.checked, meals: f.meals.checked, stretch: f.stretch.checked
      });
      selected = todayISO();
      ctx.track('plan_created');
      ctx.save(); syncSoon(ctx); ctx.render();
      buzz([10, 40, 10]);
      toast(`✨ Your plan is ready: ${state.agenda.events.length} items a week`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    document.querySelectorAll('[data-plan-done]').forEach(b => {
      b.onclick = () => {
        const iso = b.dataset.date; const id = b.dataset.planDone;
        const day = state.agenda.done[iso] || (state.agenda.done[iso] = {});
        if (day[id]) delete day[id]; else { day[id] = true; buzz(12); }
        const s = dayScore(state, iso);
        ctx.save(); syncSoon(ctx); ctx.render();
        if (s && s.done === s.total && day[id]) toast('🏆 Every item done today. Legendary.');
      };
    });
    document.querySelectorAll('[data-plan-day]').forEach(b => { b.onclick = () => { selected = b.dataset.planDay; if (!b.dataset.keepView) view = 'day'; ctx.render(); }; });
    document.querySelectorAll('[data-plan-today]').forEach(b => { b.onclick = () => { selected = ctx.todayISO ? ctx.todayISO() : isoOf(new Date()); ctx.render(); }; });
    document.querySelectorAll('[data-plan-week]').forEach(b => { b.onclick = () => { selected = shift(selected, Number(b.dataset.planWeek)); ctx.render(); }; });
    document.querySelectorAll('[data-plan-month]').forEach(b => {
      b.onclick = () => { const d = dateOf(`${selected.slice(0, 7)}-01`); d.setMonth(d.getMonth() + Number(b.dataset.planMonth)); selected = isoOf(d); ctx.render(); };
    });
    document.querySelectorAll('[data-plan-view]').forEach(b => { b.onclick = () => { view = b.dataset.planView; ctx.render(); }; });
    document.querySelectorAll('[data-plan-edit]').forEach(b => {
      b.onclick = () => { const e = state.agenda.events.find(x => x.id === b.dataset.planEdit); if (e) openEditor(ctx, e); };
    });
    const add = document.querySelector('[data-plan-add]');
    if (add) add.onclick = () => openEditor(ctx, null);
    const train = document.querySelector('[data-plan-train]');
    if (train) train.onclick = () => {
      state.activeTab = 'workouts'; ctx.save(); ctx.render();
      const card = document.getElementById('workout-builder');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const push = document.querySelector('[data-plan-push]');
    if (push) push.onclick = () => enablePush(ctx);
    const test = document.querySelector('[data-plan-testpush]');
    if (test) test.onclick = () => testPush();
    document.querySelectorAll('[data-theme-pick]').forEach(b => {
      b.onclick = () => { state.theme = b.dataset.themePick; ctx.save(); buzz(8); ctx.render(); };
    });
    const rebuild = document.querySelector('[data-plan-rebuild]');
    if (rebuild) rebuild.onclick = () => {
      if (!window.confirm('Start over with a new plan? Your current items will be replaced.')) return;
      state.agenda.setup = false; ctx.save(); ctx.render(); window.scrollTo({ top: 0 });
    };

    // Keep the countdown and the "now" line fresh while the Plan tab is open.
    clearInterval(tick);
    tick = setInterval(() => {
      if (state.activeTab !== 'plan' || document.hidden || document.querySelector('.sl-sheet-backdrop')) return;
      const el = document.querySelector('[data-countdown]');
      if (!el) return;
      const [iso, time] = el.dataset.countdown.split('|');
      const mins = iso === todayISO() ? toMin(time) - nowMin() : 1440 - nowMin() + toMin(time);
      if (mins <= 0) ctx.render(); else el.textContent = inWords(mins);
    }, 30000);

    if (window.SportlabCoach) window.SportlabCoach.bind(ctx);
    const widgetBtn = document.querySelector('[data-plan-widget]');
    if (widgetBtn) widgetBtn.addEventListener('click', () => linkWidget(ctx, widgetBtn));

    // Members who already turned notifications on: keep the server copy fresh once per visit.
    if (state.agenda.push && !bind.synced) { bind.synced = true; syncSoon(ctx); }
  }

  /** Called after membership loads: pull the saved plan from the account when this device has none. */
  async function load(ctx) {
    const { state, todayISO } = ctx;
    ensure(state, todayISO);
    if (state.agenda.setup || !ctx.user) return;
    try {
      const res = await fetch('/api/agenda');
      if (!res.ok) return;
      const data = await res.json();
      if (data.agenda && Array.isArray(data.agenda.events) && data.agenda.events.length) {
        state.agenda.events = data.agenda.events;
        state.agenda.setup = true;
        state.agenda.since = state.agenda.since || todayISO();
        ctx.save();
        if (state.activeTab === 'plan') ctx.render();
      }
    } catch (error) { /* offline: keep the local plan */ }
  }

  /* ---------- changes made by the AI coach (always after the member taps Apply) ---------- */
  const api = {
    eventsOn: (state, iso) => eventsOn(state, iso),
    fmtTime,
    newId,
    add(ctx, item) {
      ensure(ctx.state, ctx.todayISO);
      const e = Object.assign({ id: newId(), minutes: 0, remind: 0, on: true }, item);
      if (e.date) e.days = [dateOf(e.date).getDay()];
      ctx.state.agenda.events.push(e);
      if (!ctx.state.agenda.setup) { ctx.state.agenda.setup = true; ctx.state.agenda.since = ctx.todayISO(); }
      ctx.save(); syncSoon(ctx);
      return e;
    },
    update(ctx, id, patch) {
      const e = ctx.state.agenda.events.find(x => x.id === id);
      if (!e) return null;
      Object.assign(e, patch);
      if (e.date) e.days = [dateOf(e.date).getDay()];
      ctx.save(); syncSoon(ctx);
      return e;
    },
    skip(ctx, id, iso) {
      ensure(ctx.state, ctx.todayISO);
      const day = ctx.state.agenda.skip[iso] || (ctx.state.agenda.skip[iso] = {});
      day[id] = true;
      ctx.save(); syncSoon(ctx);
    },
    find: (state, id) => (state.agenda && Array.isArray(state.agenda.events) ? state.agenda.events.find(x => x.id === id) : null)
  };

  window.SportlabPlanner = { render, bind, load, ensure, TYPES, api, enablePush, pushSupported, iosNeedsInstall, selectedDay: () => selected };
})();
