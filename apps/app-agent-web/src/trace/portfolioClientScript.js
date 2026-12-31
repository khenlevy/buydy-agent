/**
 * Browser script of the portfolio tab: folds, the performance graph, and order pages. Clicks are
 * handled on the panel, and every choice lives in `portfolioState`, so a refreshed panel keeps
 * what the reader had open.
 */
export const PORTFOLIO_CLIENT_SCRIPT = `const PAGE_SIZE = 25;
    const portfolioState = { perf: 'gain', span: 'all', orders: 'placed', page: 0, folds: {} };
    const portfolioPanel = document.querySelector('[data-panel="portfolio"]');
    let portfolioSource = '';
    try {
      Object.assign(portfolioState.folds, JSON.parse(localStorage.getItem('portfolioFolds') || '{}'));
    } catch (e) {}
    function pressChoices() {
      ['perf', 'span', 'orders'].forEach((bar) => {
        portfolioPanel.querySelectorAll('[data-bar="' + bar + '"] [data-choice]').forEach((btn) => {
          const on = btn.dataset.choice === portfolioState[bar];
          btn.classList.toggle('on', on);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    }
    function showOrders() {
      const want = portfolioState.orders;
      const rows = Array.from(portfolioPanel.querySelectorAll('tr.order'));
      const match = rows.filter((row) => want === 'refused'
        ? row.classList.contains('refused')
        : row.classList.contains('placed') && (want === 'placed' || row.classList.contains(want)));
      const pages = Math.max(1, Math.ceil(match.length / PAGE_SIZE));
      portfolioState.page = Math.min(Math.max(0, portfolioState.page), pages - 1);
      const from = portfolioState.page * PAGE_SIZE;
      const shown = new Set(match.slice(from, from + PAGE_SIZE));
      rows.forEach((row) => { row.hidden = !shown.has(row); });
      const pager = portfolioPanel.querySelector('[data-pager]');
      pager.hidden = pages < 2 && match.length > 0;
      pager.querySelectorAll('button').forEach((btn) => { btn.hidden = !match.length; });
      pager.querySelector('[data-page-label]').textContent = !match.length ? 'None yet.' : (from + 1) + ' to ' + (from + shown.size) + ' of ' + match.length;
      pager.querySelector('[data-page="-1"]').disabled = portfolioState.page === 0;
      pager.querySelector('[data-page="1"]').disabled = portfolioState.page === pages - 1;
    }
    function signedPct(value) {
      return (value > 0 ? '+' : '') + (value * 100).toFixed(2) + '%';
    }
    function dollars(value) {
      return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    }
    function dayText(iso) {
      return new Date(iso).toLocaleDateString(navigator.language || undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
    }
    function perfRows() {
      const data = JSON.parse(portfolioPanel.querySelector('[data-perf-data]').textContent);
      const mode = portfolioState.perf;
      const field = mode === 'value' ? 'nav' : mode === 'gain' ? 'invested' : 'growth';
      const rows = data.points.slice(data.starts[portfolioState.span]).filter((row) => row[field] != null && row.nav != null);
      if (mode === 'value') return rows.map((row) => ({ at: row.at, y: row.nav }));
      if (mode === 'gain') {
        // Gain within the period: value change less the money moved in or out over it.
        const first = rows[0];
        return rows.map((row) => ({
          at: row.at,
          y: first ? (row.nav - row.invested) - (first.nav - first.invested) : 0,
          capital: first ? first.nav + (row.invested - first.invested) : 0,
        }));
      }
      return rows.map((row) => ({ at: row.at, y: row.growth / rows[0].growth - 1 }));
    }
    function gainText(row) {
      const pct = row.capital > 0 ? ' (' + signedPct(row.y / row.capital) + ')' : '';
      return (row.y > 0 ? '+' : row.y < 0 ? '-' : '') + dollars(Math.abs(row.y)) + pct;
    }
    function svgNode(name, attrs, text) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      Object.keys(attrs).forEach((key) => node.setAttribute(key, attrs[key]));
      if (text != null) node.textContent = text;
      return node;
    }
    function drawPerf() {
      const chart = portfolioPanel.querySelector('[data-perf-chart]');
      const now = portfolioPanel.querySelector('[data-perf-now]');
      const since = portfolioPanel.querySelector('[data-perf-since]');
      const value = portfolioState.perf === 'value';
      const gain = portfolioState.perf === 'gain';
      const words = value ? dollars : gain ? (v) => (v > 0 ? '+' : v < 0 ? '-' : '') + dollars(Math.abs(v)) : signedPct;
      const rows = perfRows();
      chart.replaceChildren();
      now.className = 'perf-now';
      if (rows.length < 2) {
        now.textContent = rows.length && value ? words(rows[0].y) : '—';
        since.textContent = value || gain
          ? 'Not enough account history for this period yet.'
          : 'No daily return from Interactive Brokers for this period yet.';
        return;
      }
      const last = rows[rows.length - 1];
      now.textContent = gain ? gainText(last) : words(last.y);
      if (!value && last.y) now.classList.add(last.y > 0 ? 'up' : 'down');
      since.textContent = gain
        ? 'Since ' + dayText(rows[0].at) + '. Account value, cash included, against ' + dollars(last.capital) + ' put in less money taken out. Money moved in or out is worked out from the daily values and returns Interactive Brokers reports.'
        : value
          ? 'Since ' + dayText(rows[0].at) + '. Deposits and withdrawals move this line.'
          : 'Since ' + dayText(rows[0].at) + '. Time-weighted return from Interactive Brokers: deposits and withdrawals are not counted as gains or losses.';
      const width = chart.clientWidth;
      if (!width) return;
      const height = 260;
      const box = { left: 4, right: width - 76, top: 12, bottom: height - 24 };
      const ys = rows.map((row) => row.y).concat(value ? [] : [0]);
      let min = Math.min.apply(null, ys);
      let max = Math.max.apply(null, ys);
      if (min === max) { min -= Math.abs(min) * 0.01 || 0.01; max += Math.abs(max) * 0.01 || 0.01; }
      const times = rows.map((row) => new Date(row.at).getTime());
      const x = (i) => box.left + ((times[i] - times[0]) / (times[times.length - 1] - times[0])) * (box.right - box.left);
      const y = (v) => box.top + ((max - v) / (max - min)) * (box.bottom - box.top);
      const svg = svgNode('svg', { width: width, height: height });
      const ticks = [max, (max + min) / 2, min];
      ticks.forEach((tick) => {
        svg.appendChild(svgNode('line', { x1: box.left, x2: box.right, y1: y(tick), y2: y(tick), stroke: '#1d2733' }));
        svg.appendChild(svgNode('text', { x: box.right + 10, y: y(tick) + 4 }, words(tick)));
      });
      if (!value) svg.appendChild(svgNode('line', { x1: box.left, x2: box.right, y1: y(0), y2: y(0), stroke: '#4a5a70' }));
      svg.appendChild(svgNode('text', { x: box.left, y: height - 6 }, dayText(rows[0].at)));
      svg.appendChild(svgNode('text', { x: box.right, y: height - 6, 'text-anchor': 'end' }, dayText(last.at)));
      const line = rows.map((row, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(row.y).toFixed(1)).join(' ');
      const base = value ? box.bottom : y(0);
      svg.appendChild(svgNode('path', { d: line + ' L' + x(rows.length - 1) + ',' + base + ' L' + x(0) + ',' + base + ' Z', fill: '#5FA0FF', 'fill-opacity': '0.1' }));
      svg.appendChild(svgNode('path', { d: line, fill: 'none', stroke: '#5FA0FF', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      const hair = svgNode('line', { y1: box.top, y2: box.bottom, stroke: '#8b98aa', visibility: 'hidden' });
      const dot = svgNode('circle', { cx: x(rows.length - 1), cy: y(last.y), r: 4, fill: '#5FA0FF', stroke: '#121820', 'stroke-width': 2 });
      svg.append(hair, dot);
      const tip = document.createElement('div');
      tip.className = 'perf-tip';
      tip.hidden = true;
      chart.append(svg, tip);
      let at = rows.length - 1;
      function point(i) {
        at = Math.min(Math.max(0, i), rows.length - 1);
        hair.setAttribute('x1', x(at));
        hair.setAttribute('x2', x(at));
        hair.setAttribute('visibility', 'visible');
        dot.setAttribute('cx', x(at));
        dot.setAttribute('cy', y(rows[at].y));
        const strong = document.createElement('b');
        strong.textContent = gain ? gainText(rows[at]) : words(rows[at].y);
        tip.replaceChildren(strong, dayText(rows[at].at));
        tip.hidden = false;
        const left = x(at) + 12;
        tip.style.left = (left + tip.offsetWidth > box.right ? x(at) - tip.offsetWidth - 12 : left) + 'px';
      }
      function leave() {
        hair.setAttribute('visibility', 'hidden');
        tip.hidden = true;
        dot.setAttribute('cx', x(rows.length - 1));
        dot.setAttribute('cy', y(last.y));
      }
      chart.onpointermove = (event) => {
        const px = event.clientX - chart.getBoundingClientRect().left;
        let best = 0;
        rows.forEach((row, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
        point(best);
      };
      chart.onpointerleave = leave;
      chart.onblur = leave;
      chart.onkeydown = (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        point(at + (event.key === 'ArrowLeft' ? -1 : 1));
      };
    }
    function drawPortfolio() {
      portfolioPanel.querySelectorAll('[data-fold]').forEach((el) => {
        if (portfolioState.folds[el.dataset.fold] === false) el.open = false;
      });
      pressChoices();
      showOrders();
      drawPerf();
    }
    function refreshPortfolio(doc) {
      const next = doc.querySelector('[data-panel="portfolio"]');
      if (!next || next.innerHTML === portfolioSource) return;
      portfolioSource = next.innerHTML;
      const scrolls = Array.from(portfolioPanel.querySelectorAll('.scroll-x')).map((el) => el.scrollLeft);
      portfolioPanel.innerHTML = portfolioSource;
      applyStamps(portfolioPanel);
      drawPortfolio();
      portfolioPanel.querySelectorAll('.scroll-x').forEach((el, i) => { el.scrollLeft = scrolls[i] || 0; });
    }
    portfolioPanel.addEventListener('click', (event) => {
      const choice = event.target.closest('[data-choice]');
      const step = event.target.closest('[data-page]');
      if (choice) {
        const bar = choice.closest('[data-bar]').dataset.bar;
        portfolioState[bar] = choice.dataset.choice;
        if (bar === 'orders') portfolioState.page = 0;
        pressChoices();
        if (bar === 'orders') showOrders();
        else drawPerf();
      } else if (step) {
        portfolioState.page += Number(step.dataset.page);
        showOrders();
      }
    });
    portfolioPanel.addEventListener('toggle', (event) => {
      const id = event.target.dataset && event.target.dataset.fold;
      if (!id) return;
      portfolioState.folds[id] = event.target.open;
      try { localStorage.setItem('portfolioFolds', JSON.stringify(portfolioState.folds)); } catch (e) {}
      if (id === 'performance' && event.target.open) drawPerf();
    }, true);
    new ResizeObserver(() => drawPerf()).observe(portfolioPanel);
    drawPortfolio();`;
