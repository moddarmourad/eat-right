/* Sportlab friends: friend codes, invite links and a weekly leaderboard.
   Points are worked out on the server from a daily summary of the diary, water, workouts and guided sessions. */
(function () {
  'use strict';

  const PENDING_KEY = 'sportlab-pending-friend';
  const VIEWS = [
    { id: 'points', label: 'Points', value: r => r.points, unit: n => (n === 1 ? 'pt' : 'pts') },
    { id: 'workouts', label: 'Training', value: r => r.workouts, unit: n => (n === 1 ? 'session' : 'sessions') },
    { id: 'water', label: 'Water', value: r => r.waterDays, unit: n => (n === 1 ? 'day on goal' : 'days on goal') }
  ];

  let data = null;          // last leaderboard response
  let error = '';
  let loading = false;
  let lastSent = '';
  let lastFetch = 0;
  let view = 'points';
  let editing = false;
  let notice = '';
  let pendingBusy = false;

  // Remember an invite code from ?friend=CODE until the visitor is signed in.
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('friend') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length === 6) {
      localStorage.setItem(PENDING_KEY, code);
      params.delete('friend');
      const query = params.toString();
      history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
    }
  } catch (e) { /* storage may be unavailable */ }

  function pendingCode() {
    try { return localStorage.getItem(PENDING_KEY) || ''; } catch (e) { return ''; }
  }
  function clearPending() {
    try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* ignore */ }
  }

  function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

  function isoDaysBack(todayISO, back) {
    const d = new Date(`${todayISO}T12:00:00`);
    d.setDate(d.getDate() - back);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function summary(ctx) {
    const { state } = ctx;
    const today = ctx.todayISO();
    const goal = window.SportlabWellness && window.SportlabWellness.waterGoal ? window.SportlabWellness.waterGoal(state) : 2500;
    const days = [];
    for (let back = 0; back < 14; back += 1) {
      const day = isoDaysBack(today, back);
      const entry = {
        day,
        food_entries: Array.isArray(state.diary && state.diary[day]) ? state.diary[day].length : 0,
        water_ml: num(state.water && state.water[day]),
        water_goal: goal,
        workouts: (state.workouts || []).filter(w => w && w.date === day).length,
        sessions: num(state.sessionsDone && state.sessionsDone[day])
      };
      if (entry.food_entries || entry.water_ml || entry.workouts || entry.sessions || back === 0) days.push(entry);
    }
    return { day: today, days };
  }

  async function call(ctx, body) {
    const response = await fetch('/api/friends', {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify({ day: ctx.todayISO(), platform: ctx.inPlayApp ? 'play' : 'web', ...body }) : undefined,
      cache: 'no-store'
    });
    let result = {};
    try { result = await response.json(); } catch (e) { /* empty body */ }
    if (!response.ok) throw new Error(result.error || 'Friends are unavailable right now.');
    return result;
  }

  async function refresh(ctx, force) {
    if (loading) return;
    const payload = summary(ctx);
    const key = JSON.stringify(payload);
    if (force !== true && data && key === lastSent && Date.now() - lastFetch < 60000) return;
    loading = true;
    paint(ctx);
    try {
      data = await call(ctx, { action: 'sync', ...payload });
      lastSent = key;
      lastFetch = Date.now();
      error = '';
      if (!force) ctx.track('leaderboard_viewed');
    } catch (e) {
      error = e.message;
    } finally {
      loading = false;
      paint(ctx);
    }
  }

  async function act(ctx, body, okMessage) {
    try {
      const result = await call(ctx, body);
      data = result;
      lastFetch = Date.now();
      error = '';
      notice = typeof okMessage === 'function' ? okMessage(result) : okMessage || '';
    } catch (e) {
      notice = '';
      error = e.message;
    }
    paint(ctx);
  }

  async function acceptPending(ctx) {
    const code = pendingCode();
    if (!code || pendingBusy || !ctx.user) return;
    pendingBusy = true;
    try {
      const result = await call(ctx, { action: 'add', code });
      data = result;
      lastFetch = Date.now();
      notice = `You and ${result.added} are now friends. Let the challenge begin!`;
      if (window.SportlabWellness) window.SportlabWellness.celebrate();
    } catch (e) {
      error = e.message;
    } finally {
      clearPending();
      pendingBusy = false;
      if (ctx.state.activeTab !== 'progress') { ctx.state.activeTab = 'progress'; ctx.save(); ctx.render(); }
      else paint(ctx);
    }
  }

  function render(ctx) {
    return `<section id="friends-card" class="sl-friends rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4" aria-labelledby="friends-title">${inner(ctx)}</section>`;
  }

  function weekLabel(board) {
    if (!board || !board.start || !board.end) return 'This week';
    const fmt = d => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${fmt(board.start)} – ${fmt(board.end)}`;
  }

  function daysLeft(board, todayISO) {
    const end = new Date(`${board.end}T12:00:00`);
    const now = new Date(`${todayISO}T12:00:00`);
    return Math.max(0, Math.round((end - now) / 86400000));
  }

  function inner(ctx) {
    const esc = ctx.esc;
    const head = `
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="friends-title" class="text-lg font-bold text-white">Friends leaderboard</h2>
          <p class="text-xs text-slate-400">${data ? `This week · ${esc(weekLabel(data.board))} · ${daysLeft(data.board, ctx.todayISO())} days left` : 'A new challenge every Monday. Earn points for healthy days.'}</p>
        </div>
        ${data ? `<button type="button" data-friends-refresh class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-cyan-400 hover:text-white" ${loading ? 'disabled' : ''}>${loading ? 'Updating…' : '↻ Update'}</button>` : ''}
      </div>`;

    if (ctx.accountChecking) {
      return `${head}<div class="h-24 rounded-xl bg-slate-950 animate-pulse" aria-label="Loading"></div>`;
    }

    if (!ctx.user) {
      const code = pendingCode();
      return `${head}
        <div class="rounded-xl border border-cyan-400/30 bg-cyan-400/5 p-4 space-y-3">
          <p class="text-sm text-slate-200">${code
            ? `A friend invited you (code <span class="font-mono font-bold text-cyan-300">${esc(code)}</span>). Sign in and you'll be added to each other's leaderboard.`
            : 'Challenge your friends: sign in, share your friend code, and see who wins the week.'}</p>
          <button type="button" data-friends-signin class="sl-btn rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300">Sign in to compete</button>
        </div>
        ${howPoints()}`;
    }

    if (!data) {
      return `${head}
        ${error ? `<p class="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">${esc(error)}</p>
          <button type="button" data-friends-refresh class="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-white">Try again</button>`
          : '<div class="h-24 rounded-xl bg-slate-950 animate-pulse" aria-label="Loading the leaderboard"></div>'}`;
    }

    const me = data.me;
    const rows = data.board.rows;
    const current = VIEWS.find(v => v.id === view) || VIEWS[0];
    const sorted = rows.slice().sort((a, b) => current.value(b) - current.value(a) || b.points - a.points);
    const top = Math.max(1, ...sorted.map(current.value));
    const leaderValue = current.value(sorted[0]);
    const alone = rows.length === 1;

    const list = sorted.map((row, i) => {
      const value = current.value(row);
      const rank = i === 0 || value !== current.value(sorted[i - 1]) ? i + 1 : null;
      const lead = value > 0 && value === leaderValue;
      return `
        <li class="sl-friend-row flex items-center gap-3 rounded-xl px-3 py-2.5 ${row.me ? 'bg-cyan-400/10 border border-cyan-400/40' : 'bg-slate-950 border border-slate-800'}">
          <span class="w-6 text-center text-sm font-bold tabular-nums ${lead ? 'text-amber-300' : 'text-slate-500'}">${lead ? '👑' : rank || ''}</span>
          <span class="text-2xl leading-none" aria-hidden="true">${esc(row.emoji)}</span>
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <span class="truncate text-sm font-semibold text-white">${esc(row.name)}${row.me ? ' <span class="text-xs font-normal text-cyan-300">(you)</span>' : ''}</span>
              <span class="shrink-0 text-sm font-bold tabular-nums text-white">${value} <span class="text-xs font-normal text-slate-400">${current.unit(value)}</span></span>
            </div>
            <div class="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden"><div class="h-full rounded-full ${row.me ? 'bg-cyan-400' : 'bg-slate-500'}" style="width:${Math.round((value / top) * 100)}%"></div></div>
            <div class="mt-1 text-[11px] text-slate-500 tabular-nums">${row.activeDays} active ${row.activeDays === 1 ? 'day' : 'days'} · +${row.today} today</div>
          </div>
          ${row.me ? '' : `<button type="button" data-friend-remove="${esc(row.code)}" data-friend-name="${esc(row.name)}" aria-label="Remove ${esc(row.name)}" class="w-8 h-8 shrink-0 rounded-lg text-slate-500 hover:bg-slate-800 hover:text-rose-300">✕</button>`}
        </li>`;
    }).join('');

    const link = `${window.location.origin}/?friend=${encodeURIComponent(me.code)}`;
    return `${head}
      ${notice ? `<p class="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200" role="status">${esc(notice)}</p>` : ''}
      ${error ? `<p class="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">${esc(error)}</p>` : ''}
      <div class="flex gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs" role="tablist" aria-label="Leaderboard">
        ${VIEWS.map(v => `<button type="button" role="tab" aria-selected="${v.id === view}" data-friends-view="${v.id}" class="flex-1 rounded-lg px-2 py-1.5 font-semibold ${v.id === view ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'}">${v.label}</button>`).join('')}
      </div>
      <ol class="space-y-2">${list}</ol>
      ${alone ? '<p class="text-sm text-slate-400">It\'s just you so far. Share your code below and race your friends this week.</p>' : ''}
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div class="text-xs text-slate-400">Your friend code</div>
          <div class="flex items-center gap-2">
            <span class="font-mono text-2xl font-bold tracking-[0.2em] text-cyan-300" data-friend-code>${esc(me.code)}</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" data-friends-share="${esc(link)}" class="sl-btn rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300">Invite friends</button>
            <button type="button" data-friends-copy="${esc(me.code)}" class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-cyan-400">Copy code</button>
          </div>
        </div>
        <form id="friend-add-form" class="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2" autocomplete="off">
          <label for="friend-code-input" class="block text-xs text-slate-400">Add a friend by code</label>
          <div class="flex gap-2">
            <input id="friend-code-input" name="code" maxlength="6" required placeholder="ABC234" autocapitalize="characters" spellcheck="false" class="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm uppercase tracking-widest text-white placeholder-slate-600 outline-none focus:border-cyan-400">
            <button type="submit" class="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">Add</button>
          </div>
        </form>
      </div>
      ${editing ? `
        <form id="friend-profile-form" class="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
          <label class="block text-xs text-slate-400">Name your friends see
            <input name="name" value="${esc(me.name)}" minlength="2" maxlength="24" required class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400">
          </label>
          <fieldset>
            <legend class="text-xs text-slate-400">Your icon</legend>
            <div class="mt-1 flex flex-wrap gap-1.5">
              ${data.emojis.map(e => `<label class="cursor-pointer"><input type="radio" name="emoji" value="${esc(e)}" class="peer sr-only" ${e === me.emoji ? 'checked' : ''}><span class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-lg peer-checked:border-cyan-400 peer-checked:bg-cyan-400/15 peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400">${e}</span></label>`).join('')}
            </div>
          </fieldset>
          <div class="flex gap-2">
            <button type="submit" class="sl-btn rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950">Save</button>
            <button type="button" data-friends-edit="off" class="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200">Cancel</button>
          </div>
        </form>` : `<p class="text-xs text-slate-400">You appear as <span class="font-semibold text-white">${esc(me.emoji)} ${esc(me.name)}</span>. <button type="button" data-friends-edit="on" class="font-semibold text-cyan-300 underline-offset-2 hover:underline">Change</button></p>`}
      ${howPoints()}`;
  }

  function howPoints() {
    return `
      <details class="text-xs text-slate-400">
        <summary class="cursor-pointer font-semibold text-slate-300">How points work</summary>
        <ul class="mt-2 space-y-1 pl-1">
          <li>🍽️ Log food: 10 pts, or 20 pts for 3+ foods in a day</li>
          <li>💧 Water: up to 20 pts a day when you reach your goal</li>
          <li>🏋️ Save a workout: 20 pts a day</li>
          <li>▶️ Finish a guided session: 30 pts each (up to 2 a day)</li>
        </ul>
        <p class="mt-2">Up to 120 points a day. The week resets every Monday. Only your name, icon and points are shared, never your email or food details.</p>
      </details>`;
  }

  function paint(ctx) {
    const card = document.getElementById('friends-card');
    if (!card) return;
    const focused = document.activeElement && card.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = focused && (focused.id || focused.getAttribute('data-friends-view') || focused.getAttribute('data-friends-refresh') !== null && 'refresh');
    const typed = focused && focused.id === 'friend-code-input' ? focused.value : null;
    card.innerHTML = inner(ctx);
    wire(ctx, card);
    if (focusKey) {
      const again = card.querySelector(`#${CSS.escape(String(focusKey))}`) || card.querySelector(`[data-friends-view="${focusKey}"]`) || (focusKey === 'refresh' && card.querySelector('[data-friends-refresh]'));
      if (again) {
        again.focus({ preventScroll: true });
        if (typed !== null && again.id === 'friend-code-input') again.value = typed;
      }
    }
  }

  function toast(message) {
    if (window.SportlabWellness && window.SportlabWellness.toast) window.SportlabWellness.toast(message);
  }

  function wire(ctx, card) {
    card.querySelectorAll('[data-friends-signin]').forEach(b => { b.onclick = () => ctx.openAccount(); });
    card.querySelectorAll('[data-friends-refresh]').forEach(b => { b.onclick = () => { notice = ''; refresh(ctx, true); }; });
    card.querySelectorAll('[data-friends-view]').forEach(b => {
      b.onclick = () => { view = b.getAttribute('data-friends-view'); paint(ctx); };
    });
    card.querySelectorAll('[data-friends-edit]').forEach(b => {
      b.onclick = () => {
        editing = b.getAttribute('data-friends-edit') === 'on';
        paint(ctx);
        const input = card.querySelector('#friend-profile-form input[name="name"]');
        if (input) input.focus();
      };
    });
    card.querySelectorAll('[data-friends-copy]').forEach(b => {
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(b.getAttribute('data-friends-copy')); toast('Friend code copied'); }
        catch (e) { toast('Copy failed: select the code and copy it'); }
      };
    });
    card.querySelectorAll('[data-friends-share]').forEach(b => {
      b.onclick = async () => {
        const url = b.getAttribute('data-friends-share');
        const text = `Join me on Sportlab and let's see who wins this week's challenge. My friend code is ${data.me.code}.`;
        if (navigator.share) {
          try { await navigator.share({ title: 'Sportlab challenge', text, url }); return; }
          catch (e) { if (e && e.name === 'AbortError') return; }
        }
        try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite link copied: paste it to a friend'); }
        catch (e) { toast(url); }
      };
    });
    card.querySelectorAll('[data-friend-remove]').forEach(b => {
      b.onclick = () => {
        const name = b.getAttribute('data-friend-name');
        if (!window.confirm(`Remove ${name} from your friends? You'll also leave their leaderboard.`)) return;
        act(ctx, { action: 'remove', code: b.getAttribute('data-friend-remove') }, `${name} was removed.`);
      };
    });
    const addForm = card.querySelector('#friend-add-form');
    if (addForm) {
      addForm.onsubmit = event => {
        event.preventDefault();
        const code = String(new FormData(addForm).get('code') || '').trim();
        act(ctx, { action: 'add', code }, result => {
          if (window.SportlabWellness) window.SportlabWellness.celebrate();
          return `You and ${result.added} are now friends.`;
        });
      };
    }
    const profileForm = card.querySelector('#friend-profile-form');
    if (profileForm) {
      profileForm.onsubmit = event => {
        event.preventDefault();
        const form = new FormData(profileForm);
        editing = false;
        act(ctx, { action: 'profile', name: form.get('name'), emoji: form.get('emoji') }, 'Saved.');
      };
    }
  }

  function bind(ctx) {
    if (ctx.user && pendingCode()) acceptPending(ctx);
    const card = document.getElementById('friends-card');
    if (!card) return;
    wire(ctx, card);
    if (ctx.user && !ctx.accountChecking) refresh(ctx, data ? 'quiet' : false);
    else if (!ctx.user) { data = null; lastSent = ''; }
  }

  function hasPendingInvite() { return !!pendingCode(); }

  window.SportlabFriends = { render, bind, hasPendingInvite };
})();
