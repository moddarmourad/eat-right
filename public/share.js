/* Sportlab invites: one tap shares getsportlab.com with a friend (WhatsApp, or the phone's share sheet).
   window.SportlabShare.renderCard(opts) returns the Profile card; bind(root, opts) wires any [data-invite] button.
   opts.noPrice hides the price (Play app builds may not show prices). opts.track(event) counts invites. */
(function () {
  const URL_ = 'https://getsportlab.com/?ref=invite';
  function message(opts, sport) {
    const s = sport ? `Just finished a ${sport} session on Sportlab 🥊 ` : '';
    const offer = opts && opts.noPrice ? 'Workouts for Boxing, Muay Thai, BJJ, Hyrox and more, with a new plan every month.'
      : 'Boxing, Muay Thai, BJJ, Hyrox and more, with a new plan every month. AED 50 for 6 months, and you can start free.';
    return `${s}Train with me on Sportlab: ${offer} ${URL_}`;
  }
  async function share(opts, sport) {
    const text = message(opts, sport);
    if (opts && typeof opts.track === 'function') opts.track('invite_shared');
    if (navigator.share) {
      try { await navigator.share({ title: 'Sportlab', text }); return; } catch (error) { if (error && error.name === 'AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
  function renderCard() {
    return `
      <section class="max-w-2xl overflow-hidden rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-cyan-400/15 via-slate-900 to-slate-900 p-5 sm:p-6">
        <div class="flex items-start gap-4">
          <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-cyan-400/15 text-2xl" aria-hidden="true">🤝</span>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold uppercase tracking-wider text-cyan-400">Invite a friend</p>
            <h2 class="mt-1 font-display text-xl font-bold text-white">Train with your friends</h2>
            <p class="mt-1 text-sm text-slate-300">Send Sportlab to your gym partner or group chat. Add each other in Friends and compete on the leaderboard.</p>
          </div>
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button type="button" data-invite class="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-5 py-3 text-sm font-bold text-slate-950 hover:brightness-110">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.6-1.3.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>
            Share on WhatsApp
          </button>
          <button type="button" data-invite-copy class="rounded-xl border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-200 hover:border-cyan-400">Copy link</button>
        </div>
      </section>`;
  }
  function bind(root, opts, sport) {
    (root || document).querySelectorAll('[data-invite]').forEach(b => { b.onclick = () => share(opts, sport || b.dataset.invite || ''); });
    (root || document).querySelectorAll('[data-invite-copy]').forEach(b => {
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(URL_); b.textContent = 'Link copied ✓'; } catch (error) { window.prompt('Copy this link', URL_); }
        if (opts && typeof opts.track === 'function') opts.track('invite_shared');
      };
    });
  }
  window.SportlabShare = { renderCard, bind, share, message };
})();
