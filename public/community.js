/* Sportlab community: pick a sport, join groups, chat with text and photos, and schedule training sessions. */
(function () {
  'use strict';

  const ICONS = { Boxing: '🥊', 'Muay Thai': '🦵', MMA: '🤜', BJJ: '🥋', Wrestling: '🤼', CrossFit: '🏋️', Hyrox: '🏃', Weightlifting: '🏋️', HIIT: '⚡' };
  const SPORTS = Object.keys(ICONS);
  const S = {
    view: 'home', sport: '', home: null, homeKey: '', group: null, groupId: '', tab: 'chat',
    loading: false, error: '', notice: '', busy: false, draft: '', photo: '', userKey: null,
    creating: false, scheduling: false, poll: 0, pushOn: null, copied: false
  };
  let ctx = null;

  // A shared link like ?group=<id> opens that group.
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('group') || '';
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      S.view = 'group';
      S.groupId = id;
      if (params.get('gtab') === 'sessions') S.tab = 'sessions';
      params.delete('group');
      params.delete('gtab');
      const query = params.toString();
      history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
    }
  } catch (e) { /* ignore */ }

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = sport => ICONS[sport] || '🏅';
  const initial = name => esc((String(name || '?').trim()[0] || '?').toUpperCase());

  function ago(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'now';
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  function when(iso) {
    const d = new Date(iso);
    const today = new Date();
    const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === today.toDateString()) return `Today · ${time}`;
    if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow · ${time}`;
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`;
  }

  async function api(method, body, query) {
    const response = await fetch(`/api/community${query || ''}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
    let data = {};
    try { data = await response.json(); } catch (e) { data = {}; }
    if (!response.ok) {
      const error = new Error(data.error || 'Something went wrong. Try again.');
      error.status = response.status;
      error.needContact = !!data.needContact;
      throw error;
    }
    return data;
  }

  // ---------- loading ----------
  async function loadHome() {
    const key = S.sport;
    S.loading = true; S.error = '';
    paint();
    try {
      S.home = await api('GET', null, `?view=home${key ? `&sport=${encodeURIComponent(key)}` : ''}`);
      S.homeKey = key;
    } catch (e) { S.error = e.message; }
    S.loading = false;
    paint();
  }

  async function loadGroup(quiet) {
    if (!S.groupId) return;
    if (!quiet) { S.loading = true; S.error = ''; paint(); }
    try {
      const data = await api('GET', null, `?view=group&id=${encodeURIComponent(S.groupId)}`);
      const before = S.group && S.group.posts ? S.group.posts.map(p => p.id).join() : '';
      const sessionsBefore = S.group && S.group.sessions ? JSON.stringify(S.group.sessions) : '';
      S.group = data;
      if (quiet) {
        const after = data.posts ? data.posts.map(p => p.id).join() : '';
        if (after !== before) paintPosts(true);
        if (JSON.stringify(data.sessions || []) !== sessionsBefore && S.tab === 'sessions' && !S.scheduling) paint();
        return;
      }
    } catch (e) {
      if (quiet) return;
      S.error = e.status === 401 ? '' : e.message;
      if (e.status === 401) S.group = { needsSignIn: true };
      else if (e.status !== 404) S.group = {};
      if (e.status === 404) { S.view = 'home'; S.notice = e.message; }
    }
    S.loading = false;
    paint();
    scrollChatToEnd();
    if (S.group && S.group.member) void checkPush();
  }

  function startPolling() {
    clearInterval(S.poll);
    S.poll = setInterval(() => {
      const box = document.getElementById('sl-community');
      if (!box) { clearInterval(S.poll); return; }
      if (document.hidden || S.view !== 'group' || !S.group || !S.group.member || S.busy) return;
      void loadGroup(true);
    }, 12000);
  }

  // ---------- views ----------
  function sportChips() {
    const chip = (value, label) => `<button type="button" data-c-sport="${esc(value)}" aria-pressed="${S.sport === value}"
      class="shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${S.sport === value ? 'border-cyan-300 bg-cyan-400 text-slate-950' : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'}">${label}</button>`;
    return `<div class="sl-rail -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Pick a sport">
      ${chip('', 'All sports')}${SPORTS.map(s => chip(s, `${icon(s)} ${esc(s)}`)).join('')}</div>`;
  }

  function groupCard(g, joined) {
    return `<button type="button" data-c-open="${esc(g.id)}" class="flex w-full items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition-colors hover:border-cyan-400/50">
      <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-2xl" aria-hidden="true">${icon(g.sport)}</span>
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5"><span class="truncate font-semibold text-white" dir="auto">${esc(g.name)}</span>${g.official ? '<span class="shrink-0 rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-cyan-300">Official</span>' : ''}</span>
        <span class="mt-0.5 block truncate text-xs text-slate-400">${esc(g.sport)}${g.city ? ` · ${esc(g.city)}` : ''} · ${g.members} member${g.members === 1 ? '' : 's'}</span>
      </span>
      ${joined ? '<span class="shrink-0 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">Joined</span>' : '<span class="shrink-0 rounded-full border border-cyan-400/40 px-2.5 py-1 text-xs font-semibold text-cyan-300">View</span>'}
    </button>`;
  }

  function homeView() {
    const h = S.home;
    const signedIn = h ? h.signedIn : !!(ctx && ctx.user);
    const mine = h && h.myGroups ? h.myGroups.filter(g => !S.sport || g.sport === S.sport) : [];
    const groups = h && h.groups ? h.groups.filter(g => !g.joined) : [];
    return `
      <div class="rounded-3xl border border-cyan-400/20 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-slate-950 p-5">
        <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">Community</p>
        <h2 class="mt-1 font-display text-2xl font-bold text-white">Train together</h2>
        <p class="mt-1 text-sm leading-6 text-slate-300">Pick your sport, join a group, share photos and plan training sessions with people near you.</p>
        <div class="mt-4 flex flex-wrap gap-2">
          ${signedIn
            ? '<button type="button" data-c-create class="rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300">＋ Create a group</button>'
            : '<button type="button" data-c-signin class="rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300">Sign in to join groups</button>'}
        </div>
      </div>
      <div class="mt-5">${sportChips()}</div>
      ${S.notice ? `<p class="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-300" role="status">${esc(S.notice)}</p>` : ''}
      ${S.error ? `<p class="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200" role="alert">${esc(S.error)}</p>` : ''}
      ${mine.length ? `<h3 class="mt-6 text-sm font-semibold uppercase tracking-wider text-slate-400">Your groups</h3>
        <div class="mt-2 space-y-2">${mine.map(g => groupCard(g, true)).join('')}</div>` : ''}
      <h3 class="mt-6 text-sm font-semibold uppercase tracking-wider text-slate-400">${S.sport ? `${esc(S.sport)} groups` : 'Groups to join'}</h3>
      <div class="mt-2 space-y-2">
        ${!h && S.loading ? '<p class="p-4 text-center text-sm text-slate-400">Loading groups…</p>' : ''}
        ${h && !groups.length ? `<p class="rounded-2xl border border-dashed border-slate-700 p-5 text-center text-sm text-slate-400">${mine.length ? 'You have joined every group here.' : 'No groups yet.'} ${signedIn ? 'Create one and invite your training partners.' : ''}</p>` : ''}
        ${groups.map(g => groupCard(g, false)).join('')}
      </div>`;
  }

  function createView() {
    const field = 'mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none';
    return `
      <button type="button" data-c-back class="text-sm font-semibold text-slate-400 hover:text-white">← Back</button>
      <form id="slc-create" class="mt-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5" novalidate>
        <h2 class="font-display text-xl font-bold text-white">Create a group</h2>
        <label class="mt-4 block text-sm font-semibold text-slate-200">Sport
          <select name="sport" class="${field}" required>${SPORTS.map(s => `<option ${s === (S.sport || 'Boxing') ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
        <label class="mt-4 block text-sm font-semibold text-slate-200">Group name
          <input name="name" maxlength="60" required class="${field}" placeholder="Dubai Marina morning boxing" dir="auto"></label>
        <label class="mt-4 block text-sm font-semibold text-slate-200">City or area <span class="font-normal text-slate-500">(optional)</span>
          <input name="city" maxlength="40" class="${field}" placeholder="Dubai" dir="auto"></label>
        <label class="mt-4 block text-sm font-semibold text-slate-200">About <span class="font-normal text-slate-500">(optional)</span>
          <textarea name="description" maxlength="300" rows="3" class="${field}" placeholder="Who is it for, level, usual training days" dir="auto"></textarea></label>
        ${S.error ? `<p class="mt-3 text-sm text-rose-300" role="alert">${esc(S.error)}</p>` : ''}
        <button type="submit" ${S.busy ? 'disabled' : ''} class="mt-5 w-full rounded-2xl bg-cyan-400 px-5 py-3.5 font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">${S.busy ? 'Creating…' : 'Create group'}</button>
        <p class="mt-3 text-center text-xs text-slate-500">Be respectful. Posts that get reported are hidden and checked.</p>
      </form>`;
  }

  function postHtml(p) {
    return `<article class="flex gap-2.5 ${p.mine ? 'flex-row-reverse' : ''}" data-post="${esc(p.id)}">
      <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${p.team ? 'bg-cyan-400 text-slate-950' : p.mine ? 'bg-cyan-400/20 text-cyan-200' : 'bg-slate-800 text-slate-200'} text-sm font-bold" aria-hidden="true">${p.team ? '★' : initial(p.name)}</span>
      <div class="min-w-0 max-w-[80%]">
        <p class="text-[11px] text-slate-500 ${p.mine ? 'text-right' : ''}"><span class="font-semibold ${p.team ? 'text-cyan-300' : 'text-slate-300'}">${p.mine ? 'You' : esc(p.name)}</span>${p.team ? ' <span class="rounded bg-cyan-400/15 px-1 py-px text-[10px] font-bold uppercase text-cyan-300">Official</span>' : ''} · ${esc(ago(p.at))}</p>
        <div class="mt-1 overflow-hidden rounded-2xl ${p.mine ? 'rounded-tr-md bg-cyan-400/15 border border-cyan-400/25' : 'rounded-tl-md bg-slate-800/80 border border-slate-700/60'}">
          ${p.photo ? `<a href="${esc(p.photo)}" target="_blank" rel="noopener"><img src="${esc(p.photo)}" alt="Photo from ${esc(p.mine ? 'you' : p.name)}" loading="lazy" class="block max-h-80 w-full object-cover"></a>` : ''}
          ${p.text ? `<p class="whitespace-pre-wrap break-words px-3.5 py-2.5 text-[15px] leading-6 text-slate-100" dir="auto">${esc(p.text)}</p>` : ''}
        </div>
        <div class="mt-1 ${p.mine ? 'text-right' : ''}">
          ${p.mine ? `<button type="button" data-c-delpost="${esc(p.id)}" class="text-[11px] text-slate-500 hover:text-rose-300">Delete</button>`
                   : p.team ? '' : `<button type="button" data-c-report="${esc(p.id)}" class="text-[11px] text-slate-500 hover:text-amber-300">Report</button>`}
        </div>
      </div>
    </article>`;
  }

  function postsInner() {
    const posts = (S.group && S.group.posts) || [];
    if (!posts.length) return '<p class="py-10 text-center text-sm text-slate-400">No messages yet. Say hi 👋 and share when you train next.</p>';
    return posts.map(postHtml).join('');
  }

  function lockNote() {
    const g = S.group || {};
    if (g.muted) return 'Sportlab has muted your account in groups. You can still read messages and join sessions.';
    const mode = g.group && g.group.postMode;
    if (mode === 'admins') return 'Only the Sportlab team posts in this group. You will get a pop-up for new announcements.';
    if (mode === 'closed') return 'This group is closed for new messages.';
    return '';
  }

  function chatView() {
    const locked = lockNote();
    if (locked) {
      return `
      <div id="slc-posts" class="max-h-[55vh] min-h-[240px] space-y-4 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5" aria-live="polite">${postsInner()}</div>
      <p class="mt-3 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-center text-sm text-slate-400" role="note">🔒 ${esc(locked)}</p>`;
    }
    return `
      <div id="slc-posts" class="max-h-[55vh] min-h-[240px] space-y-4 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5" aria-live="polite">${postsInner()}</div>
      <form id="slc-compose" class="mt-3 rounded-2xl border border-slate-800 bg-slate-900 p-2.5" novalidate>
        ${S.photo ? `<div class="relative mb-2 inline-block"><img src="${esc(S.photo)}" alt="Photo to send" class="h-24 rounded-xl object-cover"><button type="button" data-c-unphoto class="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-sm text-white" aria-label="Remove photo">✕</button></div>` : ''}
        <div class="flex items-end gap-2">
          <label class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-700 text-xl hover:border-cyan-400" title="Add a photo">
            <span aria-hidden="true">📷</span><span class="sr-only">Add a photo</span>
            <input type="file" accept="image/*" data-c-photo class="sr-only">
          </label>
          <textarea name="text" rows="1" maxlength="1000" placeholder="Message the group" dir="auto" class="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none">${esc(S.draft)}</textarea>
          <button type="submit" ${S.busy ? 'disabled' : ''} class="h-11 shrink-0 rounded-xl bg-cyan-400 px-4 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">${S.busy ? '…' : 'Send'}</button>
        </div>
        ${S.error ? `<p class="mt-2 px-1 text-sm text-rose-300" role="alert">${esc(S.error)}</p>` : ''}
      </form>`;
  }

  function sessionCard(s) {
    return `<article class="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wider text-cyan-300">${esc(when(s.startsAt))}</p>
          <h4 class="mt-1 font-semibold text-white" dir="auto">${esc(s.title)}</h4>
          ${s.place ? `<p class="mt-1 text-sm text-slate-300" dir="auto">📍 ${esc(s.place)}</p>` : ''}
          ${s.notes ? `<p class="mt-1 text-sm text-slate-400" dir="auto">${esc(s.notes)}</p>` : ''}
          <p class="mt-2 text-xs text-slate-500">Hosted by ${s.mine ? 'you' : esc(s.host)} · ${s.going} going${s.people.length ? `: ${s.people.map(esc).join(', ')}${s.going > s.people.length ? '…' : ''}` : ''}</p>
        </div>
      </div>
      <div class="mt-3 flex gap-2">
        <button type="button" data-c-rsvp="${esc(s.id)}" data-going="${s.imGoing ? '0' : '1'}" class="flex-1 rounded-xl px-4 py-2.5 text-sm font-bold ${s.imGoing ? 'border border-emerald-400/50 bg-emerald-400/10 text-emerald-300' : 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'}">${s.imGoing ? '✓ Going' : "I'm going"}</button>
        <button type="button" data-c-sharesession="${esc(s.id)}" class="rounded-xl border border-slate-700 px-3 py-2.5 text-sm text-slate-300 hover:border-[#25D366]" aria-label="Share this session">Share</button>
        ${s.mine ? `<button type="button" data-c-delsession="${esc(s.id)}" class="rounded-xl border border-slate-700 px-3 py-2.5 text-sm text-slate-400 hover:text-rose-300">Cancel</button>` : ''}
      </div>
    </article>`;
  }

  function sessionsView() {
    const sessions = (S.group && S.group.sessions) || [];
    const field = 'mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none';
    const soon = new Date(Date.now() + 86400000);
    soon.setMinutes(0, 0, 0);
    const local = new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return `
      ${lockNote() ? '' : S.scheduling ? `<form id="slc-session" class="rounded-2xl border border-cyan-400/30 bg-slate-900 p-4" novalidate>
          <h4 class="font-semibold text-white">Schedule a training session</h4>
          <label class="mt-3 block text-sm font-semibold text-slate-200">What
            <input name="title" maxlength="80" required class="${field}" placeholder="Sparring + pads, all levels" dir="auto"></label>
          <label class="mt-3 block text-sm font-semibold text-slate-200">When
            <input name="startsAt" type="datetime-local" required value="${local}" class="${field}"></label>
          <label class="mt-3 block text-sm font-semibold text-slate-200">Where
            <input name="place" maxlength="120" class="${field}" placeholder="Gym name or park, area" dir="auto"></label>
          <label class="mt-3 block text-sm font-semibold text-slate-200">Notes <span class="font-normal text-slate-500">(optional)</span>
            <input name="notes" maxlength="300" class="${field}" placeholder="Bring gloves and water" dir="auto"></label>
          ${S.error ? `<p class="mt-3 text-sm text-rose-300" role="alert">${esc(S.error)}</p>` : ''}
          <div class="mt-4 flex gap-2">
            <button type="submit" ${S.busy ? 'disabled' : ''} class="flex-1 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">${S.busy ? 'Saving…' : 'Schedule session'}</button>
            <button type="button" data-c-noschedule class="rounded-xl border border-slate-700 px-4 py-3 text-sm text-slate-300">Cancel</button>
          </div>
        </form>`
        : '<button type="button" data-c-schedule class="w-full rounded-2xl border border-dashed border-cyan-400/50 px-4 py-3.5 text-sm font-bold text-cyan-300 hover:bg-cyan-400/10">＋ Schedule a training session</button>'}
      <div class="mt-4 space-y-3">
        ${sessions.length ? sessions.map(sessionCard).join('') : '<p class="py-6 text-center text-sm text-slate-400">No sessions planned yet. Schedule one and the group can join you.</p>'}
      </div>`;
  }

  const groupLink = g => `https://getsportlab.com/?group=${encodeURIComponent(g.id)}`;

  function inviteBox(g) {
    return `<div class="mt-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <p class="text-sm font-semibold text-white">Invite link</p>
      <p class="mt-0.5 text-xs text-slate-400">Anyone with this link can open the group and join.</p>
      <div class="mt-2.5 flex items-center gap-2">
        <input readonly value="${esc(groupLink(g))}" aria-label="Group invite link" class="min-w-0 flex-1 truncate rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-200" data-c-linkfield>
        <button type="button" data-c-copy class="shrink-0 rounded-xl border border-slate-600 px-3.5 py-2.5 text-sm font-semibold text-white hover:border-cyan-400">${S.copied ? '✓ Copied' : 'Copy'}</button>
      </div>
    </div>`;
  }

  function pushBanner() {
    if (S.pushOn !== false) return '';
    return `<div class="mt-3 flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3.5">
      <span class="text-2xl" aria-hidden="true">🔔</span>
      <p class="min-w-0 flex-1 text-sm text-amber-100">Get a pop-up when someone schedules a session, 1 hour before you train, and for new messages.</p>
      <button type="button" data-c-push class="shrink-0 rounded-xl bg-amber-300 px-3.5 py-2.5 text-sm font-bold text-slate-950">Turn on</button>
    </div>`;
  }

  async function checkPush() {
    let on = false;
    try {
      if ('Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        on = !!(reg && reg.pushManager && await reg.pushManager.getSubscription());
      }
    } catch (e) { on = false; }
    if (on !== S.pushOn) { S.pushOn = on; if (S.view === 'group') paint(); }
  }

  function groupView() {
    const back = '<button type="button" data-c-back class="text-sm font-semibold text-slate-400 hover:text-white">← All groups</button>';
    const data = S.group;
    if (!data || (S.loading && !data.group)) return `${back}<p class="p-8 text-center text-sm text-slate-400">Loading group…</p>`;
    if (data.needsSignIn) {
      return `${back}<div class="mt-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-center">
        <p class="text-3xl" aria-hidden="true">👥</p>
        <h2 class="mt-2 font-display text-xl font-bold text-white">Sign in to join this group</h2>
        <p class="mt-1 text-sm text-slate-400">It's free. Chat, share photos and train together.</p>
        <button type="button" data-c-signin class="mt-4 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950">Sign in</button></div>`;
    }
    if (!data.group) return `${back}${S.error ? `<p class="mt-4 text-sm text-rose-300">${esc(S.error)}</p>` : ''}`;
    const g = data.group;
    const tabBtn = (id, label) => `<button type="button" data-c-tab="${id}" aria-pressed="${S.tab === id}" class="flex-1 rounded-xl px-3 py-2 text-sm font-semibold ${S.tab === id ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'}">${label}</button>`;
    return `${back}
      <div class="mt-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
        <div class="flex items-start gap-3">
          <span class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-3xl" aria-hidden="true">${icon(g.sport)}</span>
          <div class="min-w-0 flex-1">
            <h2 class="font-display text-xl font-bold leading-tight text-white" dir="auto">${esc(g.name)}</h2>
            <p class="mt-1 text-xs text-slate-400">${esc(g.sport)}${g.city ? ` · ${esc(g.city)}` : ''} · ${g.members} member${g.members === 1 ? '' : 's'}</p>
          </div>
        </div>
        ${g.description ? `<p class="mt-3 text-sm leading-6 text-slate-300" dir="auto">${esc(g.description)}</p>` : ''}
        <div class="mt-4 flex flex-wrap gap-2">
          ${data.member
            ? `<button type="button" data-c-invite class="flex-1 rounded-xl bg-[#25D366] px-4 py-2.5 text-sm font-bold text-slate-950">Invite friends</button>
               <button type="button" data-c-leave class="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:text-white">Leave</button>
               ${data.canDelete ? '<button type="button" data-c-delgroup class="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-400 hover:text-rose-300">Delete group</button>' : ''}`
            : `<button type="button" data-c-join ${S.busy ? 'disabled' : ''} class="flex-1 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">${S.busy ? 'Joining…' : 'Join group'}</button>`}
        </div>
        ${!data.member ? `<p class="mt-3 text-xs text-slate-400">${data.upcoming ? `${data.upcoming} training session${data.upcoming === 1 ? '' : 's'} coming up. ` : ''}Join to see the chat and sessions.</p>` : ''}
        ${!data.member && S.error ? `<p class="mt-2 text-sm text-rose-300" role="alert">${esc(S.error)}</p>` : ''}
      </div>
      ${data.member ? inviteBox(g) + pushBanner() : ''}
      ${data.member ? `<div class="mt-4 flex gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1">${tabBtn('chat', '💬 Chat')}${tabBtn('sessions', `📅 Sessions${data.sessions && data.sessions.length ? ` (${data.sessions.length})` : ''}`)}</div>
        <div class="mt-3">${S.tab === 'chat' ? chatView() : sessionsView()}</div>` : ''}`;
  }

  function inner() {
    if (S.view === 'create') return createView();
    if (S.view === 'group') return groupView();
    return homeView();
  }

  // ---------- painting ----------
  function paint() {
    const box = document.getElementById('sl-community');
    if (!box) return;
    box.innerHTML = inner();
    bind(box);
  }
  function paintPosts(keepScroll) {
    const list = document.getElementById('slc-posts');
    if (!list) return;
    const nearEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.innerHTML = postsInner();
    bindPosts(list);
    if (!keepScroll || nearEnd) list.scrollTop = list.scrollHeight;
  }
  function scrollChatToEnd() {
    const list = document.getElementById('slc-posts');
    if (list) list.scrollTop = list.scrollHeight;
  }

  function openGroup(id) {
    S.view = 'group'; S.groupId = id; S.group = null; S.tab = 'chat'; S.error = ''; S.notice = '';
    S.draft = ''; S.photo = ''; S.scheduling = false;
    void loadGroup(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function act(body, after) {
    if (S.busy) return;
    S.busy = true; S.error = '';
    paint();
    try {
      const result = await api('POST', body);
      S.busy = false;
      if (after) await after(result);
    } catch (e) {
      S.busy = false;
      if (e.status === 401) { if (ctx) ctx.openAccount(); return; }
      if (e.needContact && ctx && ctx.askContact) { paint(); ctx.askContact(() => act(body, after)); return; }
      S.error = e.message;
      paint();
    }
  }

  async function resizePhoto(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Pick a photo.');
    if (file.size > 25 * 1024 * 1024) throw new Error('That photo is too big.');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('That photo could not be opened. Try a JPG or PNG.'));
        i.src = url;
      });
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const c2d = canvas.getContext('2d');
      c2d.fillStyle = '#000';
      c2d.fillRect(0, 0, canvas.width, canvas.height);
      c2d.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Re-drawing the picture drops its location and camera data.
      for (const quality of [0.82, 0.7, 0.55]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length * 0.75 < 1400000) return data;
      }
      throw new Error('That photo is too big.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---------- events ----------
  function bindPosts(root) {
    root.querySelectorAll('[data-c-delpost]').forEach(b => {
      b.onclick = () => {
        if (!confirm('Delete this message?')) return;
        void act({ action: 'delete_post', postId: b.getAttribute('data-c-delpost') }, () => loadGroup(false));
      };
    });
    root.querySelectorAll('[data-c-report]').forEach(b => {
      b.onclick = () => {
        if (!confirm('Report this message? It is hidden for everyone once a few people report it.')) return;
        void act({ action: 'report', postId: b.getAttribute('data-c-report') }, async () => {
          b.textContent = 'Reported';
          b.disabled = true;
          await loadGroup(true);
        });
      };
    });
  }

  function bind(root) {
    root.querySelectorAll('[data-c-sport]').forEach(b => {
      b.onclick = () => { S.sport = b.getAttribute('data-c-sport'); S.notice = ''; void loadHome(); };
    });
    root.querySelectorAll('[data-c-open]').forEach(b => { b.onclick = () => openGroup(b.getAttribute('data-c-open')); });
    root.querySelectorAll('[data-c-signin]').forEach(b => { b.onclick = () => { if (ctx) ctx.openAccount(); }; });
    root.querySelectorAll('[data-c-back]').forEach(b => {
      b.onclick = () => { S.view = 'home'; S.error = ''; S.group = null; void loadHome(); };
    });
    const create = root.querySelector('[data-c-create]');
    if (create) create.onclick = () => { S.view = 'create'; S.error = ''; paint(); };

    const createForm = root.querySelector('#slc-create');
    if (createForm) createForm.onsubmit = e => {
      e.preventDefault();
      const f = new FormData(createForm);
      void act({ action: 'create_group', sport: f.get('sport'), name: f.get('name'), city: f.get('city'), description: f.get('description') },
        result => { if (ctx) ctx.track('group_created'); openGroup(result.id); });
    };

    const join = root.querySelector('[data-c-join]');
    if (join) join.onclick = () => void act({ action: 'join', groupId: S.groupId }, () => { if (ctx) ctx.track('group_joined'); return loadGroup(false); });
    const leave = root.querySelector('[data-c-leave]');
    if (leave) leave.onclick = () => {
      if (!confirm('Leave this group?')) return;
      void act({ action: 'leave', groupId: S.groupId }, () => { S.view = 'home'; S.group = null; return loadHome(); });
    };
    const delGroup = root.querySelector('[data-c-delgroup]');
    if (delGroup) delGroup.onclick = () => {
      if (!confirm('Delete this group for everyone?')) return;
      void act({ action: 'delete_group', groupId: S.groupId }, () => { S.view = 'home'; S.group = null; S.notice = 'Group deleted.'; return loadHome(); });
    };
    const invite = root.querySelector('[data-c-invite]');
    if (invite) invite.onclick = async () => {
      const g = S.group && S.group.group;
      if (!g) return;
      const url = groupLink(g);
      const text = `Join my ${g.sport} group "${g.name}" on Sportlab. We plan training sessions there: ${url}`;
      if (ctx) ctx.track('invite_shared');
      if (navigator.share) {
        try { await navigator.share({ title: g.name, text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    };

    const copy = root.querySelector('[data-c-copy]');
    if (copy) copy.onclick = async () => {
      const field = root.querySelector('[data-c-linkfield]');
      try { await navigator.clipboard.writeText(field.value); } catch (e) { field.select(); document.execCommand && document.execCommand('copy'); }
      if (ctx) ctx.track('invite_shared');
      S.copied = true; copy.textContent = '✓ Copied';
      setTimeout(() => { S.copied = false; }, 2500);
    };
    const push = root.querySelector('[data-c-push]');
    if (push) push.onclick = async () => {
      if (window.SportlabPlanner && window.SportlabPlanner.enablePush && ctx) {
        await window.SportlabPlanner.enablePush(ctx, '🔔 Notifications on. You will get a pop-up for new sessions and before you train.');
      }
      await checkPush();
    };
    root.querySelectorAll('[data-c-sharesession]').forEach(b => {
      b.onclick = async () => {
        const g = S.group && S.group.group;
        const s = g && (S.group.sessions || []).find(x => x.id === b.getAttribute('data-c-sharesession'));
        if (!s) return;
        const url = `${groupLink(g)}&gtab=sessions`;
        const text = `${s.title} · ${when(s.startsAt)}${s.place ? ` · ${s.place}` : ''}. Join us on Sportlab (${g.name}): ${url}`;
        if (ctx) ctx.track('invite_shared');
        if (navigator.share) {
          try { await navigator.share({ title: s.title, text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      };
    });
    root.querySelectorAll('[data-c-tab]').forEach(b => {
      b.onclick = () => { S.tab = b.getAttribute('data-c-tab'); S.error = ''; paint(); if (S.tab === 'chat') scrollChatToEnd(); };
    });

    const compose = root.querySelector('#slc-compose');
    if (compose) {
      const area = compose.querySelector('textarea');
      const grow = () => { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 128)}px`; };
      area.oninput = () => { S.draft = area.value; grow(); };
      grow();
      area.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 640px)').matches) { e.preventDefault(); compose.requestSubmit(); } };
      compose.onsubmit = e => {
        e.preventDefault();
        const text = area.value.trim();
        if (!text && !S.photo) return;
        void act({ action: 'post', groupId: S.groupId, text, photo: S.photo || undefined }, async () => {
          S.draft = ''; S.photo = '';
          if (ctx) ctx.track('community_post');
          await loadGroup(false);
          const next = document.querySelector('#slc-compose textarea');
          if (next) next.focus({ preventScroll: true });
        });
      };
      const pick = compose.querySelector('[data-c-photo]');
      pick.onchange = async () => {
        const file = pick.files && pick.files[0];
        if (!file) return;
        try { S.photo = await resizePhoto(file); S.error = ''; } catch (err) { S.error = err.message; }
        S.draft = area.value;
        paint();
        scrollChatToEnd();
      };
      const unphoto = compose.querySelector('[data-c-unphoto]');
      if (unphoto) unphoto.onclick = () => { S.photo = ''; S.draft = area.value; paint(); scrollChatToEnd(); };
    }
    const posts = root.querySelector('#slc-posts');
    if (posts) bindPosts(posts);

    const schedule = root.querySelector('[data-c-schedule]');
    if (schedule) schedule.onclick = () => { S.scheduling = true; S.error = ''; paint(); const f = document.querySelector('#slc-session input'); if (f) f.focus(); };
    const noSchedule = root.querySelector('[data-c-noschedule]');
    if (noSchedule) noSchedule.onclick = () => { S.scheduling = false; S.error = ''; paint(); };
    const sessionForm = root.querySelector('#slc-session');
    if (sessionForm) sessionForm.onsubmit = e => {
      e.preventDefault();
      const f = new FormData(sessionForm);
      const start = new Date(String(f.get('startsAt') || ''));
      if (Number.isNaN(start.getTime())) { S.error = 'Pick a date and time.'; paint(); return; }
      void act({ action: 'create_session', groupId: S.groupId, title: f.get('title'), place: f.get('place'), notes: f.get('notes'), startsAt: start.toISOString() },
        () => { S.scheduling = false; if (ctx) ctx.track('session_scheduled'); return loadGroup(false); });
    };
    root.querySelectorAll('[data-c-rsvp]').forEach(b => {
      b.onclick = () => void act({ action: 'rsvp', sessionId: b.getAttribute('data-c-rsvp'), going: b.getAttribute('data-going') === '1' }, () => loadGroup(false));
    });
    root.querySelectorAll('[data-c-delsession]').forEach(b => {
      b.onclick = () => {
        if (!confirm('Cancel this session for everyone?')) return;
        void act({ action: 'delete_session', sessionId: b.getAttribute('data-c-delsession') }, () => loadGroup(false));
      };
    });
  }

  // ---------- public ----------
  function render(c) {
    ctx = c;
    return `<section id="sl-community" class="mx-auto max-w-2xl">${inner()}</section>`;
  }

  function mount(c) {
    ctx = c;
    const box = document.getElementById('sl-community');
    if (!box) return;
    bind(box);
    const userKey = c.user ? (c.user.id || 'in') : (c.accountChecking ? S.userKey : 'out');
    const userChanged = userKey !== S.userKey;
    S.userKey = userKey;
    if (S.view === 'group') {
      if (!S.group || (userChanged && S.group.needsSignIn)) void loadGroup(false);
      else scrollChatToEnd();
    } else if (S.view === 'home' && (!S.home || userChanged || S.homeKey !== S.sport) && !S.loading) {
      void loadHome();
    }
    startPolling();
  }

  // Back to the app (for example after tapping a notification or allowing them in settings): refresh.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !document.getElementById('sl-community')) return;
    if (S.view === 'group' && S.group && S.group.member) { void checkPush(); void loadGroup(true); }
  });

  function opensGroup() { return S.view === 'group' && !!S.groupId && !S.group; }

  window.SportlabCommunity = { render, mount, opensGroup };
})();
