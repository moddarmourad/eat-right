/* Sportlab member reviews.
 * Members write one review from their Profile. It stays private until the admin approves it,
 * then it appears in the "What members say" section on the home page.
 * Only real, approved reviews are ever shown: until there are some, the section invites members to write one. */
(function () {
  const SPORTS = ['Weightlifting', 'HIIT', 'Muay Thai', 'BJJ', 'MMA', 'Wrestling', 'Boxing', 'CrossFit', 'Hyrox'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const star = on => `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="${on ? '#facc15' : '#334155'}" d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg>`;
  const stars = n => `<span class="inline-flex gap-0.5" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map(i => star(i <= n)).join('')}</span>`;

  /* ---------- Member side (Profile tab) ---------- */
  let mine = { loaded: false, loading: false, review: null, draftRating: 0, message: '', busy: false, editing: false };

  async function loadMine(rerender) {
    if (mine.loading || mine.loaded) return;
    mine.loading = true;
    try {
      const res = await fetch('/api/reviews?mine=1', { credentials: 'same-origin' });
      const data = res.ok ? await res.json() : { review: null };
      mine.review = data.review || null;
      mine.draftRating = mine.review ? mine.review.rating : 0;
    } catch { /* offline: show the empty form */ }
    mine.loaded = true;
    mine.loading = false;
    rerender();
  }

  function statusLine(r) {
    if (r.status === 'approved') return '<span class="rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">Live on getsportlab.com</span>';
    if (r.status === 'hidden') return '<span class="rounded-full bg-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-300">Not shown on the website</span>';
    return '<span class="rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-200">Waiting for approval</span>';
  }

  function renderCard(signedIn, accountName) {
    if (!signedIn) return '';
    const head = `
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">Your review</p>
        <h2 class="font-display text-xl font-bold text-white mt-1">How is Sportlab working for you?</h2>
        <p class="text-sm text-slate-400 mt-1">Write in English or Arabic. Your first name and last initial are shown with it, never your email.</p>
      </div>`;
    if (!mine.loaded) return `<section id="review-card" class="max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-3">${head}<p class="text-sm text-slate-500">Loading…</p></section>`;
    const r = mine.review;
    if (r && !mine.editing) {
      return `<section id="review-card" class="max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-4">${head}
        ${mine.message ? `<p role="status" class="text-sm text-cyan-200">${esc(mine.message)}</p>` : ''}
        <div class="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">${stars(r.rating)}${statusLine(r)}</div>
          <p dir="auto" class="text-sm text-slate-200 whitespace-pre-line">${esc(r.text)}</p>
          <p class="text-xs text-slate-500">${esc(r.name)}${r.sport ? ` · ${esc(r.sport)}` : ''}</p>
        </div>
        <div class="flex gap-3">
          <button type="button" id="review-edit" class="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-cyan-400">Edit review</button>
          <button type="button" id="review-delete" class="text-xs font-semibold text-slate-500 hover:text-rose-300">Delete</button>
        </div>
      </section>`;
    }
    const rating = mine.draftRating;
    return `<section id="review-card" class="max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-4">${head}
      <form id="review-form" class="space-y-3">
        <fieldset>
          <legend class="text-xs text-slate-400">Your rating</legend>
          <div class="mt-1 flex gap-1" role="radiogroup" aria-label="Rating">
            ${[1, 2, 3, 4, 5].map(i => `<button type="button" role="radio" aria-checked="${i === rating}" aria-label="${i} star${i > 1 ? 's' : ''}" data-review-star="${i}" class="rounded-lg p-1.5 hover:bg-slate-800"><svg viewBox="0 0 20 20" width="28" height="28" aria-hidden="true"><path fill="${i <= rating ? '#facc15' : '#334155'}" d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg></button>`).join('')}
          </div>
        </fieldset>
        <label class="block text-xs text-slate-400" for="review-text">Your review</label>
        <textarea id="review-text" name="text" dir="auto" required minlength="10" maxlength="600" rows="4" placeholder="What do you train, and what has Sportlab changed for you?  ·  اكتب رأيك بالعربي أو بالإنجليزي" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">${r ? esc(r.text) : ''}</textarea>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-xs text-slate-400">Name shown
            <input name="name" maxlength="40" autocomplete="given-name" value="${esc(r ? r.name : (accountName || ''))}" placeholder="First name" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
          </label>
          <label class="block text-xs text-slate-400">Main sport (optional)
            <select name="sport" class="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
              <option value="">Choose…</option>
              ${SPORTS.map(s => `<option ${r && r.sport === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </label>
        </div>
        ${mine.message ? `<p role="status" class="text-sm text-amber-200">${esc(mine.message)}</p>` : ''}
        <div class="flex items-center gap-3">
          <button type="submit" ${mine.busy ? 'disabled' : ''} class="rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">${mine.busy ? 'Sending…' : 'Send review'}</button>
          ${r ? '<button type="button" id="review-cancel" class="text-sm text-slate-400 hover:text-white">Cancel</button>' : ''}
        </div>
        <p class="text-xs text-slate-500">Reviews are checked before they appear on the website. Editing sends it for checking again.</p>
      </form>
    </section>`;
  }

  function bind(rerender, signedIn) {
    if (!signedIn) { mine = { loaded: false, loading: false, review: null, draftRating: 0, message: '', busy: false, editing: false }; return; }
    if (!mine.loaded) { void loadMine(rerender); return; }
    // Arrived from getsportlab.com/review: scroll to the form once.
    if (location.hash === '#review') {
      const card = document.getElementById('review-card');
      if (card) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }
    }
    const keepText = () => { const t = document.getElementById('review-text'); return t ? t.value : null; };
    document.querySelectorAll('[data-review-star]').forEach(b => {
      b.onclick = () => {
        const text = keepText();
        mine.draftRating = Number(b.getAttribute('data-review-star'));
        rerender();
        const t = document.getElementById('review-text');
        if (t && text !== null) t.value = text;
      };
    });
    const edit = document.getElementById('review-edit');
    if (edit) edit.onclick = () => { mine.editing = true; mine.message = ''; rerender(); };
    const cancel = document.getElementById('review-cancel');
    if (cancel) cancel.onclick = () => { mine.editing = false; mine.message = ''; mine.draftRating = mine.review ? mine.review.rating : 0; rerender(); };
    const del = document.getElementById('review-delete');
    if (del) del.onclick = async () => {
      if (!confirm('Delete your review?')) return;
      try {
        const res = await fetch('/api/reviews', { method: 'DELETE', credentials: 'same-origin' });
        if (!res.ok) throw new Error();
        mine.review = null; mine.draftRating = 0; mine.message = 'Your review was deleted.';
      } catch { mine.message = 'Could not delete it. Try again.'; }
      rerender();
    };
    const form = document.getElementById('review-form');
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      if (!mine.draftRating) { mine.message = 'Tap the stars to give a rating.'; const text = keepText(); rerender(); const t = document.getElementById('review-text'); if (t && text !== null) t.value = text; return; }
      const fd = new FormData(form);
      const body = { rating: mine.draftRating, text: String(fd.get('text') || ''), name: String(fd.get('name') || ''), sport: String(fd.get('sport') || '') };
      mine.busy = true; mine.message = ''; rerender();
      try {
        const res = await fetch('/api/reviews', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not send your review.');
        mine.loaded = false; mine.editing = false;
        await loadMine(() => {});
        mine.message = 'Thank you! Your review will appear on the website once it is checked.';
      } catch (err) {
        mine.message = err instanceof Error ? err.message : 'Could not send your review.';
        mine.busy = false; rerender();
        const t = document.getElementById('review-text'); if (t) t.value = body.text;
        return;
      }
      mine.busy = false;
      rerender();
    };
  }

  /* ---------- Public section on the home page ---------- */
  /* Visible from the start; shows an invitation until the first review is approved. */
  async function mountPublic() {
    const box = document.getElementById('member-reviews');
    if (!box) return;
    try {
      const res = await fetch('/api/reviews', { cache: 'no-cache' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.count) {
        // No reviews yet: invite members to write the first one. Never show made-up reviews.
        box.querySelector('[data-reviews-summary]').textContent = 'No reviews yet. Members can be the first to share how their training is going.';
        box.querySelector('[data-reviews-list]').innerHTML = `
          <div class="sm:col-span-2 lg:col-span-3 w-full rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 p-6 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
            <div>
              <p class="flex gap-0.5">${stars(0)}</p>
              <p class="mt-2 text-[15px] text-slate-200">Train with Sportlab? Tell other athletes what you think.</p>
              <p class="mt-1 text-sm text-slate-400" dir="rtl" lang="ar">تتمرن مع Sportlab؟ شاركنا رأيك.</p>
            </div>
            <a href="/?tab=profile" class="shrink-0 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 text-center">Write a review</a>
          </div>`;
        box.hidden = false;
        return;
      }
      box.querySelector('[data-reviews-summary]').innerHTML =
        `${stars(Math.round(data.average))}<span><b class="text-white">${esc(data.average.toFixed(1))}</b> from ${esc(data.count)} member review${data.count === 1 ? '' : 's'}</span>`;
      box.querySelector('[data-reviews-list]').innerHTML = data.reviews.slice(0, 30).map(r => `
        <figure class="snap-start shrink-0 w-[82%] sm:w-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 flex flex-col gap-3" ${r.lang === 'ar' ? 'dir="rtl" lang="ar"' : 'lang="en"'}>
          ${stars(r.rating)}
          <blockquote class="text-[15px] leading-relaxed text-slate-200">${esc(r.text)}</blockquote>
          <figcaption class="mt-auto text-xs text-slate-500"><span class="font-semibold text-slate-300">${esc(r.name)}</span>${r.sport ? ` · ${esc(r.sport)}` : ''}</figcaption>
        </figure>`).join('');
      box.hidden = false;
    } catch { /* reviews are optional */ }
  }

  window.SportlabReviews = { renderCard, bind, mountPublic };
})();
