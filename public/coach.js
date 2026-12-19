/* Sportlab Coach: a members-only AI coach chat. It reads the member's own plan, food diary and progress
   (sent with each message), answers, and proposes changes as action cards. Nothing changes until the
   member taps Apply. Used by planner.js: SportlabCoach.card(ctx) on the Plan dashboard, .bind(ctx). */
(function () {
  const MAX_SAVED = 40;
  const STARTERS = ["I'm sore today", 'What should I eat tonight?', 'Make me a 20-min workout'];
  const ACTION_ICON = { add_event: '➕', move_event: '🕒', skip_event: '⏭️', log_food: '🍽️', start_workout: '▶️' };
  let sending = false;
  let lastCtx = null;

  const pad = n => String(n).padStart(2, '0');
  const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const round = v => Math.round(num(v) * 10) / 10;
  const toast = msg => window.SportlabWellness && window.SportlabWellness.toast && window.SportlabWellness.toast(msg);
  const isMember = ctx => ctx.ownedDisciplines && ctx.ownedDisciplines.size > 0;

  function ensure(state) {
    if (!state.coach || typeof state.coach !== 'object' || Array.isArray(state.coach)) state.coach = { messages: [] };
    if (!Array.isArray(state.coach.messages)) state.coach.messages = [];
    return state.coach;
  }
  function firstName(ctx) {
    const u = ctx.user || {};
    const full = (u.name || (ctx.state.userProfile && ctx.state.userProfile.name) || '').trim();
    return full ? full.split(/\s+/)[0] : '';
  }

  /* ---------- what the coach knows ---------- */
  function eatenToday(state, today) {
    const entries = (state.diary && state.diary[today]) || [];
    const total = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    const foods = entries.slice(-25).map(e => {
      const f = num(e.grams) / 100; const p = e.per100g || {};
      const kcal = num(p.kcal) * f;
      total.kcal += kcal; total.protein += num(p.protein) * f; total.carbs += num(p.carbs) * f; total.fat += num(p.fat) * f;
      return { meal: e.meal, name: String(e.name || '').slice(0, 50), grams: Math.round(num(e.grams)), kcal: Math.round(kcal) };
    });
    return { total: { kcal: Math.round(total.kcal), protein: round(total.protein), carbs: round(total.carbs), fat: round(total.fat) }, foods };
  }

  function context(ctx) {
    const { state } = ctx;
    const today = ctx.todayISO();
    const agenda = state.agenda || { events: [], done: {}, skip: {} };
    const eaten = eatenToday(state, today);
    const m = state.macroInputs || null;
    const wellness = window.SportlabWellness;
    return {
      member: { firstName: firstName(ctx), memberships: [...ctx.ownedDisciplines], freeSports: ['Weightlifting', 'HIIT'] },
      now: {
        date: today,
        weekday: new Date().toLocaleDateString('en-GB', { weekday: 'long' }),
        time: nowHM(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dubai'
      },
      profile: m ? { age: m.age, heightCm: m.height, weightKg: m.weight, gender: m.gender, goal: m.goal, activity: m.activity } : null,
      dailyTargets: ctx.targets ? ctx.targets() : null,
      today: {
        eaten: eaten.total,
        foods: eaten.foods,
        waterMl: Math.round(num(state.water && state.water[today])),
        waterGoalMl: wellness && wellness.waterGoal ? wellness.waterGoal(state) : 2500
      },
      progress: {
        weights: (state.weights || []).slice(-8).map(w => ({ date: w.date, kg: w.kg })),
        recentWorkouts: (state.workouts || []).slice(0, 6).map(w => ({ date: w.date, sport: w.sport, duration: w.duration, level: w.level })),
        workoutStreakDays: ctx.streak ? ctx.streak() : 0
      },
      plan: {
        events: (agenda.events || []).slice(0, 40).map(e => ({
          id: e.id, type: e.type, title: e.title, time: e.time, minutes: e.minutes, remind: e.remind,
          ...(e.date ? { date: e.date } : { days: e.days })
        })),
        doneToday: Object.keys((agenda.done && agenda.done[today]) || {}),
        skippedToday: Object.keys((agenda.skip && agenda.skip[today]) || {}),
        dayNumbers: '0=Sunday, 1=Monday, ... 6=Saturday'
      }
    };
  }

  /* A one-line nudge on the dashboard card, worked out from the member's day. */
  function nudge(ctx) {
    const { state } = ctx;
    const today = ctx.todayISO();
    const hour = new Date().getHours();
    const targets = ctx.targets ? ctx.targets() : null;
    const eaten = eatenToday(state, today);
    const planner = window.SportlabPlanner && window.SportlabPlanner.api;
    const list = planner ? planner.eventsOn(state, today) : [];
    const now = hour * 60 + new Date().getMinutes();
    const nextWorkout = list.find(e => e.type === 'workout' && (Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3))) > now);
    if (targets && hour >= 15 && eaten.total.protein < targets.protein * 0.5) {
      const short = Math.round(targets.protein - eaten.total.protein);
      return { line: `You're ${short} g short on protein today.`, ask: 'Quick high-protein dinner idea?' };
    }
    if (nextWorkout) return { line: `${nextWorkout.title} at ${planner.fmtTime(nextWorkout.time)} today.`, ask: 'What should I eat before training?' };
    if (!eaten.foods.length && hour >= 10) return { line: 'Nothing in your food diary yet today.', ask: 'Plan my meals for today' };
    return { line: 'Ask about training, food, recovery or your plan.', ask: 'How am I doing this week?' };
  }

  /* ---------- dashboard card ---------- */
  function card(ctx) {
    if (!isMember(ctx)) return '';
    const n = nudge(ctx);
    const chips = [n.ask].concat(STARTERS.filter(s => s !== n.ask)).slice(0, 3);
    const esc = ctx.esc;
    return `
      <section class="sl-card sl-coach-card relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-4 sm:p-5" aria-labelledby="coach-card-title">
        <div class="flex items-center gap-3">
          <span class="sl-coach-avatar" aria-hidden="true">🥊</span>
          <div class="min-w-0 flex-1">
            <h2 id="coach-card-title" class="font-display text-lg font-bold text-white">Your AI coach</h2>
            <p class="text-xs text-slate-400">${esc(n.line)}</p>
          </div>
          <button type="button" data-coach-open class="shrink-0 rounded-xl bg-cyan-400 px-3.5 py-2 text-sm font-bold text-slate-950">Chat</button>
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
          ${chips.map(c => `<button type="button" data-coach-ask="${esc(c)}" class="sl-coach-chip">${esc(c)}</button>`).join('')}
        </div>
      </section>`;
  }

  /* ---------- chat sheet ---------- */
  function format(text, esc) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .split(/\n+/)
      .map(line => (/^\s*[-•]\s+/.test(line) ? `<span class="block pl-3 -indent-3">• ${line.replace(/^\s*[-•]\s+/, '')}</span>` : `<span class="block">${line}</span>`))
      .join('');
  }

  function actionCard(action, msgIndex, actionIndex, esc) {
    const done = action.applied;
    return `
      <div class="sl-coach-action ${done ? 'sl-coach-action-done' : ''}">
        <span class="text-lg" aria-hidden="true">${ACTION_ICON[action.kind] || '✨'}</span>
        <span class="min-w-0 flex-1 text-sm font-semibold text-white">${esc(action.label)}</span>
        <button type="button" data-coach-apply="${msgIndex}:${actionIndex}" ${done ? 'disabled' : ''} class="shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold ${done ? 'text-emerald-300' : 'bg-cyan-400 text-slate-950'}">${done ? '✓ Done' : 'Apply'}</button>
      </div>`;
  }

  function messagesHTML(ctx) {
    const { esc } = ctx;
    const coach = ensure(ctx.state);
    const name = firstName(ctx);
    const welcome = `
      <li class="sl-bubble sl-bubble-coach">
        <span class="block">Hey${name ? ` ${esc(name)}` : ''} 👋 I'm your Sportlab coach.</span>
        <span class="block">I can see your plan, food diary and progress, so ask me anything. I can also move your workouts, log food and build a session for you.</span>
      </li>`;
    const list = coach.messages.map((m, i) => {
      if (m.role === 'user') return `<li class="sl-bubble sl-bubble-user">${format(m.text, esc)}</li>`;
      return `
        <li class="sl-bubble sl-bubble-coach ${m.error ? 'sl-bubble-error' : ''}">${format(m.text, esc)}</li>
        ${(m.actions || []).length ? `<li class="space-y-2 pl-1">${m.actions.map((a, j) => actionCard(a, i, j, esc)).join('')}</li>` : ''}`;
    }).join('');
    const last = coach.messages[coach.messages.length - 1];
    const chips = !coach.messages.length ? [nudge(ctx).ask].concat(STARTERS) : (last && last.role === 'coach' && Array.isArray(last.suggestions) ? last.suggestions : []);
    const typing = sending ? '<li class="sl-bubble sl-bubble-coach" aria-label="Coach is typing"><span class="sl-typing"><i></i><i></i><i></i></span></li>' : '';
    const chipRow = !sending && chips.length
      ? `<li class="flex flex-wrap gap-2 pt-1">${[...new Set(chips)].slice(0, 4).map(c => `<button type="button" data-coach-ask="${esc(c)}" class="sl-coach-chip">${esc(c)}</button>`).join('')}</li>`
      : '';
    return welcome + list + typing + chipRow;
  }

  function sheetEl() { return document.getElementById('sl-coach'); }

  function paint(ctx) {
    const sheet = sheetEl();
    if (!sheet) return;
    const list = sheet.querySelector('[data-coach-list]');
    list.innerHTML = messagesHTML(ctx);
    const left = ensure(ctx.state).left;
    sheet.querySelector('[data-coach-left]').textContent = Number.isFinite(left) ? `${left} messages left today` : 'Knows your plan, food & progress';
    sheet.querySelector('[data-coach-send]').disabled = sending;
    bindList(ctx);
    const scroller = sheet.querySelector('[data-coach-scroll]');
    requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
  }

  function open(ctx, ask) {
    lastCtx = ctx;
    if (!isMember(ctx)) { toast('Coach is part of a Sportlab membership.'); return; }
    let sheet = sheetEl();
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'sl-coach';
      sheet.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center sl-sheet-backdrop';
      sheet.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="coach-title" class="sl-sheet sl-coach-sheet flex w-full flex-col overflow-hidden rounded-t-3xl border border-slate-800 bg-slate-900 sm:max-w-lg sm:rounded-3xl">
          <header class="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
            <span class="sl-coach-avatar sl-coach-avatar-sm" aria-hidden="true">🥊</span>
            <div class="min-w-0 flex-1">
              <h2 id="coach-title" class="font-display text-lg font-bold leading-tight text-white">Coach</h2>
              <p data-coach-left class="truncate text-[11px] text-slate-400">Knows your plan, food & progress</p>
            </div>
            <button type="button" data-coach-clear class="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-400 hover:text-white">New chat</button>
            <button type="button" data-coach-close aria-label="Close" class="h-10 w-10 rounded-xl text-lg text-slate-300 hover:bg-slate-800">✕</button>
          </header>
          <div data-coach-scroll class="flex-1 overflow-y-auto px-4 py-4">
            <ul data-coach-list class="space-y-3" aria-live="polite"></ul>
          </div>
          <form data-coach-form class="flex items-end gap-2 border-t border-slate-800 p-3">
            <label class="sr-only" for="coach-input">Message your coach</label>
            <textarea id="coach-input" rows="1" maxlength="1000" placeholder="Ask your coach…" class="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-[15px] text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"></textarea>
            <button type="submit" data-coach-send aria-label="Send" class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-cyan-400 text-slate-950 disabled:opacity-50">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
            </button>
          </form>
        </div>`;
      document.body.appendChild(sheet);
      document.documentElement.classList.add('sl-sheet-open');
      const close = () => { sheet.remove(); document.documentElement.classList.remove('sl-sheet-open'); };
      sheet.addEventListener('click', ev => { if (ev.target === sheet) close(); });
      sheet.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); });
      sheet.querySelector('[data-coach-close]').onclick = close;
      sheet.querySelector('[data-coach-clear]').onclick = () => {
        const c = ensure(lastCtx.state); c.messages = []; lastCtx.save(); paint(lastCtx);
      };
      const form = sheet.querySelector('[data-coach-form]');
      const input = form.querySelector('textarea');
      input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = `${Math.min(128, input.scrollHeight)}px`; });
      input.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); }
      });
      form.onsubmit = ev => {
        ev.preventDefault();
        const text = input.value.trim();
        if (!text || sending) return;
        input.value = ''; input.style.height = 'auto';
        void send(lastCtx, text);
      };
      if (!ask) setTimeout(() => input.focus(), 60);
    }
    paint(ctx);
    if (ask) void send(ctx, ask);
  }

  async function send(ctx, text) {
    if (sending) return;
    const coach = ensure(ctx.state);
    coach.messages.push({ role: 'user', text: text.slice(0, 1000), at: Date.now() });
    coach.messages = coach.messages.slice(-MAX_SAVED);
    ctx.save();
    sending = true;
    paint(ctx);
    ctx.track('coach_message');
    let reply;
    try {
      const res = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          today: ctx.todayISO(),
          messages: coach.messages.filter(m => !m.error).slice(-12).map(m => ({ role: m.role, text: m.text })),
          context: context(ctx)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Your coach is busy right now. Try again in a moment.');
      reply = { role: 'coach', text: data.reply, actions: data.actions || [], suggestions: data.suggestions || [], at: Date.now() };
      if (Number.isFinite(data.left)) coach.left = data.left;
    } catch (error) {
      reply = { role: 'coach', text: error.message || 'Something went wrong. Try again.', error: true, at: Date.now() };
    }
    sending = false;
    coach.messages.push(reply);
    coach.messages = coach.messages.slice(-MAX_SAVED);
    ctx.save();
    paint(ctx);
  }

  /* ---------- applying actions ---------- */
  function apply(ctx, action) {
    const { state } = ctx;
    const planner = window.SportlabPlanner && window.SportlabPlanner.api;
    const today = ctx.todayISO();
    switch (action.kind) {
      case 'add_event': {
        if (!planner) return false;
        const item = { type: action.type, title: action.title, time: action.time, minutes: action.minutes, remind: action.remind };
        if (action.date) item.date = action.date; else item.days = action.days;
        planner.add(ctx, item);
        return true;
      }
      case 'move_event': {
        if (!planner) return false;
        const e = planner.find(state, action.eventId);
        if (!e) { toast('That item is no longer in your plan.'); return false; }
        if (action.permanent) {
          if (e.date) return false; // one-time items have no "from now on"
          planner.update(ctx, e.id, { time: action.time });
        } else if (e.date) {
          planner.update(ctx, e.id, { time: action.time, date: action.toDate || e.date });
        } else if (action.fromDate && action.toDate) {
          planner.skip(ctx, e.id, action.fromDate);
          planner.add(ctx, { type: e.type, title: e.title, minutes: e.minutes, remind: e.remind, time: action.time, date: action.toDate });
        } else {
          return false;
        }
        return true;
      }
      case 'skip_event': {
        if (!planner || !planner.find(state, action.eventId)) { toast('That item is no longer in your plan.'); return false; }
        planner.skip(ctx, action.eventId, action.date);
        return true;
      }
      case 'log_food': {
        const grams = Math.max(1, num(action.grams));
        const per = v => Math.round((num(v) * 100 / grams) * 10) / 10;
        if (!state.diary || typeof state.diary !== 'object') state.diary = {};
        const list = state.diary[today] || (state.diary[today] = []);
        list.push({
          id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          meal: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'].includes(action.meal) ? action.meal : 'Snacks',
          foodId: `coach-${Date.now()}`,
          name: action.name,
          brand: '',
          source: 'Coach',
          grams: Math.round(grams),
          label: `${Math.round(grams)} g`,
          per100g: { kcal: per(action.kcal), protein: per(action.protein), carbs: per(action.carbs), fat: per(action.fat) },
          servings: [],
          time: nowHM()
        });
        ctx.save();
        return true;
      }
      case 'start_workout': {
        const sheet = sheetEl();
        if (sheet) { sheet.remove(); document.documentElement.classList.remove('sl-sheet-open'); }
        const ok = ctx.startWorkout && ctx.startWorkout(action);
        if (!ok) toast(ctx.inPlayApp ? 'That discipline is not active on your account.' : 'That discipline is locked. Unlock it in Train.');
        return !!ok;
      }
      default:
        return false;
    }
  }

  function bindList(ctx) {
    const sheet = sheetEl();
    if (!sheet) return;
    sheet.querySelectorAll('[data-coach-ask]').forEach(b => { b.onclick = () => { if (!sending) void send(ctx, b.dataset.coachAsk); }; });
    sheet.querySelectorAll('[data-coach-apply]').forEach(b => {
      b.onclick = () => {
        const [mi, ai] = b.dataset.coachApply.split(':').map(Number);
        const msg = ensure(ctx.state).messages[mi];
        const action = msg && msg.actions && msg.actions[ai];
        if (!action || action.applied) return;
        const isWorkout = action.kind === 'start_workout';
        if (!apply(ctx, action)) return;
        action.applied = true;
        ctx.save();
        ctx.track('coach_action');
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (error) { /* unsupported */ }
        if (isWorkout) return; // the guided player has taken over
        toast(`✓ ${action.label}`);
        ctx.render();
        paint(ctx);
      };
    });
  }

  function bind(ctx) {
    lastCtx = ctx;
    document.querySelectorAll('[data-coach-open]').forEach(b => { b.onclick = () => open(ctx); });
    document.querySelectorAll('#main-content [data-coach-ask]').forEach(b => { b.onclick = () => open(ctx, b.dataset.coachAsk); });
    if (sheetEl()) paint(ctx);
  }

  window.SportlabCoach = { card, bind, open, context, nudge };
})();
