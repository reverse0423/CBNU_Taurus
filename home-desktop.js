/* Tablet/desktop home. Does not change the original mobile renderers. */
(() => {
  'use strict';
  const wins = new Set(['승', '몰수승', '기권승']);
  const losses = new Set(['패', '몰수패', '기권패']);
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const rows = data => Array.isArray(data) ? data : (data?.players || data?.batters || data?.pitchers || data?.records || data?.data || []);
  const resultKind = result => wins.has(result) ? 'win' : losses.has(result) ? 'loss' : result === '무' ? 'draw' : null;

  function dateParts(game, year) {
    const parts = String(game.date || '').match(/\d+/g) || [];
    const [y, m, d] = parts.length >= 3 ? parts : [year, ...parts];
    return { year: number(y), month: number(m), day: number(d) };
  }
  function dateKey(game, year) {
    const p = dateParts(game, year);
    const time = String(game.time || '00:00').split(':');
    return p.year * 100000000 + p.month * 1000000 + p.day * 10000 + number(time[0]) * 100 + number(time[1]);
  }
  function dateText(game, year, short = false) {
    const p = dateParts(game, year);
    return `${short ? '' : p.year + '.'}${String(p.month).padStart(2, '0')}.${String(p.day).padStart(2, '0')}`;
  }
  function summarize(games, year) {
    const finished = games.filter(g => resultKind(g.result)).slice().sort((a, b) => dateKey(b, year) - dateKey(a, year));
    const w = finished.filter(g => wins.has(g.result)).length;
    const l = finished.filter(g => losses.has(g.result)).length;
    const d = finished.filter(g => g.result === '무').length;
    return { wins: w, losses: l, draws: d, total: finished.length, winRate: w + l ? w / (w + l) * 100 : null, finished, form: finished.slice(0, 5).reverse() };
  }
  function teamOPS(records) {
    const totals = records.reduce((t, r) => {
      for (const key of Object.keys(t)) t[key] += number(r[key]);
      return t;
    }, { ab: 0, hits: 0, double: 0, triple: 0, hr: 0, bb: 0, hbp: 0, sf: 0 });
    const t = totals;
    if (!records.length || !t.ab) return null;
    const totalBases = Math.max(0, t.hits - t.double - t.triple - t.hr) + 2 * t.double + 3 * t.triple + 4 * t.hr;
    return (t.hits + t.bb + t.hbp) / (t.ab + t.bb + t.hbp + t.sf) + totalBases / t.ab;
  }
  function innings(r) {
    if (number(r.outs) > 0) return number(r.outs) / 3;
    const value = String(r.innings ?? r.ip ?? 0).trim().replace('⅓', ' 1/3').replace('⅔', ' 2/3');
    const fraction = value.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (fraction) return number(fraction[1]) + number(fraction[2]) / number(fraction[3]);
    const n = number(value), whole = Math.trunc(n), decimal = n - whole;
    if (Math.abs(decimal - .1) < .001 || Math.abs(decimal - .33) < .01) return whole + 1 / 3;
    if (Math.abs(decimal - .2) < .001 || Math.abs(decimal - .67) < .01 || Math.abs(decimal - .66) < .01) return whole + 2 / 3;
    return n;
  }
  function teamERA(records) {
    const ip = records.reduce((total, r) => total + innings(r), 0);
    return ip > 0 ? records.reduce((total, r) => total + number(r.er), 0) * 7 / ip : null;
  }
  const statInfo = { hits: { label: '안타', context: '타수' }, hr: { label: '홈런', context: '타수' }, rbi: { label: '타점', context: '타수' }, so: { label: '탈삼진', context: '이닝' } };
  function statValue(r, stat) {
    return number(stat === 'rbi' ? r.RBI ?? r.rbi : stat === 'so' ? r.so ?? r.SO ?? r.k : r[stat]);
  }
  function leaders(records, stat) {
    let lastValue, rank;
    return records.slice().sort((a, b) => statValue(b, stat) - statValue(a, stat) || String(a.name).localeCompare(String(b.name), 'ko')).slice(0, 5).map((r, i) => {
      const value = statValue(r, stat);
      if (value !== lastValue) rank = i + 1;
      lastValue = value;
      const outs = Math.round(innings(r) * 3);
      return { ...r, value, rank, context: stat === 'so' ? `${Math.floor(outs / 3)}${outs % 3 ? ['','⅓','⅔'][outs % 3] : ''}` : number(r.ab) };
    });
  }
  // Expose only pure data functions to the Node regression test.
  if (typeof module !== 'undefined' && module.exports) module.exports = { summarize, teamOPS, teamERA, leaders, dateText, escape };
  if (typeof document === 'undefined') return;

  const get = id => document.getElementById(id);
  const cache = new Map();
  let started = false, schedule = {}, selectedStat = 'hits', currentBat = [], currentPitch = [], batError = false, pitchError = false, version = 0;
  function json(file, optional = false) {
    if (!cache.has(file)) cache.set(file, fetch(file, { cache: 'no-cache' }).then(async response => {
      if (optional && response.status === 404) return [];
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      return response.json();
    }).catch(error => { cache.delete(file); throw error; }));
    return cache.get(file);
  }
  function badge(game) {
    const kind = resultKind(game.result);
    const label = kind === 'win' ? '승' : kind === 'loss' ? '패' : '무';
    return `<span class="desktop-result ${kind}" title="${escape(game.date)} · ${escape(game.opponent)} · ${escape(game.result)}" aria-label="${escape(game.date)} ${escape(game.opponent)} ${escape(game.result)}">${label}</span>`;
  }
  function detailLink(game) {
    const id = game.detailId || game.id;
    const hasDetail = game.detailed === true || game.detailed === 'true' || game.detailed === 1;
    return id && hasDetail ? `detail.html?detailId=${encodeURIComponent(id)}` : null;
  }
  function renderRecent(games, year) {
    const [latest, ...rest] = games;
    if (!latest) { get('desktop-recent').innerHTML = '<p class="desktop-empty">완료된 경기 기록이 없습니다.</p>'; return; }
    const scores = String(latest.score || '').match(/^(\d+)\s*[:\-]\s*(\d+)$/);
    const score = scores ? `<span>${scores[1]}</span><i>:</i><span>${scores[2]}</span>` : '<span>—</span>';
    const detail = detailLink(latest);
    get('desktop-recent').innerHTML = `
      <article class="desktop-featured-match">
        <div class="desktop-match-meta"><time>${dateText(latest, year)}</time><span>${escape(latest.type || '')}</span></div>
        <div class="desktop-match-score"><div class="desktop-match-team">타우루스 ${badge(latest)}</div><div class="desktop-score">${score}</div><div class="desktop-match-team">${escape(latest.opponent)}</div></div>
        <div class="desktop-match-footer"><span>${escape(latest.location || '구장 미등록')}${latest.time ? ' · ' + escape(latest.time) : ''}</span>${detail ? `<a href="${detail}">상세 기록 ↗</a>` : '<span>경기 종료</span>'}</div>
      </article>
      <ul class="desktop-match-list">${rest.slice(0, 4).map(game => {
        const link = detailLink(game);
        const opponent = link ? `<a href="${link}">${escape(game.opponent)}</a>` : `<span>${escape(game.opponent)}</span>`;
        return `<li><time>${dateText(game, year, true)}</time>${opponent}<strong>${escape(game.score || '—')}</strong>${badge(game)}</li>`;
      }).join('')}</ul>`;
  }
  function renderLeaders() {
    const info = statInfo[selectedStat];
    get('desktop-leader-context').textContent = info.context;
    get('desktop-leader-stat').textContent = info.label;
    get('desktop-leader-panel').setAttribute('aria-labelledby', `desktop-tab-${selectedStat}`);
    document.querySelector('.desktop-leader-table').setAttribute('aria-label', `${get('desktop-season').value} 시즌 ${info.label} 순위`);
    const data = selectedStat === 'so' ? currentPitch : currentBat;
    const failed = selectedStat === 'so' ? pitchError : batError;
    if (!data.length) {
      get('desktop-leaders').innerHTML = `<tr><td colspan="4" class="desktop-empty">${failed ? '기록을 불러오지 못했습니다. 새로고침 후 다시 확인해주세요.' : '이 시즌의 선수 기록이 없습니다.'}</td></tr>`;
      return;
    }
    get('desktop-leaders').innerHTML = leaders(data, selectedStat).map(player => {
      const id = player.playerId ?? player.number ?? player.id;
      const name = escape(player.name || '이름 미등록');
      const label = `${name}${id != null ? `<span class="desktop-player-number">#${escape(id)}</span>` : ''}`;
      return `<tr><td>${String(player.rank).padStart(2, '0')}</td><td>${id != null ? `<a href="player.html?id=${encodeURIComponent(id)}">${label}</a>` : label}</td><td>${player.context}</td><td>${player.value}</td></tr>`;
    }).join('');
  }
  async function loadSeason(year) {
    const request = ++version;
    currentBat = []; currentPitch = []; batError = false; pitchError = false;
    const summary = summarize(schedule[year] || [], year);
    for (const key of ['wins', 'losses', 'draws']) get(`desktop-${key}`).textContent = summary[key];
    get('desktop-game-count').textContent = `${summary.total}경기 · 승률 ${summary.winRate == null ? '—' : summary.winRate.toFixed(1) + '%'}`;
    get('desktop-form').innerHTML = summary.form.map(badge).join('') || '<span>경기 없음</span>';
    get('desktop-schedule-link').href = `schedule.html?year=${encodeURIComponent(year)}`;
    get('desktop-ops').textContent = '—'; get('desktop-era').textContent = '—';
    get('desktop-season-panel').setAttribute('aria-busy', 'true');
    get('desktop-status').hidden = true;
    renderRecent(summary.finished, year);
    get('desktop-leaders').innerHTML = '<tr><td colspan="4" class="desktop-empty">기록을 불러오는 중입니다.</td></tr>';
    const results = await Promise.allSettled([json(`records_${year}.json`, true), json(`pitching_${year}.json`, true)]);
    if (request !== version) return;
    batError = results[0].status === 'rejected'; pitchError = results[1].status === 'rejected';
    currentBat = batError ? [] : rows(results[0].value);
    currentPitch = pitchError ? [] : rows(results[1].value);
    const ops = teamOPS(currentBat), era = teamERA(currentPitch);
    get('desktop-ops').textContent = ops == null ? '—' : ops.toFixed(3);
    get('desktop-era').textContent = era == null ? '—' : era.toFixed(2);
    if (batError || pitchError) { get('desktop-status').textContent = '일부 시즌 기록을 불러오지 못했습니다. 새로고침 후 다시 확인해주세요.'; get('desktop-status').hidden = false; }
    get('desktop-season-panel').setAttribute('aria-busy', 'false');
    renderLeaders();
  }
  async function start() {
    if (started) return;
    started = true;
    const tabs = [...document.querySelectorAll('.desktop-leader-tabs button')];
    function selectTab(tab) {
      selectedStat = tab.dataset.stat;
      tabs.forEach(button => { const active = button === tab; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; });
      renderLeaders();
    }
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => selectTab(tab));
      tab.addEventListener('keydown', event => {
        let next;
        if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault(); tabs[next].focus(); selectTab(tabs[next]);
      });
    });
    get('desktop-season').addEventListener('change', event => loadSeason(event.target.value));
    try {
      schedule = await json('schedule.json');
      const years = Object.keys(schedule).filter(year => /^\d{4}$/.test(year) && Array.isArray(schedule[year])).sort((a, b) => b - a);
      if (!years.length) throw new Error('No seasons');
      get('desktop-season').innerHTML = years.map(year => `<option value="${year}">${year} 시즌</option>`).join('');
      get('desktop-season').disabled = false;
      await loadSeason(years[0]);
    } catch (error) {
      console.error('Desktop home:', error);
      get('desktop-status').textContent = location.protocol === 'file:' ? 'JSON을 읽으려면 Live Server로 index.html을 열어주세요.' : '경기 일정을 불러오지 못했습니다. 새로고침 후 다시 확인해주세요.';
      get('desktop-status').hidden = false;
      get('desktop-season-panel').setAttribute('aria-busy', 'false');
      get('desktop-game-count').textContent = '시즌 기록을 불러오지 못했습니다.';
      get('desktop-recent').innerHTML = '<p class="desktop-empty">경기 일정을 확인할 수 없습니다.</p>';
      get('desktop-leaders').innerHTML = '<tr><td colspan="4" class="desktop-empty">시즌 기록을 확인할 수 없습니다.</td></tr>';
    }
  }
  function setupModeSwitch() {
    get('show-desktop-home').addEventListener('click', () => {
      document.body.classList.add('pc-mode');
      start();
      window.scrollTo(0, 0);
      get('desktop-season-heading').focus({ preventScroll: true });
    });
    get('show-original-home').addEventListener('click', () => {
      document.body.classList.remove('pc-mode');
      get('show-desktop-home').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupModeSwitch);
  else setupModeSwitch();
})();
