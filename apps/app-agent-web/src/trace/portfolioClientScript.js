/**
 * Browser script of the portfolio tab: folds, the performance graph, and order pages. Clicks are
 * handled on the panel, and every choice lives in `portfolioState`, so a refreshed panel keeps
 * what the reader had open.
 */
export const PORTFOLIO_CLIENT_SCRIPT = `const PAGE_SIZE = 25;
    const portfolioState = { span: 'all', orders: 'placed', page: 0, folds: {} };
    const portfolioPanel = document.querySelector('[data-panel="portfolio"]');
    let portfolioSource = '';
    try {
      Object.assign(portfolioState.folds, JSON.parse(localStorage.getItem('portfolioFolds') || '{}'));
    } catch (e) {}
    function pressChoices() {
      ['span', 'orders'].forEach((bar) => {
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
      // Each day: gain = account value - money put in (less money taken out); pct = gain / money put in.
      const data = JSON.parse(portfolioPanel.querySelector('[data-perf-data]').textContent);
      return data.points.slice(data.starts[portfolioState.span])
        .filter((row) => row.nav != null && row.invested > 0)
        .map((row) => ({ at: row.at, gain: row.nav - row.invested, invested: row.invested, y: (row.nav - row.invested) / row.invested }));
    }
    function signedDollars(value) {
      return (value > 0 ? '+' : value < 0 ? '-' : '') + dollars(Math.abs(value));
    }
    function shortDollars(value) {
      const abs = Math.abs(value);
      const text = abs >= 1000 ? '$' + (abs / 1000).toFixed(1) + 'k' : '$' + Math.round(abs);
      return (value > 0 ? '+' : value < 0 ? '-' : '') + text;
    }
    function gainText(row) {
      return signedDollars(row.gain) + ' (' + signedPct(row.y) + ')';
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
      const words = signedPct;
      const rows = perfRows();
      chart.replaceChildren();
      now.className = 'perf-now';
      if (rows.length < 2) {
        now.textContent = rows.length ? gainText(rows[0]) : '—';
        since.textContent = 'Not enough daily account history from Interactive Brokers for this period yet.';
        return;
      }
      const last = rows[rows.length - 1];
      now.textContent = gainText(last);
      if (last.gain) now.classList.add(last.gain > 0 ? 'up' : 'down');
      since.textContent = 'Account value, cash included, against ' + dollars(last.invested) + ' put in less money taken out. The dollar figure on each day is the gain to that day. Interactive Brokers\\u2019 Performance tab shows a time-weighted return instead, which weighs each day the same whatever the balance. Money moved in or out is worked out from the daily values and returns Interactive Brokers reports.';
      const width = chart.clientWidth;
      if (!width) return;
      const height = 260;
      const box = { left: 4, right: width - 76, top: 26, bottom: height - 40 };
      const ys = rows.map((row) => row.y).concat([0]);
      let min = Math.min.apply(null, ys);
      let max = Math.max.apply(null, ys);
      if (min === max) { min -= Math.abs(min) * 0.01 || 0.01; max += Math.abs(max) * 0.01 || 0.01; }
      // One even step per reading day, so weekends leave no gaps and every day has room for its label.
      const x = (i) => box.left + (i / (rows.length - 1)) * (box.right - box.left);
      const y = (v) => box.top + ((max - v) / (max - min)) * (box.bottom - box.top);
      const svg = svgNode('svg', { width: width, height: height });
      const ticks = [max, (max + min) / 2, min];
      ticks.forEach((tick) => {
        svg.appendChild(svgNode('line', { x1: box.left, x2: box.right, y1: y(tick), y2: y(tick), stroke: '#1d2733' }));
        svg.appendChild(svgNode('text', { x: box.right + 10, y: y(tick) + 4 }, words(tick)));
      });
      svg.appendChild(svgNode('line', { x1: box.left, x2: box.right, y1: y(0), y2: y(0), stroke: '#4a5a70' }));
      svg.appendChild(svgNode('text', { x: box.left, y: height - 6 }, dayText(rows[0].at)));
      svg.appendChild(svgNode('text', { x: box.right, y: height - 6, 'text-anchor': 'end' }, dayText(last.at)));
      const line = rows.map((row, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(row.y).toFixed(1)).join(' ');
      const base = y(0);
      svg.appendChild(svgNode('path', { d: line + ' L' + x(rows.length - 1) + ',' + base + ' L' + x(0) + ',' + base + ' Z', fill: '#5FA0FF', 'fill-opacity': '0.1' }));
      svg.appendChild(svgNode('path', { d: line, fill: 'none', stroke: '#5FA0FF', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      // The gain in dollars on each day. When days are too close for every label, every n-th day
      // from the last one shows, plus the lowest and highest days. A low point is labeled below it.
      const step = Math.max(1, Math.ceil(46 / (x(1) - x(0))));
      const gains = rows.map((row) => row.y);
      const lowest = gains.indexOf(Math.min.apply(null, gains));
      const highest = gains.indexOf(Math.max.apply(null, gains));
      rows.forEach((row, i) => {
        if ((rows.length - 1 - i) % step !== 0 && i !== lowest && i !== highest) return;
        const dip = (i === 0 || row.y < rows[i - 1].y) && (i === rows.length - 1 || row.y < rows[i + 1].y);
        svg.appendChild(svgNode('circle', { cx: x(i), cy: y(row.y), r: 2, fill: '#5FA0FF' }));
        svg.appendChild(svgNode('text', { x: x(i), y: y(row.y) + (dip ? 16 : -8), 'text-anchor': i === rows.length - 1 ? 'end' : i === 0 ? 'start' : 'middle', class: 'perf-day' }, shortDollars(row.gain)));
      });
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
        strong.textContent = gainText(rows[at]);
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
