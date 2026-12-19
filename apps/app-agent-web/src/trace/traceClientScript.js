/**
 * Browser script of trace.html: polls the loopback trace server for the run strips
 * and ticks the model-call timer. Indented to sit inside `<script>` at four spaces;
 * the first line has no indent, the page template supplies it.
 */
export const TRACE_CLIENT_SCRIPT = `function localClockLabel() {
      const locale = navigator.language || undefined;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      let country = '';
      try {
        const region = new Intl.Locale(locale).region;
        if (region) country = new Intl.DisplayNames(locale, { type: 'region' }).of(region) || '';
      } catch (e) {}
      let zoneName = zone;
      try {
        const parts = new Intl.DateTimeFormat(locale, { timeZoneName: 'longGeneric' }).formatToParts(new Date());
        const hit = parts.find((part) => part.type === 'timeZoneName');
        if (hit && hit.value) zoneName = hit.value;
      } catch (e) {}
      return ['Your clock', country, zoneName].filter(Boolean).join(' · ');
    }
    function formatStamp(iso, kind) {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return iso;
      const locale = navigator.language || undefined;
      if (kind === 't') return date.toLocaleTimeString(locale);
      if (kind === 'h') return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
      if (kind === 'w') return date.toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
      return date.toLocaleString(locale);
    }
    function applyStamps(root) {
      const scope = root || document.body;
      const pattern = /⟦([^|⟦⟧]+)\\|(d|t|h|w)⟧/g;
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach((node) => {
        if (!node.nodeValue || node.nodeValue.indexOf('⟦') === -1) return;
        node.nodeValue = node.nodeValue.replace(pattern, (_, iso, kind) => formatStamp(iso, kind));
      });
      if (root) return;
      document.querySelectorAll('[data-local-clock]').forEach((el) => {
        const note = el.dataset.localNote || '';
        el.textContent = [localClockLabel(), note].filter(Boolean).join(' · ');
      });
    }
    function talkKeys(root) {
      return Array.from(root.querySelectorAll('[data-key]')).map((el) => el.getAttribute('data-key')).join('|');
    }
    async function refreshTalk() {
      const talk = document.querySelector('.talk');
      if (!talk || document.hidden) return;
      try {
        const res = await fetch(location.pathname + '?t=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) return;
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const next = doc.querySelector('.talk');
        if (!next || talkKeys(talk) === talkKeys(next)) return;
        const open = new Set();
        talk.querySelectorAll('details[open]').forEach((el) => {
          const key = el.closest('[data-key]');
          if (key) open.add(key.getAttribute('data-key'));
        });
        const seen = new Set(Array.from(talk.querySelectorAll('[data-key]')).map((el) => el.getAttribute('data-key')));
        const scroll = talk.scrollTop;
        talk.innerHTML = next.innerHTML;
        applyStamps(talk);
        talk.querySelectorAll('[data-key]').forEach((el) => {
          const key = el.getAttribute('data-key');
          if (open.has(key)) {
            const details = el.querySelector('details');
            if (details) details.open = true;
          }
          if (!seen.has(key)) el.classList.add('arrive');
        });
        if (scroll > 24) talk.scrollTop = scroll;
      } catch (e) {}
    }
    function applyCycle(name, block) {
      const root = document.querySelector('[data-cycle="' + name + '"]');
      if (!root || !block) return;
      const now = root.querySelector('[data-now]');
      const fact = root.querySelector('[data-fact]');
      const lead = root.querySelector('[data-lead]');
      const more = root.querySelector('[data-more]');
      const others = root.querySelector('[data-others]');
      const label = root.querySelector('[data-others-label]');
      if (now) {
        now.textContent = block.now || '';
        now.dataset.since = block.writingSince || '';
      }
      if (fact) fact.textContent = block.fact || '';
      if (lead) lead.textContent = block.lead || '';
      if (others) others.textContent = block.others || '';
      if (label) label.textContent = block.othersLabel || 'Show other markets';
      if (more) more.hidden = !block.others;
    }
    function tickElapsed() {
      document.querySelectorAll('[data-now]').forEach((now) => {
        const elapsed = now.parentElement && now.parentElement.querySelector('[data-elapsed]');
        if (!elapsed) return;
        const since = now.dataset.since;
        if (!since) {
          elapsed.hidden = true;
          return;
        }
        const ms = Date.now() - new Date(since).getTime();
        if (!Number.isFinite(ms) || ms < 0) {
          elapsed.hidden = true;
          return;
        }
        const minutes = Math.floor(ms / 60000);
        elapsed.hidden = false;
        elapsed.textContent = minutes < 1
          ? 'This model call has been running for under a minute.'
          : 'This model call has been running for ' + minutes + ' min.';
      });
    }
    async function refreshRun() {
      try {
        const res = await fetch('http://127.0.0.1:3927/trace-status.json?t=' + Date.now());
        if (res.ok) {
          const data = await res.json();
          applyCycle('stocks', data.stocks || data);
          applyCycle('etfs', data.etfs);
          tickElapsed();
          applyStamps();
        }
      } catch (e) {}
      refreshTalk();
    }
    function spentWords(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '';
      const total = Math.max(0, Math.round(ms / 1000));
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const seconds = total % 60;
      if (hours > 0) return hours + 'h ' + minutes + 'm';
      if (minutes > 0) return minutes + 'm ' + seconds + 's';
      return seconds + 's';
    }
    function leftWords(ms) {
      const total = Math.max(0, Math.floor(ms / 1000));
      const days = Math.floor(total / 86400);
      const hours = Math.floor((total % 86400) / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const seconds = total % 60;
      if (days > 0) return days + 'd ' + hours + 'h';
      if (hours > 0) return hours + 'h ' + minutes + 'm';
      if (minutes > 0) return minutes + 'm ' + seconds + 's';
      return seconds + 's';
    }
    function tickSpent() {
      document.querySelectorAll('.spent[data-since]').forEach((el) => {
        const ms = Date.now() - new Date(el.dataset.since).getTime();
        const words = spentWords(ms);
        if (words) el.textContent = words;
      });
    }
    function tickTimers() {
      document.querySelectorAll('.tl-timer[data-until]').forEach((el) => {
        const ms = new Date(el.dataset.until).getTime() - Date.now();
        const prefix = el.dataset.timer === 'open' ? 'Open for ' : 'Opens in ';
        el.textContent = prefix + leftWords(ms);
      });
    }
    setInterval(refreshRun, 2000);
    setInterval(tickElapsed, 5000);
    setInterval(tickSpent, 1000);
    setInterval(tickTimers, 1000);
    function showView(id) {
      document.querySelectorAll('.view-bar [data-view]').forEach((btn) => {
        const on = btn.dataset.view === id;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      document.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== id;
      });
    }
    document.querySelectorAll('.view-bar [data-view]').forEach((btn) => {
      btn.addEventListener('click', () => showView(btn.dataset.view));
    });
    function showPerf() {
      const mode = document.querySelector('.view-bar[data-bar="perf"] .on');
      const span = document.querySelector('.view-bar[data-bar="span"] .on');
      document.querySelectorAll('.perf-frame').forEach((frame) => {
        frame.hidden = frame.dataset.mode !== mode?.dataset.choice || frame.dataset.span !== span?.dataset.choice;
      });
    }
    document.querySelectorAll('.view-bar[data-bar="perf"] [data-choice], .view-bar[data-bar="span"] [data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bar = btn.closest('.view-bar');
        bar.querySelectorAll('[data-choice]').forEach((item) => {
          const on = item === btn;
          item.classList.toggle('on', on);
          item.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        showPerf();
      });
    });
    applyStamps();
    tickElapsed();
    tickSpent();
    tickTimers();
    bindHints();
    function bindHints() {
      const tip = document.createElement('div');
      tip.className = 'hint-tip';
      tip.hidden = true;
      document.body.appendChild(tip);
      function place(btn) {
        tip.textContent = btn.getAttribute('data-hint') || '';
        tip.hidden = false;
        const r = btn.getBoundingClientRect();
        const box = tip.getBoundingClientRect();
        let top = r.bottom + 8;
        if (top + box.height > window.innerHeight - 8) top = Math.max(8, r.top - box.height - 8);
        let left = r.left;
        if (left + box.width > window.innerWidth - 8) left = window.innerWidth - box.width - 8;
        if (left < 8) left = 8;
        tip.style.top = top + 'px';
        tip.style.left = left + 'px';
      }
      let pinned = null;
      function hide(event) {
        if (pinned) return;
        const btn = event.target.closest && event.target.closest('.hint');
        if (!btn) return;
        tip.hidden = true;
      }
      document.body.addEventListener('mouseover', (event) => {
        if (pinned) return;
        const btn = event.target.closest && event.target.closest('.hint');
        if (btn) place(btn);
      });
      document.body.addEventListener('mouseout', hide);
      document.body.addEventListener('focusin', (event) => {
        if (pinned) return;
        const btn = event.target.closest && event.target.closest('.hint');
        if (btn) place(btn);
      });
      document.body.addEventListener('focusout', hide);
      document.body.addEventListener('click', (event) => {
        const btn = event.target.closest && event.target.closest('.hint');
        if (btn) {
          event.preventDefault();
          event.stopPropagation();
          if (pinned === btn) {
            pinned = null;
            tip.hidden = true;
            return;
          }
          pinned = btn;
          place(btn);
          return;
        }
        if (pinned) {
          pinned = null;
          tip.hidden = true;
        }
        const link = event.target.closest && event.target.closest('.tool-mark');
        if (!link || (event.target.closest && event.target.closest('.hint'))) return;
        event.preventDefault();
        const beat = link.closest('.beat');
        const details = beat && beat.querySelector('details.turn-fold');
        if (details) details.open = !details.open;
      });
    }`;
