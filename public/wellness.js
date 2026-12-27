/* Sportlab wellness features: water tracker, meal & water reminders, guided workout sessions and achievements.
   Used by index.html through window.SportlabWellness with the same ctx object as the food diary,
   plus ctx.streak() and ctx.inPlayApp. Everything is stored in this browser. */
(function () {
  const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const fmtInt = value => Math.round(num(value)).toLocaleString();
  const pad = n => String(n).padStart(2, '0');
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return null;
    const h = Number(m[1]), min = Number(m[2]);
    return h < 24 && min < 60 ? h * 60 + min : null;
  }
  const fromMinutes = total => `${pad(Math.floor(((total % 1440) + 1440) % 1440 / 60))}:${pad(((total % 1440) + 1440) % 1440 % 60)}`;

  function prettyTime(hhmm) {
    const mins = toMinutes(hhmm);
    if (mins === null) return hhmm;
    const d = new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  /* ---------------- Water ---------------- */

  function waterGoal(state) {
    const lastWeight = Array.isArray(state.weights) && state.weights.length ? num(state.weights[state.weights.length - 1].kg) : 0;
    const kg = num(state.macroInputs && state.macroInputs.weight) || lastWeight;
    if (!kg) return 2500;
    return Math.min(4500, Math.max(1500, Math.round((kg * 35) / 50) * 50));
  }

  function ensureWater(state) {
    if (!state.water || typeof state.water !== 'object' || Array.isArray(state.water)) state.water = {};
  }

  function renderWater(ctx) {
    const { state } = ctx;
    ensureWater(state);
    const date = state.diaryDate || ctx.todayISO();
    const drunk = num(state.water[date]);
    const goal = waterGoal(state);
    const pct = Math.min(100, (drunk / goal) * 100);
    const glasses = Math.ceil(goal / 250);
    const full = Math.floor(drunk / 250);
    const done = drunk >= goal;
    return `
      <section class="sl-card rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6" aria-labelledby="water-title">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">Hydration</p>
            <h2 id="water-title" class="font-display text-2xl font-bold text-white mt-1">${done ? 'Goal reached — nice work' : 'Drink water'}</h2>
            <p class="text-sm text-slate-400 mt-1">Goal ${fmtInt(goal)} ml${num(state.macroInputs && state.macroInputs.weight) || (state.weights || []).length ? ' · about 35 ml per kg of body weight' : ' · log your weight for a personal goal'}.</p>
          </div>
          <button type="button" data-open-reminders class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400">⏰ Water reminders</button>
        </div>
        <div class="mt-5 grid grid-cols-[auto,1fr] items-center gap-5 sm:gap-8">
          <div class="sl-bottle" role="img" aria-label="${fmtInt(drunk)} of ${fmtInt(goal)} millilitres">
            <div class="sl-bottle-fill" style="height:${pct.toFixed(1)}%"><div class="sl-wave"></div></div>
            <span class="sl-bottle-label">${Math.round(pct)}%</span>
          </div>
          <div class="space-y-4 min-w-0">
            <p class="font-display text-3xl font-bold text-white tabular-nums">${fmtInt(drunk)}<span class="text-base font-semibold text-slate-400"> / ${fmtInt(goal)} ml</span></p>
            <div class="flex flex-wrap gap-1.5" aria-hidden="true">
              ${Array.from({ length: glasses }, (_, i) => `<span class="sl-glass ${i < full ? 'sl-glass-full' : ''}"></span>`).join('')}
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" data-water="250" class="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-300">+ Glass 250 ml</button>
              <button type="button" data-water="500" class="rounded-xl border border-cyan-400/40 px-4 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/10">+ Bottle 500 ml</button>
              <button type="button" data-water="-250" ${drunk <= 0 ? 'disabled' : ''} class="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-slate-500 disabled:opacity-40" aria-label="Remove 250 ml">Undo</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  function bindWater(ctx) {
    const { state } = ctx;
    document.querySelectorAll('[data-water]').forEach(button => {
      button.onclick = () => {
        ensureWater(state);
        const date = state.diaryDate || ctx.todayISO();
        const before = num(state.water[date]);
        const next = Math.max(0, Math.min(10000, before + Number(button.getAttribute('data-water'))));
        state.water[date] = next;
        if (next > before) ctx.track('water_logged');
        const goal = waterGoal(state);
        if (before < goal && next >= goal) celebrate();
        ctx.save();
        ctx.render();
      };
    });
    document.querySelectorAll('[data-open-reminders]').forEach(button => {
      button.onclick = () => {
        state.activeTab = 'profile';
        ctx.save();
        ctx.render();
        const card = document.getElementById('reminders');
        if (card) card.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      };
    });
  }

  /* ---------------- Reminders ---------------- */

  const PRESETS = {
    standard: {
      label: 'Everyday',
      items: [['Breakfast', '08:00', 'meal'], ['Lunch', '13:00', 'meal'], ['Snack', '16:30', 'meal'], ['Dinner', '19:30', 'meal']],
      water: { on: true, every: 90, from: '08:00', to: '22:00' }
    },
    training: {
      label: 'Training day',
      items: [['Breakfast', '07:30', 'meal'], ['Lunch', '12:30', 'meal'], ['Pre-workout snack', '16:45', 'meal'], ['Workout time', '18:00', 'workout'], ['Recovery dinner', '20:00', 'meal']],
      water: { on: true, every: 60, from: '07:30', to: '22:00' }
    },
    ramadan: {
      label: 'Ramadan',
      items: [['Suhoor', '04:00', 'meal'], ['Iftar', '18:00', 'meal'], ['Light workout', '20:30', 'workout'], ['Evening meal', '21:30', 'meal']],
      water: { on: true, every: 60, from: '18:15', to: '03:45' }
    }
  };

  function presetItems(key) {
    return PRESETS[key].items.map(([label, time, kind], i) => ({ id: `${key}-${i}`, label, time, kind, on: true }));
  }

  function ensureReminders(state) {
    const r = state.reminders;
    if (!r || typeof r !== 'object' || !Array.isArray(r.items) || !r.water) {
      state.reminders = { on: false, preset: 'standard', items: presetItems('standard'), water: { ...PRESETS.standard.water }, fired: {} };
    }
    const rem = state.reminders;
    rem.items = rem.items.filter(item => item && toMinutes(item.time) !== null).slice(0, 20);
    if (!rem.fired || typeof rem.fired !== 'object') rem.fired = {};
    if (![30, 45, 60, 90, 120, 180].includes(Number(rem.water.every))) rem.water.every = 90;
    if (toMinutes(rem.water.from) === null) rem.water.from = '08:00';
    if (toMinutes(rem.water.to) === null) rem.water.to = '22:00';
    return rem;
  }

  // Water reminder times between "from" and "to"; the window may cross midnight (e.g. Ramadan nights).
  function waterSlots(water) {
    const from = toMinutes(water.from), to = toMinutes(water.to), every = Number(water.every) || 90;
    if (from === null || to === null) return [];
    const span = ((to - from) + 1440) % 1440;
    const slots = [];
    for (let t = 0; t <= span && slots.length < 48; t += every) slots.push(fromMinutes(from + t));
    return slots;
  }

  function permissionState() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  function renderReminders(ctx) {
    const { state, esc } = ctx;
    const rem = ensureReminders(state);
    const perm = permissionState();
    const slots = waterSlots(rem.water);
    const statusText = !rem.on
      ? 'Reminders are off.'
      : perm === 'granted'
        ? 'On — you will get a notification at each time while Sportlab is open or running in the background. For alarms when the app is fully closed, also add them to your phone’s calendar.'
        : perm === 'denied'
          ? 'Notifications are blocked for this site. Allow them in your browser settings, or use “Add to my calendar” for alarms.'
          : perm === 'unsupported'
            ? 'This browser cannot show notifications. Use “Add to my calendar” to get alarms on your phone.'
            : 'Allow notifications to get reminders.';
    return `
      <section id="reminders" class="sl-card max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-5 scroll-mt-28" aria-labelledby="reminders-title">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">Reminders</p>
            <h2 id="reminders-title" class="font-display text-2xl font-bold text-white mt-1">Meal &amp; water alarms</h2>
            <p class="text-sm text-slate-400 mt-1">Choose when you eat, when to drink water and when to train.</p>
          </div>
          <button type="button" id="rem-toggle" role="switch" aria-checked="${rem.on ? 'true' : 'false'}" class="sl-switch ${rem.on ? 'sl-switch-on' : ''}"><span class="sr-only">Reminders on</span></button>
        </div>
        ${rem.on ? '' : '<p class="text-xs text-slate-400">Switch on to set meal, water and training times.</p>'}
        ${!rem.on ? '' : `
        <p role="status" class="rounded-xl border ${rem.on && perm === 'granted' ? 'border-cyan-400/30 bg-cyan-400/5 text-cyan-100' : 'border-slate-700 bg-slate-950 text-slate-300'} px-4 py-3 text-sm">${esc(statusText)}</p>

        <div>
          <p class="text-xs font-semibold text-slate-300 mb-2">Quick setup</p>
          <div class="flex flex-wrap gap-2">
            ${Object.entries(PRESETS).map(([key, preset]) => `<button type="button" data-rem-preset="${key}" class="rounded-full border px-3 py-1.5 text-xs font-semibold ${rem.preset === key ? 'border-cyan-400 bg-cyan-400/10 text-cyan-200' : 'border-slate-700 text-slate-300 hover:border-slate-500'}">${key === 'ramadan' ? '☾ ' : ''}${esc(preset.label)}</button>`).join('')}
          </div>
        </div>

        <div class="space-y-2">
          <p class="text-xs font-semibold text-slate-300">Meals &amp; training</p>
          <ul class="space-y-2">
            ${rem.items.map(item => `
              <li class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2">
                <input type="checkbox" data-rem-on="${esc(item.id)}" ${item.on ? 'checked' : ''} aria-label="Remind me about ${esc(item.label)}" class="w-4 h-4 rounded border-slate-600 bg-transparent text-cyan-400 focus:ring-cyan-400">
                <span class="w-5 text-center" aria-hidden="true">${item.kind === 'workout' ? '🏋' : '🍽'}</span>
                <span class="min-w-[9rem] flex-1 truncate text-sm font-medium text-slate-100">${esc(item.label)}</span>
                <input type="time" data-rem-time="${esc(item.id)}" value="${esc(item.time)}" aria-label="${esc(item.label)} time" class="ml-auto rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-white tabular-nums">
                <button type="button" data-rem-del="${esc(item.id)}" aria-label="Delete ${esc(item.label)} reminder" class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800">✕</button>
              </li>`).join('')}
          </ul>
          <form id="rem-add" class="flex gap-2 pt-1">
            <input name="label" required maxlength="40" placeholder="Add a reminder, e.g. Protein shake" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500">
            <input name="time" type="time" required value="10:30" aria-label="Time" class="rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-sm text-white">
            <button type="submit" class="rounded-xl border border-cyan-400/40 px-3 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/10">Add</button>
          </form>
        </div>

        <div class="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <label class="flex items-center gap-3 text-sm font-medium text-slate-100">
            <input type="checkbox" id="rem-water-on" ${rem.water.on ? 'checked' : ''} class="w-4 h-4 rounded border-slate-600 bg-transparent text-cyan-400 focus:ring-cyan-400">
            💧 Drink water every
            <select id="rem-water-every" class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-white">
              ${[30, 45, 60, 90, 120, 180].map(m => `<option value="${m}" ${Number(rem.water.every) === m ? 'selected' : ''}>${m < 60 ? `${m} min` : `${m / 60} h`}</option>`).join('')}
            </select>
          </label>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            from <input type="time" id="rem-water-from" value="${esc(rem.water.from)}" class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-white">
            to <input type="time" id="rem-water-to" value="${esc(rem.water.to)}" class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-white">
            <span>· ${slots.length} reminders a day</span>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button type="button" id="rem-calendar" class="rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300">📅 Add alarms to my calendar</button>
          <button type="button" id="rem-test" class="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:border-cyan-400">Send a test reminder</button>
        </div>
        <p class="text-xs text-slate-400">The calendar file works on iPhone and Android: open it and choose “Add all”. Your phone then rings at each time every day, even when Sportlab is closed.</p>
        `}
      </section>`;
  }

  async function askPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission !== 'default') return Notification.permission;
    try { return await Notification.requestPermission(); } catch (error) { return Notification.permission; }
  }

  async function notify(title, body, tag) {
    toast(`${title} — ${body}`);
    if (permissionState() !== 'granted') return;
    const options = { body, tag, renotify: true, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', vibrate: [200, 100, 200], data: { url: '/' } };
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg) { await reg.showNotification(title, options); return; }
    } catch (error) { /* fall back below */ }
    try { new Notification(title, options); } catch (error) { /* some browsers only allow service worker notifications */ }
  }

  function bindReminders(ctx) {
    const { state } = ctx;
    if (!document.getElementById('reminders')) return;
    const rem = ensureReminders(state);
    const commit = (rerender = true) => { ctx.save(); if (rerender) ctx.render(); };

    document.getElementById('rem-toggle').onclick = async () => {
      if (!rem.on) {
        rem.on = true;
        await askPermission();
        ctx.track('reminders_set');
      } else {
        rem.on = false;
      }
      commit();
    };
    document.querySelectorAll('[data-rem-preset]').forEach(button => {
      button.onclick = () => {
        const key = button.getAttribute('data-rem-preset');
        rem.preset = key;
        rem.items = presetItems(key);
        rem.water = { ...PRESETS[key].water };
        commit();
      };
    });
    document.querySelectorAll('[data-rem-on]').forEach(input => {
      input.onchange = () => {
        const item = rem.items.find(i => i.id === input.getAttribute('data-rem-on'));
        if (item) item.on = input.checked;
        commit(false);
      };
    });
    document.querySelectorAll('[data-rem-time]').forEach(input => {
      input.onchange = () => {
        const item = rem.items.find(i => i.id === input.getAttribute('data-rem-time'));
        if (item && toMinutes(input.value) !== null) { item.time = input.value; rem.preset = 'custom'; }
        commit(false);
      };
    });
    document.querySelectorAll('[data-rem-del]').forEach(button => {
      button.onclick = () => {
        rem.items = rem.items.filter(i => i.id !== button.getAttribute('data-rem-del'));
        rem.preset = 'custom';
        commit();
      };
    });
    if (!document.getElementById('rem-add')) return; // settings are folded while reminders are off
    document.getElementById('rem-add').onsubmit = event => {
      event.preventDefault();
      const form = event.target;
      const label = form.elements.label.value.trim();
      const time = form.elements.time.value;
      if (!label || toMinutes(time) === null) return;
      rem.items.push({ id: `custom-${Date.now()}`, label: label.slice(0, 40), time, kind: /work|train|gym|run/i.test(label) ? 'workout' : 'meal', on: true });
      rem.items.sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
      rem.preset = 'custom';
      commit();
    };
    document.getElementById('rem-water-on').onchange = event => { rem.water.on = event.target.checked; commit(false); };
    document.getElementById('rem-water-every').onchange = event => { rem.water.every = Number(event.target.value); commit(); };
    document.getElementById('rem-water-from').onchange = event => { if (toMinutes(event.target.value) !== null) rem.water.from = event.target.value; commit(); };
    document.getElementById('rem-water-to').onchange = event => { if (toMinutes(event.target.value) !== null) rem.water.to = event.target.value; commit(); };
    document.getElementById('rem-test').onclick = async () => {
      const perm = await askPermission();
      await notify('💧 Time for water', 'This is how your Sportlab reminders will look.', 'sportlab-test');
      if (perm !== 'granted') ctx.render();
    };
    document.getElementById('rem-calendar').onclick = () => downloadCalendar(rem);
  }

  // Checks once every 20 seconds whether a reminder is due. Each reminder fires at most once a day.
  let schedulerStarted = false;
  function startScheduler(ctx) {
    if (schedulerStarted) return;
    schedulerStarted = true;
    const tick = () => {
      const { state } = ctx;
      const rem = state.reminders;
      if (!rem || !rem.on) return;
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const today = ctx.todayISO();
      const due = [];
      (rem.items || []).forEach(item => {
        if (item.on) due.push({ key: `i:${item.id}:${item.time}`, time: item.time, title: item.kind === 'workout' ? `🏋 ${item.label}` : `🍽 ${item.label} time`, body: item.kind === 'workout' ? 'Your session is waiting. Open Sportlab to start a guided workout.' : 'Log it in your Sportlab food diary to stay on target.' });
      });
      if (rem.water && rem.water.on) {
        waterSlots(rem.water).forEach(time => due.push({ key: `w:${time}`, time, title: '💧 Drink water', body: 'Have a glass of water and tap +250 ml in Sportlab.' }));
      }
      let changed = false;
      due.forEach(reminder => {
        const at = toMinutes(reminder.time);
        const late = ((nowMin - at) + 1440) % 1440;
        if (late > 2) return; // only fire within 2 minutes of the time
        if (rem.fired[reminder.key] === today) return;
        rem.fired[reminder.key] = today;
        changed = true;
        notify(reminder.title, reminder.body, reminder.key);
      });
      if (changed) {
        Object.keys(rem.fired).forEach(key => { if (rem.fired[key] < today && Object.keys(rem.fired).length > 80) delete rem.fired[key]; });
        ctx.save();
      }
    };
    setInterval(tick, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    tick();
  }

  function icsEscape(text) {
    return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  function downloadCalendar(rem) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const day = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`;
    const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
    const events = [];
    rem.items.filter(i => i.on).forEach(item => events.push({ uid: item.id, time: item.time, title: item.kind === 'workout' ? `🏋 ${item.label}` : `🍽 ${item.label}`, body: 'Sportlab reminder' }));
    if (rem.water.on) waterSlots(rem.water).forEach(time => events.push({ uid: `water-${time.replace(':', '')}`, time, title: '💧 Drink water', body: 'Have a glass of water (250 ml).' }));
    if (!events.length) { toast('Turn on at least one reminder first.'); return; }
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sportlab//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Sportlab reminders'];
    events.forEach(event => {
      const [h, m] = event.time.split(':');
      lines.push('BEGIN:VEVENT', `UID:sportlab-${event.uid}@eat-right.vercel.app`, `DTSTAMP:${stamp}`, `DTSTART:${day}T${h}${m}00`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
        `SUMMARY:${icsEscape(event.title)}`, `DESCRIPTION:${icsEscape(event.body)}`, 'TRANSP:TRANSPARENT',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(event.title)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sportlab-reminders.ics';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Calendar file with ${events.length} daily alarms downloaded. Open it to add them.`);
  }

  /* ---------------- Toast & confetti ---------------- */

  let toastTimer = null;
  function toast(message) {
    let el = document.getElementById('sl-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sl-toast';
      el.setAttribute('role', 'status');
      el.className = 'sl-toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('sl-toast-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('sl-toast-show'), 4200);
  }

  function celebrate() {
    if (reduceMotion()) return;
    const layer = document.createElement('div');
    layer.className = 'sl-confetti';
    layer.setAttribute('aria-hidden', 'true');
    const colors = ['#22d3ee', '#67e8f9', '#0ea5e9', '#a5f3fc', '#fbbf24', '#fb7185'];
    for (let i = 0; i < 60; i += 1) {
      const piece = document.createElement('i');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${Math.random() * 0.4}s`;
      piece.style.animationDuration = `${1.6 + Math.random() * 1.2}s`;
      piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
      layer.appendChild(piece);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3400);
  }

  /* ---------------- Guided workout session ---------------- */

  let player = null;

  function beep(freq = 880, duration = 0.15) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      player.audio = player.audio || new AudioCtx();
      const ac = player.audio;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
      osc.connect(gain).connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration + 0.02);
    } catch (error) { /* sound is optional */ }
  }

  // Boxing-gym bell: a struck metal bell is a few out-of-tune partials that ring out slowly.
  function bell(strikes = 1) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      player.audio = player.audio || new AudioCtx();
      const ac = player.audio;
      for (let k = 0; k < strikes; k += 1) {
        const t = ac.currentTime + k * 0.32;
        [[1, 0.5, 1.6], [2.76, 0.25, 1.1], [5.4, 0.12, 0.6], [8.93, 0.06, 0.35]].forEach(([ratio, level, decay]) => {
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = 'sine';
          osc.frequency.value = 560 * ratio;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(level, t + 0.004);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
          osc.connect(gain).connect(ac.destination);
          osc.start(t);
          osc.stop(t + decay + 0.05);
        });
      }
    } catch (error) { /* sound is optional */ }
  }

  /* Work / rest intervals for the main blocks. "auto" picks by sport and level: fight sports get
     real rounds, conditioning gets 40/20-style intervals, lifting keeps one block for sets. */
  const INTERVAL_KEY = 'sportlab-interval';
  const INTERVAL_CHOICES = { auto: 'Auto', '40-20': '40 s / 20 s', '30-30': '30 s / 30 s', '45-15': '45 s / 15 s', '60-30': '1:00 / 0:30', '120-60': '2:00 / 1:00', '180-60': '3:00 / 1:00', off: 'No intervals' };

  function autoInterval(workout) {
    const lvl = { Beginner: 0, Intermediate: 1, Advanced: 2 }[workout.level] ?? 0;
    const sport = String(workout.sport || '');
    if (/box|muay|kick|mma/i.test(sport)) return [[120, 60], [180, 60], [180, 60]][lvl];
    if (/bjj|wrestl|jiu|grappl/i.test(sport)) return [[120, 60], [180, 60], [300, 60]][lvl];
    if (/weight|lift|strength|power/i.test(sport)) return null;
    return [[30, 30], [40, 20], [45, 15]][lvl];
  }

  function intervalFor(workout) {
    let choice = 'auto';
    try { choice = localStorage.getItem(INTERVAL_KEY) || 'auto'; } catch (error) { /* private mode */ }
    if (!INTERVAL_CHOICES[choice]) choice = 'auto';
    if (choice === 'off') return { choice, pattern: null };
    if (choice === 'auto') return { choice, pattern: autoInterval(workout) };
    return { choice, pattern: choice.split('-').map(Number) };
  }

  const isIntervalBlock = section => !/warm|cool|amrap|emom/i.test(section.title || '');

  function buildPhases(section, pattern) {
    if (!pattern || !isIntervalBlock(section)) return [{ kind: 'block', seconds: section.seconds }];
    const [work, rest] = pattern;
    const rounds = Math.max(1, Math.round((section.seconds + rest) / (work + rest)));
    const phases = [];
    for (let r = 1; r <= rounds; r += 1) {
      phases.push({ kind: 'work', round: r, rounds, seconds: work });
      if (r < rounds) phases.push({ kind: 'rest', round: r, rounds, seconds: rest });
    }
    return phases;
  }

  function loadSection(index) {
    player.index = index;
    player.phases = buildPhases(player.sections[index], player.interval.pattern);
    player.phase = 0;
    player.left = player.phases[0].seconds;
  }

  const fmtClock = secs => `${Math.floor(secs / 60)}:${pad(secs % 60)}`;

  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !player.lock) player.lock = await navigator.wakeLock.request('screen');
      if (!on && player && player.lock) { await player.lock.release(); player.lock = null; }
    } catch (error) { /* not supported or not allowed */ }
  }

  function startSession(ctx, workout) {
    if (!workout || !Array.isArray(workout.sections) || !workout.sections.length) return;
    closeSession();
    const sections = workout.sections.map(section => ({ ...section, seconds: Math.max(30, Math.round(num(section.minutes) * 60) || 60) }));
    player = { ctx, workout, sections, index: 0, phases: [], phase: 0, left: 0, interval: intervalFor(workout), running: true, timer: null, startedAt: Date.now(), lastFocus: document.activeElement };
    loadSection(0);
    const el = document.createElement('div');
    el.id = 'session-player';
    el.className = 'fixed inset-0 z-50 sl-session';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', `${workout.sport} guided session`);
    document.body.appendChild(el);
    document.documentElement.classList.add('sl-sheet-open');
    el.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeSession();
      if (event.key === ' ' && event.target === el) { event.preventDefault(); togglePlay(); }
    });
    ctx.track('session_started');
    paintSession();
    tickSession();
    keepAwake(true);
    beep(660, 0.2);
  }

  function tickSession() {
    clearInterval(player.timer);
    player.timer = setInterval(() => {
      if (!player || !player.running) return;
      player.left -= 1;
      if (player.left <= 3 && player.left > 0) beep(740, 0.1);
      if (player.left <= 0) {
        const ended = player.phases[player.phase];
        if (player.phase < player.phases.length - 1) {
          player.phase += 1;
          player.left = player.phases[player.phase].seconds;
          // Bell three times when a round ends, once when the next round starts.
          if (ended.kind === 'work') bell(3); else bell(1);
          if (navigator.vibrate) navigator.vibrate(ended.kind === 'work' ? [200, 100, 200] : 200);
          paintSession();
        } else if (player.index < player.sections.length - 1) {
          if (ended.kind === 'work') bell(3); else beep(990, 0.35);
          loadSection(player.index + 1);
          if (player.phases[0].kind === 'work') setTimeout(() => player && bell(1), 1100);
          if (navigator.vibrate) navigator.vibrate(200);
          paintSession();
        } else {
          if (ended.kind === 'work') bell(3); else beep(990, 0.35);
          finishSession();
          return;
        }
      }
      updateClock();
    }, 1000);
  }

  function updateClock() {
    const clock = document.getElementById('sl-clock');
    if (!clock || !player) return;
    const phase = player.phases[player.phase];
    clock.textContent = fmtClock(player.left);
    const ring = document.getElementById('sl-clock-arc');
    if (ring) {
      const c = 2 * Math.PI * 92;
      ring.setAttribute('stroke-dasharray', `${(c * (player.left / phase.seconds)).toFixed(1)} ${c.toFixed(1)}`);
    }
  }

  function togglePlay() {
    if (!player) return;
    player.running = !player.running;
    keepAwake(player.running);
    paintSession();
  }

  function paintSession() {
    const el = document.getElementById('session-player');
    if (!el || !player) return;
    const esc = player.ctx.esc;
    const section = player.sections[player.index];
    const next = player.sections[player.index + 1];
    const phase = player.phases[player.phase];
    const resting = phase.kind === 'rest';
    const c = 2 * Math.PI * 92;
    const phaseLabel = phase.kind === 'block' ? '' : resting
      ? `<p class="text-center text-sm font-bold uppercase tracking-[0.2em] text-amber-300">Rest · round ${phase.round + 1} next</p>`
      : `<p class="text-center text-sm font-bold uppercase tracking-[0.2em] text-cyan-300">Round ${phase.round} of ${phase.rounds} · Work</p>`;
    const blockSeconds = phases => phases.reduce((sum, ph) => sum + ph.seconds, 0);
    const upNext = player.phase < player.phases.length - 1
      ? (resting ? `Next: round ${phase.round + 1} · ${fmtClock(player.phases[player.phase + 1].seconds)} work` : `Next: rest · ${fmtClock(player.phases[player.phase + 1].seconds)}`)
      : next ? `Next: ${esc(next.title)} · ${Math.round(blockSeconds(buildPhases(next, player.interval.pattern)) / 60)} min` : 'Last block — finish strong';
    el.innerHTML = `
      <div class="h-full overflow-y-auto">
        <div class="mx-auto flex min-h-full max-w-xl flex-col px-5 py-6">
          <div class="flex items-center justify-between gap-3">
            <div>
              <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Guided session · ${player.index + 1} of ${player.sections.length}</p>
              <p class="font-display text-lg font-bold text-white">${esc(player.workout.sport)} · ${esc(player.workout.level)}</p>
            </div>
            <button type="button" data-session="close" class="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:border-rose-400">End</button>
          </div>
          <div class="mt-4 flex gap-1" aria-hidden="true">
            ${player.sections.map((s, i) => `<span class="h-1.5 flex-1 rounded-full ${i < player.index ? 'bg-cyan-400' : i === player.index ? 'bg-cyan-300 sl-pulse' : 'bg-slate-700'}"></span>`).join('')}
          </div>
          <div class="relative mx-auto my-6 w-56 h-56">
            <svg viewBox="0 0 200 200" class="w-full h-full" aria-hidden="true">
              <circle cx="100" cy="100" r="92" fill="none" stroke="rgba(148,163,184,.15)" stroke-width="8"/>
              <circle id="sl-clock-arc" cx="100" cy="100" r="92" fill="none" style="stroke:${resting ? '#fbbf24' : 'rgb(var(--ac-400))'}" stroke-width="8" stroke-linecap="round" transform="rotate(-90 100 100)" stroke-dasharray="${c} ${c}" class="sl-clock-arc"/>
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span id="sl-clock" class="font-display text-6xl font-bold text-white tabular-nums" aria-live="off"></span>
              <span class="text-xs text-slate-400">${!player.running ? 'paused' : resting ? 'rest' : 'remaining'}</span>
            </div>
          </div>
          ${phaseLabel}
          <h2 class="font-display text-3xl font-bold text-white text-center">${esc(section.title)}</h2>
          ${section.note ? `<p class="mt-1 text-center text-sm text-slate-400">${esc(section.note)}</p>` : ''}
          <ul class="mt-5 space-y-2">
            ${(section.items || []).map(item => `
              <li class="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
                <p class="font-semibold text-white">${esc(item.name)}</p>
                ${item.detail ? `<p class="text-sm text-cyan-200">${esc(item.detail)}</p>` : ''}
                ${item.cue ? `<p class="text-xs text-slate-400 mt-0.5">${esc(item.cue)}</p>` : ''}
              </li>`).join('')}
          </ul>
          <div class="sl-controls sticky bottom-0 mt-auto pt-8 pb-2">
            <p class="mb-3 text-center text-xs text-slate-400">${upNext}</p>
            <label class="mb-3 flex items-center justify-center gap-2 text-xs text-slate-400">Intervals
              <select data-session-interval class="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100">
                ${Object.entries(INTERVAL_CHOICES).map(([key, label]) => {
                  const auto = key === 'auto' ? autoInterval(player.workout) : null;
                  const text = key === 'auto' ? `Auto (${auto ? `${fmtClock(auto[0])} / ${fmtClock(auto[1])}` : 'sets'})` : label;
                  return `<option value="${key}" ${player.interval.choice === key ? 'selected' : ''}>${text}</option>`;
                }).join('')}
              </select>
            </label>
            <div class="flex items-center justify-center gap-4">
            <button type="button" data-session="prev" ${player.index === 0 ? 'disabled' : ''} aria-label="Previous block" class="w-14 h-14 rounded-full border border-slate-700 bg-slate-900 text-xl text-slate-200 disabled:opacity-30">⏮</button>
            <button type="button" data-session="play" aria-label="${player.running ? 'Pause' : 'Resume'}" class="w-20 h-20 rounded-full bg-cyan-400 text-3xl font-bold text-slate-950">${player.running ? '❚❚' : '▶'}</button>
            <button type="button" data-session="next" aria-label="Next block" class="w-14 h-14 rounded-full border border-slate-700 bg-slate-900 text-xl text-slate-200">⏭</button>
            </div>
          </div>
        </div>
      </div>`;
    el.querySelectorAll('[data-session]').forEach(button => {
      button.onclick = () => {
        const action = button.getAttribute('data-session');
        if (action === 'close') return closeSession();
        if (action === 'play') return togglePlay();
        if (action === 'prev') loadSection(Math.max(0, player.index - 1));
        if (action === 'next') {
          if (player.index >= player.sections.length - 1) return finishSession();
          loadSection(player.index + 1);
        }
        paintSession();
      };
    });
    const intervalSelect = el.querySelector('[data-session-interval]');
    if (intervalSelect) intervalSelect.onchange = () => {
      try { localStorage.setItem(INTERVAL_KEY, intervalSelect.value); } catch (error) { /* private mode */ }
      player.interval = intervalFor(player.workout);
      loadSection(player.index);
      paintSession();
    };
    updateClock();
    const play = el.querySelector('[data-session="play"]');
    if (play) play.focus({ preventScroll: true });
  }

  function finishSession() {
    if (!player) return;
    clearInterval(player.timer);
    keepAwake(false);
    const el = document.getElementById('session-player');
    const minutes = Math.max(1, Math.round((Date.now() - player.startedAt) / 60000));
    const esc = player.ctx.esc;
    const st = player.ctx.state;
    const today = player.ctx.todayISO();
    if (!st.sessionsDone || typeof st.sessionsDone !== 'object' || Array.isArray(st.sessionsDone)) st.sessionsDone = {};
    st.sessionsDone[today] = num(st.sessionsDone[today]) + 1;
    player.ctx.save();
    player.ctx.track('session_finished');
    if (typeof player.ctx.onSessionFinished === 'function') player.ctx.onSessionFinished(player.workout);
    celebrate();
    if (el) {
      el.innerHTML = `
        <div class="flex h-full items-center justify-center px-6">
          <div class="max-w-sm text-center space-y-4">
            <div class="text-6xl" aria-hidden="true">🏆</div>
            <h2 class="font-display text-3xl font-bold text-white">Session complete</h2>
            <p class="text-slate-300">${esc(player.workout.sport)} · ${minutes} min. Log a glass of water and some protein to recover well.</p>
            <div class="flex flex-wrap justify-center gap-2">
              <button type="button" data-invite class="rounded-xl bg-[#25D366] px-5 py-3 text-sm font-bold text-slate-950">Challenge a friend</button>
              <button type="button" data-session-done class="rounded-xl bg-cyan-400 px-6 py-3 text-sm font-semibold text-slate-950">Done</button>
            </div>
          </div>
        </div>`;
      if (window.SportlabShare) window.SportlabShare.bind(el, { noPrice: !!player.ctx.inPlayApp, track: player.ctx.track }, player.workout.sport);
      const done = el.querySelector('[data-session-done]');
      done.onclick = closeSession;
      done.focus();
    }
  }

  function closeSession() {
    if (!player) return;
    clearInterval(player.timer);
    keepAwake(false);
    const last = player.lastFocus;
    const el = document.getElementById('session-player');
    if (el) el.remove();
    document.documentElement.classList.remove('sl-sheet-open');
    player = null;
    if (last && document.contains(last)) last.focus();
  }

  function bindSessions(ctx) {
    document.querySelectorAll('[data-start-session]').forEach(button => {
      button.onclick = () => {
        const workout = ctx.state.workouts.find(w => w.id === button.getAttribute('data-start-session'));
        startSession(ctx, workout);
      };
    });
  }

  /* ---------------- Achievements ---------------- */

  function achievements(ctx) {
    const { state } = ctx;
    const streak = ctx.streak();
    const diaryDays = Object.values(state.diary || {}).filter(list => Array.isArray(list) && list.length).length;
    const goal = waterGoal(state);
    const hydratedDays = Object.values(state.water || {}).filter(ml => num(ml) >= goal).length;
    const targets = ctx.targets();
    const proteinGoal = targets ? targets.protein : 150;
    const proteinDays = Object.values(state.diary || {}).filter(list => Array.isArray(list) && list.reduce((sum, e) => sum + num(e.per100g && e.per100g.protein) * num(e.grams) / 100, 0) >= proteinGoal).length;
    const remindersOn = !!(state.reminders && state.reminders.on);
    return [
      { icon: '🔥', title: 'First sweat', text: 'Save your first workout', done: state.workouts.length >= 1 },
      { icon: '⚡', title: 'Hat-trick', text: '3-day workout streak', done: streak >= 3 },
      { icon: '🏅', title: 'Week warrior', text: '7-day workout streak', done: streak >= 7 },
      { icon: '💪', title: 'Ten strong', text: 'Save 10 workouts', done: state.workouts.length >= 10 },
      { icon: '🥗', title: 'Food tracker', text: 'Log food on 3 days', done: diaryDays >= 3 },
      { icon: '🍗', title: 'Protein pro', text: `Hit ${Math.round(proteinGoal)} g protein in a day`, done: proteinDays >= 1 },
      { icon: '💧', title: 'Hydrated', text: 'Reach your water goal', done: hydratedDays >= 1 },
      { icon: '🌊', title: 'Water week', text: 'Reach your water goal on 7 days', done: hydratedDays >= 7 },
      { icon: '⚖️', title: 'Check-in', text: 'Log your weight 3 times', done: (state.weights || []).length >= 3 },
      { icon: '⏰', title: 'On schedule', text: 'Turn on reminders', done: remindersOn }
    ];
  }

  function renderAchievements(ctx) {
    const list = achievements(ctx);
    const earned = list.filter(a => a.done).length;
    return `
      <section class="sl-card rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-4" aria-labelledby="badges-title">
        <div class="flex items-end justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">Achievements</p>
            <h2 id="badges-title" class="font-display text-2xl font-bold text-white mt-1">${earned} of ${list.length} badges earned</h2>
            ${list.find(a => !a.done) ? `<p class="mt-1 text-sm text-slate-400">Next up: <span class="font-semibold text-white">${list.find(a => !a.done).icon} ${list.find(a => !a.done).title}</span> · ${list.find(a => !a.done).text}</p>` : '<p class="mt-1 text-sm text-cyan-300">Every badge earned. Legend.</p>'}
          </div>
        </div>
        <div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="h-full rounded-full bg-cyan-400 sl-bar" style="width:${(earned / list.length * 100).toFixed(1)}%"></div></div>
        <ul class="grid grid-cols-3 sm:grid-cols-5 gap-2">
          ${list.map(a => `
            <li class="sl-badge ${a.done ? 'sl-badge-on' : ''} rounded-2xl border ${a.done ? 'border-cyan-400/40 bg-cyan-400/5' : 'border-slate-800 bg-slate-950'} px-2 py-3 text-center">
              <span class="block text-2xl ${a.done ? '' : 'grayscale opacity-40'}" aria-hidden="true">${a.icon}</span>
              <span class="mt-1 block text-xs font-semibold ${a.done ? 'text-white' : 'text-slate-300'}">${a.title}</span>
              <span class="block text-[11px] leading-4 text-slate-400">${a.done ? 'Earned' : a.text}</span>
            </li>`).join('')}
        </ul>
      </section>`;
  }

  /* ---------------- Store badges ---------------- */

  function renderStoreBadges(ctx) {
    // Hidden until the apps are live in the stores: "coming soon" badges only add scrolling.
    if (ctx.inPlayApp || !ctx.storesLive) return '';
    const badge = (icon, small, big) => `
      <span class="sl-store inline-flex items-center gap-2.5 rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2">
        ${icon}
        <span class="leading-tight text-left"><span class="block text-[11px] uppercase tracking-wider text-slate-400">${small}</span><span class="block text-sm font-semibold text-white">${big}</span></span>
      </span>`;
    const play = '<svg class="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3.5v17l9-8.5z" style="fill:rgb(var(--ac-400))"/><path d="M4 3.5 16.5 10 13 12z" fill="#67e8f9"/><path d="M4 20.5 16.5 14 13 12z" fill="#0ea5e9"/><path d="m16.5 10 3.5 2-3.5 2-3.5-2z" fill="#a5f3fc"/></svg>';
    const apple = '<svg class="w-5 h-5 text-slate-100" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.9-.9-3.1-.8-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.2.8 1.1 1.7 2.3 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.2.9-1.3 1.3-2.5 1.3-2.6 0 0-2.4-.9-2.4-3.7zM14.2 5.6c.6-.8 1.1-1.8 1-2.9-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.8 1 .1 2.1-.5 2.7-1.3z"/></svg>';
    return `
      <div class="space-y-2">
        <p class="text-xs font-semibold uppercase tracking-wider text-slate-400">📱 Mobile apps coming soon</p>
        <div class="flex flex-wrap gap-2">
          ${badge(play, 'Coming soon on', 'Google Play')}
          ${badge(apple, 'Coming soon on the', 'App Store')}
        </div>
      </div>`;
  }

  window.SportlabWellness = {
    renderWater, bindWater, renderReminders, bindReminders, startScheduler,
    renderAchievements, renderStoreBadges, bindSessions, startSession, toast, celebrate, waterGoal
  };
})();
