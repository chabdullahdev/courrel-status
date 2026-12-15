// Reads the latest results (status.json, written by the 5-minute checker) and draws the page.
(() => {
  'use strict';

  const SOURCES = ['https://raw.githubusercontent.com/chabdullahdev/courrel-status/data/status.json', '/status.json'];
  const STALE_MIN = 60; // GitHub's scheduler often runs 10-30 minutes late; only call it late after an hour
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  async function load() {
    const bust = Math.floor(Date.now() / 60000);
    for (const src of SOURCES) {
      try {
        const res = await fetch(`${src}?t=${bust}`, { cache: 'no-store' });
        if (res.ok) return await res.json();
      } catch {
        /* try the next source */
      }
    }
    throw new Error('no source answered');
  }

  function ago(iso) {
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24);
    return `${d} days ago`;
  }

  function duration(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h < 48) return r ? `${h} h ${r} min` : `${h} h`;
    return `${Math.round(h / 24)} days`;
  }

  const sinceFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const whenFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  function utcDays(n) {
    const out = [];
    const today = new Date();
    const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    for (let i = n - 1; i >= 0; i--) out.push(new Date(base - i * 86400000).toISOString().slice(0, 10));
    return out;
  }

  function dayClass(c) {
    if (!c || !c[1]) return 'none';
    const pct = c[0] / c[1];
    if (pct >= 1) return 'up';
    if (pct >= 0.95) return 'part';
    return 'down';
  }

  function dayTip(day, c, interval) {
    const date = dayFmt.format(new Date(`${day}T00:00:00Z`));
    if (!c || !c[1]) return `<b>${date}</b><span>No data</span>`;
    const pct = (c[0] / c[1]) * 100;
    const downChecks = c[1] - c[0];
    const line = downChecks ? `Down about ${duration(downChecks * interval * 60000)}` : 'No downtime';
    return `<b>${date}</b><span>${line}</span><span>${pct >= 99.995 ? '100' : pct.toFixed(2)}% uptime</span>`;
  }

  const STATUS_WORD = { up: 'Working', slow: 'Slow', down: 'Down' };

  function render(data) {
    const services = data.services ?? [];
    const narrow = window.matchMedia('(max-width: 640px)').matches;
    const nDays = narrow ? 30 : 90;
    const days = utcDays(nDays);
    const interval = data.intervalMinutes || 5;
    // Only count days the checker has data for, so a new page doesn't claim 90 days of uptime.
    const firstDay = Object.keys(data.days ?? {}).sort()[0];
    const since = firstDay ? sinceFmt.format(new Date(`${firstDay}T00:00:00Z`)) : null;
    const partial = firstDay && firstDay > days[0];
    $('range-label').textContent = partial ? `since ${since}` : `${nDays} days`;
    $('range-prefix').textContent = partial ? 'Uptime ' : 'Uptime over the last ';
    $('incidents-note').textContent = partial ? `Since ${since}` : 'Last 90 days';

    // Overall state
    const down = services.filter((s) => s.status === 'down');
    const slow = services.filter((s) => s.status === 'slow');
    const stale = (Date.now() - new Date(data.updated).getTime()) / 60000 > STALE_MIN;
    const head = $('headline');
    let cls = 'is-up';
    let text = 'All systems working';
    if (down.length && down.length === services.length) {
      cls = 'is-down';
      text = 'Courrel is down';
    } else if (down.length) {
      cls = 'is-down';
      text = down.length === 1 ? `${down[0].name} is down` : `${down.length} services are down`;
    } else if (slow.length) {
      cls = 'is-partial';
      text = slow.length === 1 ? `${slow[0].name} is slow` : 'Some services are slow';
    }
    head.className = `headline ${cls}`;
    $('headline-text').textContent = text;
    $('subline').textContent = stale
      ? `The last check was ${ago(data.updated)}. Checks are running late, so this shows the last result.`
      : down.length
        ? `We know, and we're on it. Last checked ${ago(data.updated)}.`
        : `Last checked ${ago(data.updated)}.`;
    document.title = down.length ? `${text} · Courrel status` : 'Courrel status';

    // Services
    $('services').innerHTML = services
      .map((s) => {
        let up = 0;
        let total = 0;
        const bars = days
          .map((d) => {
            const c = data.days?.[d]?.[s.id];
            if (c) {
              up += c[0];
              total += c[1];
            }
            return `<span class="bar ${dayClass(c)}" tabindex="0" data-tip="${esc(dayTip(d, c, interval))}" aria-label="${esc(dayTip(d, c, interval).replace(/<[^>]+>/g, ' ').trim())}"></span>`;
          })
          .join('');
        const pct = total ? (up / total) * 100 : null;
        const pctText = pct == null ? 'No data yet' : `${pct >= 99.995 ? '100' : pct.toFixed(2)}% uptime${partial ? ` since ${since}` : ''}`;
        const why = s.status === 'down' && s.reason ? `<p class="svc-why">Down since ${esc(whenFmt.format(new Date(s.since)))}. It ${esc(s.reason)}.</p>` : '';
        return `<li class="service">
          <div class="svc-top">
            <div><h3 class="svc-name">${esc(s.name)}</h3><p class="svc-desc">${esc(s.description)}</p></div>
            <span class="pill ${esc(s.status)}">${STATUS_WORD[s.status] ?? esc(s.status)}</span>
          </div>
          ${why}
          <div class="bars" role="img" aria-label="${esc(`${s.name}: ${pctText}${partial ? '' : ` over ${nDays} days`}`)}">${bars}</div>
          <div class="svc-foot"><span>${nDays} days ago</span><span class="uptime">${pctText}</span><span>Today</span></div>
        </li>`;
      })
      .join('');

    // Outages, newest first
    const incidents = [...(data.incidents ?? [])].sort((a, b) => (a.start < b.start ? 1 : -1));
    $('incidents').innerHTML = incidents.length
      ? incidents
          .map((i) => {
            const open = !i.end;
            const len = duration((open ? Date.now() : new Date(i.end).getTime()) - new Date(i.start).getTime());
            const title = open ? `${i.name} is down` : `${i.name} was down for ${len}`;
            const detail = open ? `Down for ${len} so far. It ${i.reason}.` : `It ${i.reason}. Back up at ${whenFmt.format(new Date(i.end))}.`;
            return `<li class="incident${open ? ' open' : ''}">
              <i class="dot" aria-hidden="true"></i>
              <div><h3>${esc(title)}${open ? '<span class="tag">Ongoing</span>' : ''}</h3><p>${esc(detail)}</p></div>
              <time datetime="${esc(i.start)}">${esc(whenFmt.format(new Date(i.start)))}</time>
            </li>`;
          })
          .join('')
      : `<li class="empty">${partial ? `No outages since ${esc(since)}.` : 'No outages in the last 90 days.'}</li>`;
  }

  function failed() {
    $('headline').className = 'headline';
    $('headline-text').textContent = 'Status unavailable';
    $('subline').textContent = "This page couldn't load the latest results. Try again in a minute.";
    $('services').innerHTML = '';
    $('incidents').innerHTML = '';
  }

  // Tooltip for the day bars (hover, keyboard focus, or tap)
  const tip = $('tip');
  function showTip(el) {
    tip.innerHTML = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - 8);
    const top = r.top - t.height - 10 < 8 ? r.bottom + 10 : r.top - t.height - 10;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }
  const hideTip = () => (tip.hidden = true);
  document.addEventListener('mouseover', (e) => (e.target.classList?.contains('bar') ? showTip(e.target) : null));
  document.addEventListener('mouseout', (e) => (e.target.classList?.contains('bar') ? hideTip() : null));
  document.addEventListener('focusin', (e) => (e.target.classList?.contains('bar') ? showTip(e.target) : hideTip()));
  document.addEventListener('focusout', hideTip);
  document.addEventListener('click', (e) => (e.target.classList?.contains('bar') ? showTip(e.target) : hideTip()));
  window.addEventListener('scroll', hideTip, { passive: true });

  let last = null;
  async function refresh() {
    try {
      last = await load();
      render(last);
    } catch {
      if (!last) failed();
    }
  }
  refresh();
  setInterval(refresh, 60000);
  let w = window.innerWidth;
  window.addEventListener('resize', () => {
    if (last && (w > 640) !== (window.innerWidth > 640)) render(last);
    w = window.innerWidth;
  });
})();
