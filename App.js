/* =========================================================
   MODO - Local-First Student Schedule & Task PWA (Part 1/2)
   ========================================================= */

const STORAGE_KEY = 'modo_app_data_v1';

const THEME_META_COLORS = {
  'light-mist': '#F5F7F6',
  'night-charcoal': '#181A1D',
  'sage-mist': '#EEF3F0',
  'dusty-rose': '#F5EFEF'
};

const WEEKDAYS_MON = ['月', '火', '水', '木', '金', '土', '日'];
const CATEGORY_LABELS = {
  school: '学校行事',
  club: '部活・試合',
  exam: '模試・塾',
  private: 'プライベート'
};

const DEFAULT_STATE = {
  settings: {
    theme: 'light-mist',
    autoTomorrowHour: 18,
    subjects: ['数Ⅱ', '数B', '物理', '化学', '言語文化', '日本史', '英語C']
  },
  // 曜日別学校持ち物 (0=月 ... 6=日)
  schoolWeeklyGear: {
    0: ['生徒手帳'],
    1: ['体育着'],
    2: [],
    3: ['体育着'],
    4: [],
    5: [],
    6: []
  },
  // 特定日追加持ち物: [{ id, date: 'YYYY-MM-DD', name, checked }]
  extraItems: [],
  // 連絡メモ: [{ id, date: 'YYYY-MM-DD', text, done }]
  memos: [],
  // 予定: [{ id, title, startDate, endDate, time, category, repeatWeekly, note }]
  events: [],
  // 課題: [{ id, subject, title, dueDate, estMinutes, progress, memo, completedAt }]
  tasks: [],
  // テスト: [{ id, type: 'regular'|'mock', title, startDate, endDate, subjects: [{ name, scope, targetScore, actualScore, subtasks: [{ id, text, done, pinned }] }], targetScore, actualScore, memo }]
  tests: [],
  // 部活
  club: {
    schedule: {
      0: '16:00〜18:30',
      1: '16:00〜18:30',
      2: 'OFF',
      3: '16:00〜18:30',
      4: '16:00〜18:30',
      5: '09:00〜13:00',
      6: 'OFF'
    },
    gearMode: 'normal', // 'normal' | 'match'
    gearTemplates: {
      normal: ['ラケット', 'シューズ', 'タオル', '水筒'],
      match: ['ラケット', 'ユニフォーム', 'シューズ', 'タオル', '水筒', 'ゼッケン', '補食']
    }
  },
  // 日付ごとのチェック状態: { 'YYYY-MM-DD': { 'school_0': true, 'club_normal_0': true } }
  dailyChecks: {}
};

let state = loadState();

// UI一時状態
const ui = {
  activeTab: 'home',
  homeDayMode: null, // 'today' | 'tomorrow' (初回に時刻判定でセット)
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(), // 0-11
  taskStatus: 'active', // 'active' | 'done'
  taskSort: 'due_heavy',
  taskDueFilter: 'all', // 'all' | 'soon' | 'overdue'
  taskWeightFilter: 'all', // 'all' | 'heavy' | 'light'
  taskSubjectFilter: 'all',
  expandedTaskIds: new Set(),
  testFilter: 'all', // 'all' | 'regular' | 'mock'
  undoSnapshot: null,
  toastTimer: null
};

/* ---------------- Storage & Cleanup ---------------- */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
      schoolWeeklyGear: { ...DEFAULT_STATE.schoolWeeklyGear, ...(parsed.schoolWeeklyGear || {}) },
      club: {
        ...DEFAULT_STATE.club,
        ...(parsed.club || {}),
        schedule: { ...DEFAULT_STATE.club.schedule, ...(parsed.club?.schedule || {}) },
        gearTemplates: { ...DEFAULT_STATE.club.gearTemplates, ...(parsed.club?.gearTemplates || {}) }
      }
    };
  } catch (e) {
    console.error('Failed to load state:', e);
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function runAutoCleanup() {
  const todayStr = toDateStr(new Date());
  const nowMs = Date.now();
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  let changed = false;

  // 1. 提出期限を過ぎており、かつ完了してから3日が経過した課題を自動削除
  const beforeTasks = state.tasks.length;
  state.tasks = state.tasks.filter((t) => {
    if (t.progress < 100 || !t.completedAt) return true;
    const isPastDue = t.dueDate && t.dueDate < todayStr;
    const isOver3Days = nowMs - t.completedAt >= THREE_DAYS_MS;
    return !(isPastDue && isOver3Days);
  });
  if (state.tasks.length !== beforeTasks) changed = true;

  // 2. 対象日を過ぎた連絡メモを自動消去
  const beforeMemos = state.memos.length;
  state.memos = state.memos.filter((m) => !m.date || m.date >= todayStr);
  if (state.memos.length !== beforeMemos) changed = true;

  if (changed) saveState();
}

/* ---------------- Date & Math Helpers ---------------- */
function toDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateStr(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(dateStr, delta) {
  const d = parseDateStr(dateStr);
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}

function diffDays(fromStr, toStr) {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

// 月曜=0 ... 日曜=6
function getMonDayIndex(dateStr) {
  const day = parseDateStr(dateStr).getDay();
  return day === 0 ? 6 : day - 1;
}

function formatShortDate(dateStr) {
  const d = parseDateStr(dateStr);
  const w = WEEKDAYS_MON[getMonDayIndex(dateStr)];
  return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
}

function calcRemainingMinutes(task) {
  const est = Number(task.estMinutes) || 0;
  const prog = Math.min(100, Math.max(0, Number(task.progress) || 0));
  return Math.round((est * (100 - prog)) / 100);
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------------- Event Query Helpers ---------------- */
function getEventsForDate(dateStr) {
  const targetDow = getMonDayIndex(dateStr);
  return state.events
    .filter((ev) => {
      const start = ev.startDate;
      const end = ev.endDate || ev.startDate;
      if (ev.repeatWeekly) {
        return dateStr >= start && getMonDayIndex(start) === targetDow;
      }
      return dateStr >= start && dateStr <= end;
    })
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
}

function getActiveUpcomingRegularTest(todayStr) {
  // 定期テスト14日前〜最終日までのテストを抽出
  const regulars = state.tests
    .filter((t) => t.type === 'regular' && t.startDate)
    .map((t) => {
      const end = t.endDate || t.startDate;
      const daysUntilStart = diffDays(todayStr, t.startDate);
      const daysUntilEnd = diffDays(todayStr, end);
      return { test: t, daysUntilStart, daysUntilEnd };
    })
    .filter((x) => x.daysUntilStart <= 14 && x.daysUntilEnd >= 0)
    .sort((a, b) => a.daysUntilStart - b.daysUntilStart);

  return regulars[0] || null;
}

/* ---------------- Theme & Global Render ---------------- */
function applyTheme(themeName) {
  document.documentElement.setAttribute('data-theme', themeName);
  const meta = document.getElementById('metaThemeColor');
  if (meta && THEME_META_COLORS[themeName]) {
    meta.setAttribute('content', THEME_META_COLORS[themeName]);
  }
  document.querySelectorAll('#themeSelector .theme-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === themeName);
  });
}

function renderAll() {
  runAutoCleanup();
  renderHome();
  renderCalendar();
  renderTasks();
  renderTests();
  renderClub();
}

/* =========================================================
   1. HOME VIEW
   ========================================================= */
function resolveInitialHomeDay() {
  const hour = new Date().getHours();
  const threshold = Number(state.settings.autoTomorrowHour);
  if (threshold >= 0 && hour >= threshold) {
    ui.homeDayMode = 'tomorrow';
  } else {
    ui.homeDayMode = 'today';
  }
}

function renderHome() {
  if (!ui.homeDayMode) resolveInitialHomeDay();

  const todayStr = toDateStr(new Date());
  const targetDate = ui.homeDayMode === 'tomorrow' ? addDays(todayStr, 1) : todayStr;
  const dow = getMonDayIndex(targetDate);

  // 上部ピル切替状態
  document.querySelectorAll('#homeDaySwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.day === ui.homeDayMode);
  });
  document.getElementById('homeDateLabel').textContent = formatShortDate(targetDate);

  // ① 予定カード（連絡メモ + 予定 + 持ち物）
  const scheduleCardHtml = buildHomeScheduleCard(targetDate, dow);

  // ② 課題カード（やらないとまずい順 + 残り合計分）
  const taskCardHtml = buildHomeTaskCard(todayStr);

  // ③ テストカード（カウントダウン + ピン留め小タスク直チェック）
  const upcomingReg = getActiveUpcomingRegularTest(todayStr);
  const testCardHtml = buildHomeTestCard(todayStr, upcomingReg);

  const container = document.getElementById('homeCardsContainer');
  // 定期テスト14日前〜最終日はテストカードを最上部に移動
  if (upcomingReg) {
    container.innerHTML = testCardHtml + scheduleCardHtml + taskCardHtml;
  } else {
    container.innerHTML = scheduleCardHtml + taskCardHtml + testCardHtml;
  }
}

function buildHomeScheduleCard(dateStr, dow) {
  // 連絡メモ（その日または未指定）
  const memos = state.memos.filter((m) => !m.date || m.date === dateStr);
  const memosHtml = memos.length
    ? `<div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">連絡メモ</span></div>
        ${memos
          .map(
            (m) => `
          <div class="memo-item">
            <input type="checkbox" data-action="dismiss-memo" data-id="${m.id}" aria-label="確認済みにする" />
            <span>${escHtml(m.text)}</span>
          </div>`
          )
          .join('')}
      </div>`
    : '';

  // 予定一覧
  const dayEvents = getEventsForDate(dateStr);
  const eventsHtml = dayEvents.length
    ? dayEvents
        .map(
          (ev) => `
        <div class="event-row">
          <span class="cat-dot cat-${ev.category || 'school'}"></span>
          <span class="event-time">${escHtml(ev.time || '終日')}</span>
          <span>${escHtml(ev.title)}</span>
        </div>`
        )
        .join('')
    : `<p class="empty-hint">登録された予定はありません</p>`;

  // 持ち物：上段（学校：曜日固定 + 特定日追加）
  const checks = state.dailyChecks[dateStr] || {};
  const schoolBase = (state.schoolWeeklyGear[dow] || []).map((name, idx) => ({
    key: `school_${idx}`,
    label: name,
    type: 'weekly'
  }));
  const schoolExtra = state.extraItems
    .filter((it) => it.date === dateStr)
    .map((it) => ({
      key: `extra_${it.id}`,
      id: it.id,
      label: it.name,
      type: 'extra',
      checked: !!it.checked
    }));

  const schoolChipsHtml =
    schoolBase.length || schoolExtra.length
      ? [
          ...schoolBase.map((item) => {
            const isChecked = !!checks[item.key];
            return `<button class="gear-check-chip ${isChecked ? 'checked' : ''}" data-action="toggle-daily-check" data-date="${dateStr}" data-key="${item.key}">
              <span>${isChecked ? '☑' : '☐'}</span><span>${escHtml(item.label)}</span>
            </button>`;
          }),
          ...schoolExtra.map((item) => {
            return `<button class="gear-check-chip ${item.checked ? 'checked' : ''}" data-action="toggle-extra-item" data-id="${item.id}">
              <span>${item.checked ? '☑' : '☐'}</span><span>${escHtml(item.label)}</span>
            </button>`;
          })
        ].join('')
      : `<span class="empty-hint">なし</span>`;

  // 持ち物：下段（部活：通常 / 試合 切替）
  const clubTime = state.club.schedule[dow] || 'OFF';
  const clubMode = state.club.gearMode || 'normal';
  const clubList = state.club.gearTemplates[clubMode] || [];
  const clubChipsHtml =
    clubTime === 'OFF'
      ? `<span class="empty-hint">部活OFF</span>`
      : clubList.length
      ? clubList
          .map((name, idx) => {
            const key = `club_${clubMode}_${idx}`;
            const isChecked = !!checks[key];
            return `<button class="gear-check-chip ${isChecked ? 'checked' : ''}" data-action="toggle-daily-check" data-date="${dateStr}" data-key="${key}">
              <span>${isChecked ? '☑' : '☐'}</span><span>${escHtml(name)}</span>
            </button>`;
          })
          .join('')
      : `<span class="empty-hint">持ち物未登録</span>`;

  return `
    <article class="card">
      <div class="card-head">
        <h2 class="card-title">予定・持ち物</h2>
        <span class="badge-pill">部活: ${escHtml(clubTime)}</span>
      </div>
      ${memosHtml}
      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">スケジュール</span></div>
        ${eventsHtml}
      </div>
      <div class="sub-block">
        <div class="sub-block-head">
          <span class="sub-block-label">学校持ち物</span>
          <button class="mini-icon-btn" data-action="edit-school-gear" title="曜日ごとの学校持ち物を編集">✎</button>
        </div>
        <div class="gear-chips-wrap">${schoolChipsHtml}</div>

        <div class="sub-block-head" style="margin-top:10px;">
          <span class="sub-block-label">部活持ち物</span>
          <div class="pill-switch small">
            <button class="pill-btn ${clubMode === 'normal' ? 'active' : ''}" data-action="set-club-gear-mode" data-mode="normal">通常</button>
            <button class="pill-btn ${clubMode === 'match' ? 'active' : ''}" data-action="set-club-gear-mode" data-mode="match">試合</button>
          </div>
        </div>
        <div class="gear-chips-wrap">${clubChipsHtml}</div>
      </div>
    </article>
  `;
}

function buildHomeTaskCard(todayStr) {
  const tomorrowStr = addDays(todayStr, 1);
  const threeDaysStr = addDays(todayStr, 3);

  // やらないとまずい順：期限切れ ＞ 今日・明日締切 ＞ 3日以内締切かつ残り60分以上
  const urgentTasks = state.tasks
    .filter((t) => t.progress < 100)
    .map((t) => {
      const rem = calcRemainingMinutes(t);
      let priority = 99;
      if (t.dueDate && t.dueDate < todayStr) priority = 1;
      else if (t.dueDate && t.dueDate <= tomorrowStr) priority = 2;
      else if (t.dueDate && t.dueDate <= threeDaysStr && rem >= 60) priority = 3;
      return { task: t, rem, priority };
    })
    .filter((x) => x.priority < 99)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if ((a.task.dueDate || '9999') !== (b.task.dueDate || '9999')) {
        return (a.task.dueDate || '9999').localeCompare(b.task.dueDate || '9999');
      }
      return b.rem - a.rem;
    });

  const totalRemMin = urgentTasks.reduce((sum, x) => sum + x.rem, 0);

  const listHtml = urgentTasks.length
    ? `<div class="task-flat-list">${urgentTasks.map((x) => renderTaskItemHtml(x.task, todayStr, true)).join('')}</div>`
    : `<p class="empty-hint">今すぐ優先すべき重い課題はありません</p>`;

  return `
    <article class="card">
      <div class="card-head">
        <h2 class="card-title">優先課題</h2>
        <span class="badge-pill ${totalRemMin > 0 ? 'urgent' : ''}">残り合計 ${totalRemMin}分</span>
      </div>
      ${listHtml}
    </article>
  `;
}

function buildHomeTestCard(todayStr, upcomingReg) {
  // 直近のテスト（定期テスト優先、なければ次の模試）
  let targetTest = upcomingReg ? upcomingReg.test : null;
  if (!targetTest) {
    const nextTests = state.tests
      .filter((t) => (t.endDate || t.startDate) >= todayStr)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    targetTest = nextTests[0] || null;
  }

  if (!targetTest) {
    return `
      <article class="card">
        <div class="card-head">
          <h2 class="card-title">テスト</h2>
          <span class="empty-hint">予定なし</span>
        </div>
      </article>
    `;
  }

  const diff = diffDays(todayStr, targetTest.startDate);
  const countLabel =
    diff > 0 ? `あと ${diff}日` : diff === 0 ? '本日開始' : 'テスト期間中';

  // ピン留めされた小タスクを抽出
  const pinnedSubtasks = [];
  if (targetTest.type === 'regular' && Array.isArray(targetTest.subjects)) {
    targetTest.subjects.forEach((subj, sIdx) => {
      (subj.subtasks || []).forEach((st) => {
        if (st.pinned) {
          pinnedSubtasks.push({ subjName: subj.name, sIdx, st });
        }
      });
    });
  }

  const pinnedHtml = pinnedSubtasks.length
    ? `<div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">ピン留め小タスク</span></div>
        ${pinnedSubtasks
          .map(
            ({ subjName, sIdx, st }) => `
          <label class="subtask-row ${st.done ? 'done' : ''}">
            <input type="checkbox" ${st.done ? 'checked' : ''} data-action="toggle-test-subtask" data-test-id="${targetTest.id}" data-sidx="${sIdx}" data-st-id="${st.id}" />
            <span class="subject-tag">${escHtml(subjName)}</span>
            <span>${escHtml(st.text)}</span>
          </label>`
          )
          .join('')}
      </div>`
    : `<p class="empty-hint">テストタブから小タスクをピン留めするとここに表示されます</p>`;

  return `
    <article class="card">
      <div class="card-head">
        <h2 class="card-title">${escHtml(targetTest.title)}</h2>
        <span class="test-countdown-badge">${countLabel}</span>
      </div>
      ${pinnedHtml}
    </article>
  `;
}

/* =========================================================
   2. CALENDAR VIEW
   ========================================================= */
function renderCalendar() {
  const year = ui.calYear;
  const month = ui.calMonth;
  document.getElementById('calMonthTitle').textContent = `${year}年 ${month + 1}月`;

  const firstDay = new Date(year, month, 1);
  const startDow = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // 月曜始まり
  const gridStart = new Date(year, month, 1 - startDow);
  const todayStr = toDateStr(new Date());

  // 定期テスト期間判定用
  const regularTests = state.tests.filter((t) => t.type === 'regular' && t.startDate);

  let cellsHtml = '';
  for (let i = 0; i < 42; i++) {
    const cur = new Date(gridStart);
    cur.setDate(gridStart.getDate() + i);
    const dateStr = toDateStr(cur);
    const isOtherMonth = cur.getMonth() !== month;
    const isToday = dateStr === todayStr;

    const isTestPeriod = regularTests.some((t) => {
      const end = t.endDate || t.startDate;
      return dateStr >= t.startDate && dateStr <= end;
    });

    const dayEvents = getEventsForDate(dateStr);
    const dayTasks = state.tasks.filter((t) => t.dueDate === dateStr && t.progress < 100);
    const dayMocks = state.tests.filter((t) => t.type === 'mock' && t.startDate === dateStr);

    // 短い文字ラベル（最大2件）
    const labels = [
      ...dayEvents.map((e) => e.title),
      ...dayMocks.map((m) => m.title)
    ].slice(0, 2);

    const labelsHtml = labels
      .map((txt) => `<div class="cal-label-pill">${escHtml(txt)}</div>`)
      .join('');

    // 色ドット
    const dots = [];
    if (dayEvents.length) dots.push(`<span class="cat-dot cat-${dayEvents[0].category || 'school'}"></span>`);
    if (dayTasks.length) dots.push(`<span class="cat-dot" style="background:var(--danger);"></span>`);
    if (dayMocks.length) dots.push(`<span class="cat-dot cat-exam"></span>`);

    cellsHtml += `
      <button class="cal-cell ${isOtherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isTestPeriod ? 'test-period' : ''}"
              data-action="open-cal-day" data-date="${dateStr}">
        <span class="cal-day-num">${cur.getDate()}</span>
        ${labelsHtml}
        <div class="cal-dots-row">${dots.join('')}</div>
      </button>
    `;
  }

  document.getElementById('calGrid').innerHTML = cellsHtml;
}

function exportMonthIcs() {
  const year = ui.calYear;
  const month = ui.calMonth;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MODO//Student Planner//JP',
    'CALSCALE:GREGORIAN'
  ];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = toDateStr(new Date(year, month, d));
    const compactDate = dateStr.replace(/-/g, '');
    const nextCompact = addDays(dateStr, 1).replace(/-/g, '');

    getEventsForDate(dateStr).forEach((ev) => {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:modo-ev-${ev.id}-${compactDate}@modo.local`);
      lines.push(`DTSTAMP:${compactDate}T000000Z`);
      if (ev.time && /^\d{2}:\d{2}$/.test(ev.time)) {
        const hhmm = ev.time.replace(':', '') + '00';
        lines.push(`DTSTART:${compactDate}T${hhmm}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${compactDate}`);
        lines.push(`DTEND;VALUE=DATE:${nextCompact}`);
      }
      lines.push(`SUMMARY:${ev.title}`);
      if (ev.note) lines.push(`DESCRIPTION:${ev.note.replace(/\n/g, '\\n')}`);
      lines.push('END:VEVENT');
    });
  }

  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MODO_${year}_${String(month + 1).padStart(2, '0')}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('今月の予定を.icsで書き出しました');
}/* =========================================================
   MODO - Local-First Student Schedule & Task PWA (Part 2/2)
   ========================================================= */

/* =========================================================
   3. TASKS VIEW
   ========================================================= */
function renderTasks() {
  const todayStr = toDateStr(new Date());
  const tomorrowStr = addDays(todayStr, 1);

  // ステータス切替ピル
  document.querySelectorAll('#taskStatusSwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === ui.taskStatus);
  });

  // 教科フィルタチップ生成
  const subjContainer = document.getElementById('taskSubjectFilters');
  const subjList = ['all', ...state.settings.subjects];
  subjContainer.innerHTML = subjList
    .map(
      (s) => `
      <button class="filter-chip ${ui.taskSubjectFilter === s ? 'active' : ''}"
              data-action="filter-task-subject" data-subject="${escHtml(s)}">
        ${s === 'all' ? '全教科' : escHtml(s)}
      </button>`
    )
    .join('');

  // 絞り込み
  let filtered = state.tasks.filter((t) => {
    const isDone = t.progress >= 100;
    if (ui.taskStatus === 'active' && isDone) return false;
    if (ui.taskStatus === 'done' && !isDone) return false;

    if (ui.taskSubjectFilter !== 'all' && t.subject !== ui.taskSubjectFilter) return false;

    if (ui.taskDueFilter === 'soon') {
      if (!t.dueDate || t.dueDate > tomorrowStr) return false;
    } else if (ui.taskDueFilter === 'overdue') {
      if (!t.dueDate || t.dueDate >= todayStr) return false;
    }

    const rem = calcRemainingMinutes(t);
    if (ui.taskWeightFilter === 'heavy' && rem < 30) return false;
    if (ui.taskWeightFilter === 'light' && rem > 15) return false;

    return true;
  });

  // 並び替え
  filtered.sort((a, b) => {
    const remA = calcRemainingMinutes(a);
    const remB = calcRemainingMinutes(b);
    if (ui.taskSort === 'heavy') return remB - remA;
    if (ui.taskSort === 'light') return remA - remB;
    if (ui.taskSort === 'low_progress') return a.progress - b.progress;
    // デフォルト: 提出期限順 -> 残り時間が長い順
    const dueA = a.dueDate || '9999-12-31';
    const dueB = b.dueDate || '9999-12-31';
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    return remB - remA;
  });

  const container = document.getElementById('taskListContainer');
  if (!filtered.length) {
    container.innerHTML = `<div class="card"><p class="empty-hint" style="text-align:center;">該当する課題はありません</p></div>`;
    return;
  }

  container.innerHTML = filtered.map((t) => renderTaskItemHtml(t, todayStr, false)).join('');
}

function renderTaskItemHtml(task, todayStr, isInHome) {
  const isDone = task.progress >= 100;
  const rem = calcRemainingMinutes(task);
  const isExpanded = ui.expandedTaskIds.has(task.id);

  let dueLabel = '期限なし';
  let dueClass = '';
  if (task.dueDate) {
    const diff = diffDays(todayStr, task.dueDate);
    if (diff < 0) {
      dueLabel = `${Math.abs(diff)}日超過 (${formatShortDate(task.dueDate)})`;
      dueClass = 'overdue';
    } else if (diff === 0) {
      dueLabel = '今日まで';
      dueClass = 'soon';
    } else if (diff === 1) {
      dueLabel = '明日まで';
      dueClass = 'soon';
    } else {
      dueLabel = `${formatShortDate(task.dueDate)} (あと${diff}日)`;
    }
  }

  const accordionHtml = isExpanded
    ? `
      <div class="task-accordion" onclick="event.stopPropagation()">
        ${task.memo ? `<div class="task-memo-text">${escHtml(task.memo)}</div>` : ''}
        <div class="progress-slider-row">
          <span class="sub-block-label">進捗</span>
          <input type="range" min="0" max="100" step="5" value="${task.progress}"
                 data-action="slide-task-progress" data-id="${task.id}" />
          <span class="task-rem-min" style="min-width:38px;text-align:right;">${task.progress}%</span>
        </div>
        <div class="task-action-btns">
          <button class="chip-btn" data-action="edit-task" data-id="${task.id}">編集</button>
          <button class="chip-btn" data-action="dup-task" data-id="${task.id}">複製</button>
          <button class="chip-btn danger" data-action="del-task" data-id="${task.id}">削除</button>
        </div>
      </div>`
    : '';

  return `
    <div class="task-card ${isInHome ? 'in-home' : ''}" data-action="toggle-task-expand" data-id="${task.id}">
      <div class="task-main-row">
        <button class="task-check-circle ${isDone ? 'done' : ''}"
                data-action="toggle-task-done" data-id="${task.id}" aria-label="完了切替">
          ${isDone ? '✓' : ''}
        </button>
        <div class="task-info">
          <div class="task-top-meta">
            <span class="subject-tag">${escHtml(task.subject || 'その他')}</span>
            <span class="due-tag ${dueClass}">${dueLabel}</span>
          </div>
          <div class="task-title-text" style="${isDone ? 'text-decoration:line-through;opacity:0.6;' : ''}">
            ${escHtml(task.title)}
          </div>
        </div>
        <div class="task-time-box">
          <span class="task-rem-min">残${rem}分</span>
          <span class="task-pct-label">${task.progress}% / ${task.estMinutes}分</span>
        </div>
      </div>
      <div class="mini-progress-bar">
        <div class="mini-progress-fill" style="width:${task.progress}%"></div>
      </div>
      ${accordionHtml}
    </div>
  `;
}

/* =========================================================
   4. TESTS VIEW
   ========================================================= */
function renderTests() {
  document.querySelectorAll('#testFilterSwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === ui.testFilter);
  });

  const todayStr = toDateStr(new Date());
  const filtered = state.tests
    .filter((t) => ui.testFilter === 'all' || t.type === ui.testFilter)
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));

  const container = document.getElementById('testListContainer');
  if (!filtered.length) {
    container.innerHTML = `<div class="card"><p class="empty-hint" style="text-align:center;">右上の「＋ テスト追加」から定期テストや模試を登録できます</p></div>`;
    return;
  }

  container.innerHTML = filtered
    .map((test) => {
      const diff = diffDays(todayStr, test.startDate);
      const endDiff = diffDays(todayStr, test.endDate || test.startDate);
      let badgeText = formatShortDate(test.startDate);
      if (diff > 0) badgeText = `あと ${diff}日`;
      else if (endDiff >= 0) badgeText = '実施中';
      else badgeText = '終了';

      const dateRange =
        test.endDate && test.endDate !== test.startDate
          ? `${formatShortDate(test.startDate)} 〜 ${formatShortDate(test.endDate)}`
          : formatShortDate(test.startDate);

      if (test.type === 'regular') {
        const subjGrid = (test.subjects || [])
          .map((s, idx) => {
            const totalSt = (s.subtasks || []).length;
            const doneSt = (s.subtasks || []).filter((x) => x.done).length;
            const scoreTxt =
              s.actualScore !== '' && s.actualScore != null
                ? `結果 ${s.actualScore}点`
                : s.targetScore !== '' && s.targetScore != null
                ? `目標 ${s.targetScore}点`
                : '点数未設定';
            return `
              <button class="test-subj-tile" data-action="open-test-subject" data-test-id="${test.id}" data-sidx="${idx}">
                <div class="test-subj-name">${escHtml(s.name)}</div>
                <div class="test-subj-meta">${scoreTxt} ・ タスク ${doneSt}/${totalSt}</div>
              </button>`;
          })
          .join('');

        return `
          <article class="card">
            <div class="card-head">
              <div>
                <span class="subject-tag">定期テスト</span>
                <h3 class="card-title" style="margin-left:4px;">${escHtml(test.title)}</h3>
                <div class="sub-text" style="margin:2px 0 0;">${dateRange}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="test-countdown-badge">${badgeText}</span>
                <button class="mini-icon-btn" data-action="del-test" data-id="${test.id}" title="削除">🗑</button>
              </div>
            </div>
            <div class="test-subject-grid">${subjGrid}</div>
          </article>
        `;
      } else {
        // 模試（シンプル構成）
        return `
          <article class="card">
            <div class="card-head">
              <div>
                <span class="subject-tag">模試</span>
                <h3 class="card-title" style="margin-left:4px;">${escHtml(test.title)}</h3>
                <div class="sub-text" style="margin:2px 0 0;">${dateRange}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="test-countdown-badge">${badgeText}</span>
                <button class="mini-icon-btn" data-action="edit-mock-test" data-id="${test.id}" title="編集">✎</button>
                <button class="mini-icon-btn" data-action="del-test" data-id="${test.id}" title="削除">🗑</button>
              </div>
            </div>
            <div class="sub-block">
              <div class="row-between">
                <span class="sub-block-label">目標点：${test.targetScore || '-'} / 結果点：${test.actualScore || '-'}</span>
              </div>
              ${test.memo ? `<p class="sub-text" style="margin:6px 0 0;white-space:pre-wrap;">${escHtml(test.memo)}</p>` : ''}
            </div>
          </article>
        `;
      }
    })
    .join('');
}

/* =========================================================
   5. CLUB VIEW
   ========================================================= */
function renderClub() {
  // 曜日別スケジュール
  const schedEl = document.getElementById('clubScheduleList');
  schedEl.innerHTML = WEEKDAYS_MON.map((dayName, idx) => {
    const val = state.club.schedule[idx] || '';
    const isOff = val === 'OFF';
    return `
      <div class="club-day-row">
        <span class="club-day-name">${dayName}</span>
        <input type="text" class="club-day-input" value="${escHtml(val)}"
               data-action="change-club-sched" data-dow="${idx}" placeholder="例: 16:00〜18:30" />
        <button class="chip-btn ${isOff ? 'primary' : ''}" data-action="toggle-club-off" data-dow="${idx}">OFF</button>
      </div>
    `;
  }).join('');

  // 持ち物テンプレート
  const mode = state.club.gearMode || 'normal';
  document.querySelectorAll('#clubGearModeSwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  const list = state.club.gearTemplates[mode] || [];
  const gearEl = document.getElementById('clubGearList');
  gearEl.innerHTML = list.length
    ? list
        .map(
          (item, idx) => `
        <div class="checklist-edit-row">
          <span>${escHtml(item)}</span>
          <button class="mini-icon-btn" data-action="del-club-gear" data-idx="${idx}" aria-label="削除">✕</button>
        </div>`
        )
        .join('')
    : `<p class="empty-hint">持ち物が登録されていません</p>`;
}

/* =========================================================
   6. SETTINGS RENDER
   ========================================================= */
function renderSettings() {
  document.getElementById('autoTomorrowHourSelect').value = String(state.settings.autoTomorrowHour);

  const subjEl = document.getElementById('settingsSubjectList');
  subjEl.innerHTML = state.settings.subjects
    .map(
      (s, idx) => `
      <span class="manage-chip">
        <span>${escHtml(s)}</span>
        <button data-action="del-subject" data-idx="${idx}" aria-label="削除">✕</button>
      </span>`
    )
    .join('');
}

/* =========================================================
   7. BOTTOM SHEETS & FORMS
   ========================================================= */
function closeAllSheets() {
  document.getElementById('quickAddBtn').classList.remove('open');
  document.getElementById('quickAddBackdrop').classList.add('hidden');
  document.getElementById('quickAddSheet').classList.add('hidden');
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('dynamicSheet').classList.add('hidden');
  document.getElementById('settingsModal').classList.add('hidden');
}

function openQuickAddSheet() {
  closeAllSheets();
  document.getElementById('quickAddBtn').classList.add('open');
  document.getElementById('quickAddBackdrop').classList.remove('hidden');
  document.getElementById('quickAddSheet').classList.remove('hidden');
}

function openDynamicSheet(title, bodyHtml) {
  closeAllSheets();
  document.getElementById('dynamicSheetTitle').textContent = title;
  document.getElementById('dynamicSheetBody').innerHTML = bodyHtml;
  document.getElementById('modalBackdrop').classList.remove('hidden');
  document.getElementById('dynamicSheet').classList.remove('hidden');
}

function openSettingsModal() {
  closeAllSheets();
  renderSettings();
  document.getElementById('modalBackdrop').classList.remove('hidden');
  document.getElementById('settingsModal').classList.remove('hidden');
}

// --- フォーム①：課題作成・編集 ---
function openTaskForm(editId = null, defaultDate = '') {
  const existing = editId ? state.tasks.find((t) => t.id === editId) : null;
  const subjects = state.settings.subjects;
  const defaultSubj = existing ? existing.subject : subjects[0] || 'その他';

  const subjOptions = [...subjects, 'その他']
    .map((s) => `<option value="${escHtml(s)}" ${s === defaultSubj ? 'selected' : ''}>${escHtml(s)}</option>`)
    .join('');

  const html = `
    <form id="taskForm" class="form-stack" data-edit-id="${existing ? existing.id : ''}">
      <div class="form-group">
        <label>教科</label>
        <select name="subject">${subjOptions}</select>
      </div>
      <div class="form-group">
        <label>課題名</label>
        <input type="text" name="title" required placeholder="例：4STEP p.32〜35" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>提出期限</label>
          <input type="date" name="dueDate" value="${escHtml(existing?.dueDate || defaultDate)}" />
        </div>
        <div class="form-group">
          <label>予想所要時間（分）</label>
          <input type="number" name="estMinutes" min="5" step="5" required value="${existing ? existing.estMinutes : 30}" />
        </div>
      </div>
      <div class="form-group">
        <label>小さなメモ（任意）</label>
        <textarea name="memo" rows="2" placeholder="提出場所や範囲の補足など">${escHtml(existing?.memo || '')}</textarea>
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '更新する' : '課題を追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '課題を編集' : '新しい課題', html);
}

// --- フォーム②：予定作成・編集 ---
function openEventForm(editId = null, defaultDate = toDateStr(new Date())) {
  const existing = editId ? state.events.find((e) => e.id === editId) : null;
  const html = `
    <form id="eventForm" class="form-stack" data-edit-id="${existing ? existing.id : ''}">
      <div class="form-group">
        <label>予定タイトル</label>
        <input type="text" name="title" required placeholder="例：練習試合、三者面談" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>開始日</label>
          <input type="date" name="startDate" required value="${escHtml(existing?.startDate || defaultDate)}" />
        </div>
        <div class="form-group">
          <label>終了日（複数日なら）</label>
          <input type="date" name="endDate" value="${escHtml(existing?.endDate || existing?.startDate || defaultDate)}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>時間（任意）</label>
          <input type="time" name="time" value="${escHtml(existing?.time || '')}" />
        </div>
        <div class="form-group">
          <label>カテゴリ</label>
          <select name="category">
            ${Object.entries(CATEGORY_LABELS)
              .map(([k, v]) => `<option value="${k}" ${(existing?.category || 'school') === k ? 'selected' : ''}>${v}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;">
        <input type="checkbox" name="repeatWeekly" ${existing?.repeatWeekly ? 'checked' : ''} />
        毎週この曜日に繰り返す
      </label>
      <div class="form-group">
        <label>メモ（任意）</label>
        <input type="text" name="note" placeholder="集合場所や持ち物など" value="${escHtml(existing?.note || '')}" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '更新する' : '予定を追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '予定を編集' : '新しい予定', html);
}

// --- フォーム③：特定日持ち物追加 ---
function openExtraItemForm(defaultDate = toDateStr(new Date())) {
  const html = `
    <form id="extraItemForm" class="form-stack">
      <div class="form-group">
        <label>日付</label>
        <input type="date" name="date" required value="${escHtml(defaultDate)}" />
      </div>
      <div class="form-group">
        <label>持ち物名</label>
        <input type="text" name="name" required placeholder="例：エプロン、関数電卓、提出封筒" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">持ち物を追加</button>
    </form>
  `;
  openDynamicSheet('特定日の持ち物を追加', html);
}

// --- フォーム④：連絡メモ追加 ---
function openMemoForm(defaultDate = toDateStr(new Date())) {
  const html = `
    <form id="memoForm" class="form-stack">
      <div class="form-group">
        <label>対象日（過ぎると自動消去）</label>
        <input type="date" name="date" required value="${escHtml(defaultDate)}" />
      </div>
      <div class="form-group">
        <label>連絡内容</label>
        <input type="text" name="text" required placeholder="例：朝のHRで調査書回収" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">連絡メモを追加</button>
    </form>
  `;
  openDynamicSheet('連絡メモを追加', html);
}

// --- モーダル：曜日ごとの学校持ち物編集 ---
function openSchoolWeeklyGearEditor() {
  const rowsHtml = WEEKDAYS_MON.map((dayName, dow) => {
    const items = state.schoolWeeklyGear[dow] || [];
    return `
      <div class="sub-block">
        <div class="sub-block-head">
          <span class="sub-block-label">${dayName}曜日</span>
        </div>
        <div class="chip-manage-wrap" style="margin-bottom:6px;">
          ${
            items.length
              ? items
                  .map(
                    (it, idx) => `
                  <span class="manage-chip">
                    <span>${escHtml(it)}</span>
                    <button type="button" data-action="del-school-gear" data-dow="${dow}" data-idx="${idx}">✕</button>
                  </span>`
                  )
                  .join('')
              : `<span class="empty-hint">登録なし</span>`
          }
        </div>
        <form class="inline-add-form" data-action="add-school-gear" data-dow="${dow}">
          <input type="text" name="itemName" placeholder="${dayName}曜の持ち物を追加" required />
          <button type="submit" class="chip-btn primary">追加</button>
        </form>
      </div>
    `;
  }).join('');

  openDynamicSheet('曜日ごとの学校持ち物', `<div class="form-stack">${rowsHtml}</div>`);
}

// --- モーダル：カレンダー日付詳細ボトムシート ---
function openCalendarDaySheet(dateStr) {
  const dow = getMonDayIndex(dateStr);
  const events = getEventsForDate(dateStr);
  const tasks = state.tasks.filter((t) => t.dueDate === dateStr);
  const memos = state.memos.filter((m) => m.date === dateStr);
  const clubTime = state.club.schedule[dow] || 'OFF';

  const html = `
    <div class="form-stack">
      <div class="row-between">
        <span class="badge-pill">部活：${escHtml(clubTime)}</span>
        <div style="display:flex;gap:6px;">
          <button class="chip-btn primary" data-action="cal-add-event" data-date="${dateStr}">＋予定</button>
          <button class="chip-btn" data-action="cal-add-task" data-date="${dateStr}">＋課題</button>
          <button class="chip-btn" data-action="cal-add-item" data-date="${dateStr}">＋持ち物</button>
        </div>
      </div>

      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">予定</span></div>
        ${
          events.length
            ? events
                .map(
                  (ev) => `
                <div class="event-row" style="justify-content:space-between;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <span class="cat-dot cat-${ev.category || 'school'}"></span>
                    <span class="event-time">${escHtml(ev.time || '終日')}</span>
                    <span>${escHtml(ev.title)}</span>
                  </div>
                  <div style="display:flex;gap:4px;">
                    <button class="mini-icon-btn" data-action="export-single-ics" data-id="${ev.id}" title=".ics">📅</button>
                    <button class="mini-icon-btn" data-action="edit-event" data-id="${ev.id}" title="編集">✎</button>
                    <button class="mini-icon-btn" data-action="del-event" data-id="${ev.id}" title="削除">🗑</button>
                  </div>
                </div>`
                )
                .join('')
            : `<p class="empty-hint">予定なし</p>`
        }
      </div>

      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">この日が締切の課題</span></div>
        ${
          tasks.length
            ? tasks.map((t) => renderTaskItemHtml(t, toDateStr(new Date()), true)).join('')
            : `<p class="empty-hint">締切課題なし</p>`
        }
      </div>

      ${
        memos.length
          ? `<div class="sub-block">
              <div class="sub-block-head"><span class="sub-block-label">連絡メモ</span></div>
              ${memos.map((m) => `<div class="memo-item"><span>${escHtml(m.text)}</span></div>`).join('')}
            </div>`
          : ''
      }
    </div>
  `;
  openDynamicSheet(`${formatShortDate(dateStr)} の詳細`, html);
}

function exportSingleEventIcs(eventId) {
  const ev = state.events.find((e) => e.id === eventId);
  if (!ev) return;
  const compactDate = ev.startDate.replace(/-/g, '');
  const nextCompact = addDays(ev.endDate || ev.startDate, 1).replace(/-/g, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MODO//Student Planner//JP',
    'BEGIN:VEVENT',
    `UID:modo-ev-${ev.id}@modo.local`,
    `DTSTAMP:${compactDate}T000000Z`,
    ev.time && /^\d{2}:\d{2}$/.test(ev.time)
      ? `DTSTART:${compactDate}T${ev.time.replace(':', '')}00`
      : `DTSTART;VALUE=DATE:${compactDate}\r\nDTEND;VALUE=DATE:${nextCompact}`,
    `SUMMARY:${ev.title}`,
    ev.note ? `DESCRIPTION:${ev.note.replace(/\n/g, '\\n')}` : '',
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean);

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ev.title}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('予定を.icsで書き出しました');
}

// --- フォーム⑤：テスト追加（定期テスト / 模試） ---
function openAddTestForm() {
  const subjectsHtml = state.settings.subjects
    .map(
      (s) => `
      <label class="selectable-chip selected" data-action="toggle-subj-chip">
        <input type="checkbox" name="subjects" value="${escHtml(s)}" checked hidden />
        ${escHtml(s)}
      </label>`
    )
    .join('');

  const html = `
    <form id="addTestForm" class="form-stack">
      <div class="form-group">
        <label>種別</label>
        <select name="type" id="newTestTypeSelect">
          <option value="regular">定期テスト（教科・範囲・小タスク管理）</option>
          <option value="mock">模試（日程・目標点・結果点メモ）</option>
        </select>
      </div>
      <div class="form-group">
        <label>テスト名称</label>
        <input type="text" name="title" required placeholder="例：学年末考査 / 全統記述模試" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>開始日</label>
          <input type="date" name="startDate" required value="${toDateStr(new Date())}" />
        </div>
        <div class="form-group" id="testEndDateGroup">
          <label>終了日</label>
          <input type="date" name="endDate" value="${toDateStr(new Date())}" />
        </div>
      </div>
      <div class="form-group" id="testSubjectsGroup">
        <label>受験する教科を選択（タップでON/OFF）</label>
        <div class="chip-select-wrap">${subjectsHtml}</div>
      </div>
      <div id="mockFieldsGroup" class="form-stack hidden">
        <div class="form-row-2">
          <div class="form-group">
            <label>目標点</label>
            <input type="text" name="targetScore" placeholder="例：650点" />
          </div>
          <div class="form-group">
            <label>結果点</label>
            <input type="text" name="actualScore" placeholder="実施後に入力" />
          </div>
        </div>
        <div class="form-group">
          <label>自己採点・振り返りメモ</label>
          <textarea name="memo" rows="2"></textarea>
        </div>
      </div>
      <button type="submit" class="primary-pill-btn full-width">テストを登録</button>
    </form>
  `;
  openDynamicSheet('テストを追加', html);
}

// --- モーダル：定期テスト教科別詳細（範囲・目標/結果点・小タスク） ---
function openTestSubjectDetail(testId, sIdx) {
  const test = state.tests.find((t) => t.id === testId);
  if (!test || !test.subjects?.[sIdx]) return;
  const subj = test.subjects[sIdx];

  const subtasksHtml = (subj.subtasks || []).length
    ? subj.subtasks
        .map(
          (st) => `
        <div class="subtask-row ${st.done ? 'done' : ''}" style="justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:8px;flex:1;">
            <input type="checkbox" ${st.done ? 'checked' : ''}
                   data-action="toggle-test-subtask" data-test-id="${test.id}" data-sidx="${sIdx}" data-st-id="${st.id}" />
            <span>${escHtml(st.text)}</span>
          </label>
          <div style="display:flex;gap:4px;">
            <button type="button" class="chip-btn ${st.pinned ? 'primary' : ''}"
                    data-action="pin-test-subtask" data-test-id="${test.id}" data-sidx="${sIdx}" data-st-id="${st.id}">
              ${st.pinned ? '📌ホーム表示中' : 'ピン留め'}
            </button>
            <button type="button" class="mini-icon-btn"
                    data-action="del-test-subtask" data-test-id="${test.id}" data-sidx="${sIdx}" data-st-id="${st.id}">✕</button>
          </div>
        </div>`
        )
        .join('')
    : `<p class="empty-hint">小タスクはまだありません</p>`;

  const html = `
    <div class="form-stack">
      <form id="testSubjectMetaForm" class="form-stack" data-test-id="${test.id}" data-sidx="${sIdx}">
        <div class="form-group">
          <label>試験範囲メモ</label>
          <textarea name="scope" rows="2" placeholder="例：教科書 p.40〜78、リードα 12〜45">${escHtml(subj.scope || '')}</textarea>
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label>目標点</label>
            <input type="number" name="targetScore" placeholder="85" value="${escHtml(subj.targetScore ?? '')}" />
          </div>
          <div class="form-group">
            <label>結果点</label>
            <input type="number" name="actualScore" placeholder="実施後に入力" value="${escHtml(subj.actualScore ?? '')}" />
          </div>
        </div>
        <button type="submit" class="chip-btn primary">範囲・点数を保存</button>
      </form>

      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">やること小タスク（ピン留めでホームに表示）</span></div>
        <div style="margin-bottom:8px;">${subtasksHtml}</div>
        <form id="addTestSubtaskForm" class="inline-add-form" data-test-id="${test.id}" data-sidx="${sIdx}">
          <input type="text" name="text" placeholder="例：ワーク2周目" required />
          <button type="submit" class="chip-btn primary">追加</button>
        </form>
      </div>
    </div>
  `;
  openDynamicSheet(`${test.title} - ${subj.name}`, html);
}

// --- モーダル：模試編集 ---
function openMockTestEdit(testId) {
  const test = state.tests.find((t) => t.id === testId);
  if (!test) return;
  const html = `
    <form id="editMockForm" class="form-stack" data-id="${test.id}">
      <div class="form-group">
        <label>模試名称</label>
        <input type="text" name="title" required value="${escHtml(test.title)}" />
      </div>
      <div class="form-group">
        <label>実施日</label>
        <input type="date" name="startDate" required value="${escHtml(test.startDate)}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>目標点</label>
          <input type="text" name="targetScore" value="${escHtml(test.targetScore || '')}" />
        </div>
        <div class="form-group">
          <label>結果点</label>
          <input type="text" name="actualScore" value="${escHtml(test.actualScore || '')}" />
        </div>
      </div>
      <div class="form-group">
        <label>自己採点・メモ</label>
        <textarea name="memo" rows="3">${escHtml(test.memo || '')}</textarea>
      </div>
      <button type="submit" class="primary-pill-btn full-width">保存する</button>
    </form>
  `;
  openDynamicSheet('模試を編集', html);
}

/* =========================================================
   8. TOAST (3s UNDO)
   ========================================================= */
function showToast(message, undoCallback = null) {
  const toastEl = document.getElementById('toast');
  const msgEl = document.getElementById('toastMessage');
  const undoBtn = document.getElementById('toastUndoBtn');

  msgEl.textContent = message;
  ui.undoSnapshot = undoCallback;

  if (undoCallback) {
    undoBtn.classList.remove('hidden');
  } else {
    undoBtn.classList.add('hidden');
  }

  toastEl.classList.remove('hidden');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
    ui.undoSnapshot = null;
  }, 3000);
}

/* =========================================================
   9. EVENT LISTENERS & DELEGATION
   ========================================================= */
function initApp() {
  applyTheme(state.settings.theme);
  renderAll();

  // Service Worker 登録
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // 下部5タブ切替
  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      ui.activeTab = tab;
      document.querySelectorAll('.bottom-nav .nav-item').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab}`));
      renderAll();
    });
  });

  // 左上「＋」ボタン
  document.getElementById('quickAddBtn').addEventListener('click', () => {
    const isOpen = document.getElementById('quickAddBtn').classList.contains('open');
    if (isOpen) closeAllSheets();
    else openQuickAddSheet();
  });

  // 4択ボトムシート
  document.querySelectorAll('#quickAddSheet .quick-add-card').forEach((card) => {
    card.addEventListener('click', () => {
      const type = card.dataset.create;
      if (type === 'task') openTaskForm();
      else if (type === 'event') openEventForm();
      else if (type === 'item') openExtraItemForm();
      else if (type === 'memo') openMemoForm();
    });
  });

  // 右上歯車（設定）
  document.getElementById('settingsBtn').addEventListener('click', openSettingsModal);
  document.getElementById('settingsCloseBtn').addEventListener('click', closeAllSheets);
  document.getElementById('dynamicSheetClose').addEventListener('click', closeAllSheets);
  document.getElementById('quickAddBackdrop').addEventListener('click', closeAllSheets);
  document.getElementById('modalBackdrop').addEventListener('click', closeAllSheets);

  // ホーム 今日/明日ピル
  document.querySelectorAll('#homeDaySwitch .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.homeDayMode = btn.dataset.day;
      renderHome();
    });
  });

  // カレンダー月移動・.ics
  document.getElementById('calPrevBtn').addEventListener('click', () => {
    ui.calMonth--;
    if (ui.calMonth < 0) {
      ui.calMonth = 11;
      ui.calYear--;
    }
    renderCalendar();
  });
  document.getElementById('calNextBtn').addEventListener('click', () => {
    ui.calMonth++;
    if (ui.calMonth > 11) {
      ui.calMonth = 0;
      ui.calYear++;
    }
    renderCalendar();
  });
  document.getElementById('calTodayBtn').addEventListener('click', () => {
    const now = new Date();
    ui.calYear = now.getFullYear();
    ui.calMonth = now.getMonth();
    renderCalendar();
  });
  document.getElementById('calExportIcsBtn').addEventListener('click', exportMonthIcs);

  // 課題フィルタ・ソート
  document.querySelectorAll('#taskStatusSwitch .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.taskStatus = btn.dataset.status;
      renderTasks();
    });
  });
  document.getElementById('taskSortSelect').addEventListener('change', (e) => {
    ui.taskSort = e.target.value;
    renderTasks();
  });
  document.getElementById('taskDeadlineFilters').addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    if (chip.dataset.due) {
      ui.taskDueFilter = chip.dataset.due;
      ui.taskWeightFilter = 'all';
    } else if (chip.dataset.weight) {
      ui.taskWeightFilter = ui.taskWeightFilter === chip.dataset.weight ? 'all' : chip.dataset.weight;
    }
    document.querySelectorAll('#taskDeadlineFilters .filter-chip').forEach((c) => {
      const activeDue = c.dataset.due && c.dataset.due === ui.taskDueFilter && ui.taskWeightFilter === 'all';
      const activeW = c.dataset.weight && c.dataset.weight === ui.taskWeightFilter;
      c.classList.toggle('active', Boolean(activeDue || activeW));
    });
    renderTasks();
  });

  // テストフィルタ＆追加
  document.querySelectorAll('#testFilterSwitch .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.testFilter = btn.dataset.filter;
      renderTests();
    });
  });
  document.getElementById('addTestBtn').addEventListener('click', openAddTestForm);

  // 部活持ち物モード切替＆追加
  document.querySelectorAll('#clubGearModeSwitch .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.club.gearMode = btn.dataset.mode;
      saveState();
      renderClub();
      renderHome();
    });
  });
  document.getElementById('clubGearAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('clubGearInput');
    const val = input.value.trim();
    if (!val) return;
    const mode = state.club.gearMode || 'normal';
    state.club.gearTemplates[mode].push(val);
    input.value = '';
    saveState();
    renderClub();
    renderHome();
  });

  // 設定：テーマ・自動切替時刻・教科追加・ショートカットJSON・バックアップ
  document.getElementById('themeSelector').addEventListener('click', (e) => {
    const btn = e.target.closest('.theme-swatch');
    if (!btn) return;
    state.settings.theme = btn.dataset.themeVal;
    saveState();
    applyTheme(state.settings.theme);
  });

  document.getElementById('autoTomorrowHourSelect').addEventListener('change', (e) => {
    state.settings.autoTomorrowHour = Number(e.target.value);
    saveState();
    resolveInitialHomeDay();
    renderHome();
  });

  document.getElementById('settingsSubjectForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('settingsSubjectInput');
    const val = input.value.trim();
    if (!val || state.settings.subjects.includes(val)) return;
    state.settings.subjects.push(val);
    input.value = '';
    saveState();
    renderSettings();
    renderTasks();
  });

  document.getElementById('importShortcutJsonBtn').addEventListener('click', () => {
    const raw = document.getElementById('shortcutJsonInput').value.trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      let count = 0;
      arr.forEach((item) => {
        if (!item.title) return;
        if (item.type === 'task') {
          state.tasks.push({
            id: uid(),
            subject: item.subject || state.settings.subjects[0] || 'その他',
            title: String(item.title),
            dueDate: item.dueDate || item.date || '',
            estMinutes: Number(item.estMinutes) || 30,
            progress: 0,
            memo: item.memo || '',
            completedAt: null
          });
          count++;
        } else {
          state.events.push({
            id: uid(),
            title: String(item.title),
            startDate: item.startDate || item.date || toDateStr(new Date()),
            endDate: item.endDate || item.startDate || item.date || toDateStr(new Date()),
            time: item.time || '',
            category: CATEGORY_LABELS[item.category] ? item.category : 'school',
            repeatWeekly: Boolean(item.repeatWeekly),
            note: item.note || ''
          });
          count++;
        }
      });
      document.getElementById('shortcutJsonInput').value = '';
      saveState();
      renderAll();
      showToast(`${count}件のデータを取り込みました`);
    } catch (err) {
      alert('JSONの形式が正しくありません。');
    }
  });

  document.getElementById('exportBackupBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MODO_backup_${toDateStr(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('importBackupInput').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        state = loadState();
        applyTheme(state.settings.theme);
        renderAll();
        closeAllSheets();
        showToast('バックアップを復元しました');
      } catch (err) {
        alert('バックアップファイルの読み込みに失敗しました。');
      }
    };
    reader.readAsText(file);
  });

  // トースト「元に戻す」
  document.getElementById('toastUndoBtn').addEventListener('click', () => {
    if (typeof ui.undoSnapshot === 'function') {
      ui.undoSnapshot();
      document.getElementById('toast').classList.add('hidden');
    }
  });

  /* ---------------- 動的要素のクリック委譲 ---------------- */
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    // 持ち物チェック（曜日固定・部活）
    if (action === 'toggle-daily-check') {
      const { date, key } = target.dataset;
      if (!state.dailyChecks[date]) state.dailyChecks[date] = {};
      state.dailyChecks[date][key] = !state.dailyChecks[date][key];
      saveState();
      renderHome();
      return;
    }

    // 持ち物チェック（特定日追加）
    if (action === 'toggle-extra-item') {
      const item = state.extraItems.find((i) => i.id === target.dataset.id);
      if (item) {
        item.checked = !item.checked;
        saveState();
        renderHome();
      }
      return;
    }

    // 部活持ち物モード切替（ホーム内）
    if (action === 'set-club-gear-mode') {
      state.club.gearMode = target.dataset.mode;
      saveState();
      renderHome();
      renderClub();
      return;
    }

    // 曜日ごとの学校持ち物編集
    if (action === 'edit-school-gear') {
      openSchoolWeeklyGearEditor();
      return;
    }
    if (action === 'del-school-gear') {
      const dow = Number(target.dataset.dow);
      const idx = Number(target.dataset.idx);
      state.schoolWeeklyGear[dow].splice(idx, 1);
      saveState();
      openSchoolWeeklyGearEditor();
      renderHome();
      return;
    }

    // 課題アコーディオン開閉
    if (action === 'toggle-task-expand') {
      const id = target.dataset.id;
      if (ui.expandedTaskIds.has(id)) ui.expandedTaskIds.delete(id);
      else ui.expandedTaskIds.add(id);
      renderHome();
      renderTasks();
      return;
    }

    // 課題完了チェック（100% <-> 0%）
    if (action === 'toggle-task-done') {
      e.stopPropagation();
      const task = state.tasks.find((t) => t.id === target.dataset.id);
      if (!task) return;
      const prevProgress = task.progress;
      const prevCompletedAt = task.completedAt;

      if (task.progress < 100) {
        task.progress = 100;
        task.completedAt = Date.now();
        saveState();
        renderAll();
        showToast(`「${task.title}」を完了しました`, () => {
          task.progress = prevProgress;
          task.completedAt = prevCompletedAt;
          saveState();
          renderAll();
        });
      } else {
        task.progress = 0;
        task.completedAt = null;
        saveState();
        renderAll();
      }
      return;
    }

    // 課題編集・複製・削除
    if (action === 'edit-task') {
      openTaskForm(target.dataset.id);
      return;
    }
    if (action === 'dup-task') {
      const orig = state.tasks.find((t) => t.id === target.dataset.id);
      if (orig) {
        state.tasks.push({
          ...structuredClone(orig),
          id: uid(),
          title: `${orig.title} (コピー)`,
          progress: 0,
          completedAt: null
        });
        saveState();
        renderAll();
        showToast('課題を複製しました');
      }
      return;
    }
    if (action === 'del-task') {
      state.tasks = state.tasks.filter((t) => t.id !== target.dataset.id);
      saveState();
      renderAll();
      showToast('課題を削除しました');
      return;
    }

    // 教科フィルタ
    if (action === 'filter-task-subject') {
      ui.taskSubjectFilter = target.dataset.subject;
      renderTasks();
      return;
    }

    // カレンダー日付タップ
    if (action === 'open-cal-day') {
      openCalendarDaySheet(target.dataset.date);
      return;
    }
    if (action === 'cal-add-event') {
      openEventForm(null, target.dataset.date);
      return;
    }
    if (action === 'cal-add-task') {
      openTaskForm(null, target.dataset.date);
      return;
    }
    if (action === 'cal-add-item') {
      openExtraItemForm(target.dataset.date);
      return;
    }
    if (action === 'edit-event') {
      openEventForm(target.dataset.id);
      return;
    }
    if (action === 'del-event') {
      state.events = state.events.filter((ev) => ev.id !== target.dataset.id);
      saveState();
      closeAllSheets();
      renderAll();
      showToast('予定を削除しました');
      return;
    }
    if (action === 'export-single-ics') {
      exportSingleEventIcs(target.dataset.id);
      return;
    }

    // テスト操作
    if (action === 'toggle-subj-chip') {
      const cb = target.querySelector('input[type="checkbox"]');
      if (cb) {
        setTimeout(() => target.classList.toggle('selected', cb.checked), 0);
      }
      return;
    }
    if (action === 'open-test-subject') {
      openTestSubjectDetail(target.dataset.testId, Number(target.dataset.sidx));
      return;
    }
    if (action === 'pin-test-subtask') {
      const test = state.tests.find((t) => t.id === target.dataset.testId);
      const st = test?.subjects?.[Number(target.dataset.sidx)]?.subtasks?.find((x) => x.id === target.dataset.stId);
      if (st) {
        st.pinned = !st.pinned;
        saveState();
        openTestSubjectDetail(test.id, Number(target.dataset.sidx));
        renderHome();
      }
      return;
    }
    if (action === 'del-test-subtask') {
      const test = state.tests.find((t) => t.id === target.dataset.testId);
      const subj = test?.subjects?.[Number(target.dataset.sidx)];
      if (subj) {
        subj.subtasks = subj.subtasks.filter((x) => x.id !== target.dataset.stId);
        saveState();
        openTestSubjectDetail(test.id, Number(target.dataset.sidx));
        renderTests();
        renderHome();
      }
      return;
    }
    if (action === 'edit-mock-test') {
      openMockTestEdit(target.dataset.id);
      return;
    }
    if (action === 'del-test') {
      state.tests = state.tests.filter((t) => t.id !== target.dataset.id);
      saveState();
      renderAll();
      showToast('テストを削除しました');
      return;
    }

    // 部活OFF切替・持ち物削除
    if (action === 'toggle-club-off') {
      const dow = Number(target.dataset.dow);
      state.club.schedule[dow] = state.club.schedule[dow] === 'OFF' ? '16:00〜18:30' : 'OFF';
      saveState();
      renderClub();
      renderHome();
      return;
    }
    if (action === 'del-club-gear') {
      const mode = state.club.gearMode || 'normal';
      state.club.gearTemplates[mode].splice(Number(target.dataset.idx), 1);
      saveState();
      renderClub();
      renderHome();
      return;
    }

    // 設定：マイ教科削除
    if (action === 'del-subject') {
      state.settings.subjects.splice(Number(target.dataset.idx), 1);
      saveState();
      renderSettings();
      renderTasks();
      return;
    }
  });

  /* ---------------- 動的フォームの change / input / submit 委譲 ---------------- */
  document.addEventListener('input', (e) => {
    const target = e.target;
    // 課題スライダー調整
    if (target.dataset.action === 'slide-task-progress') {
      const task = state.tasks.find((t) => t.id === target.dataset.id);
      if (!task) return;
      const val = Number(target.value);
      task.progress = val;
      if (val >= 100) {
        task.completedAt = Date.now();
        saveState();
        renderAll();
        showToast(`「${task.title}」を完了しました`, () => {
          task.progress = 80;
          task.completedAt = null;
          saveState();
          renderAll();
        });
      } else {
        task.completedAt = null;
        saveState();
        renderHome();
        renderTasks();
      }
    }

    // 部活スケジュール時間入力
    if (target.dataset.action === 'change-club-sched') {
      const dow = Number(target.dataset.dow);
      state.club.schedule[dow] = target.value;
      saveState();
      renderHome();
    }
  });

  document.addEventListener('change', (e) => {
    const target = e.target;
    // 連絡メモ即消去
    if (target.dataset.action === 'dismiss-memo') {
      state.memos = state.memos.filter((m) => m.id !== target.dataset.id);
      saveState();
      renderHome();
      showToast('連絡メモを確認済みにしました');
    }

    // テスト小タスクチェック
    if (target.dataset.action === 'toggle-test-subtask') {
      const test = state.tests.find((t) => t.id === target.dataset.testId);
      const st = test?.subjects?.[Number(target.dataset.sidx)]?.subtasks?.find((x) => x.id === target.dataset.stId);
      if (st) {
        st.done = target.checked;
        saveState();
        renderHome();
        renderTests();
        if (!document.getElementById('dynamicSheet').classList.contains('hidden')) {
          openTestSubjectDetail(test.id, Number(target.dataset.sidx));
        }
      }
    }

    // テスト追加フォーム種別切替
    if (target.id === 'newTestTypeSelect') {
      const isMock = target.value === 'mock';
      document.getElementById('testEndDateGroup').classList.toggle('hidden', isMock);
      document.getElementById('testSubjectsGroup').classList.toggle('hidden', isMock);
      document.getElementById('mockFieldsGroup').classList.toggle('hidden', !isMock);
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;

    // 1. 課題保存
    if (form.id === 'taskForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const editId = form.dataset.editId;
      const payload = {
        subject: fd.get('subject'),
        title: String(fd.get('title')).trim(),
        dueDate: fd.get('dueDate') || '',
        estMinutes: Math.max(5, Number(fd.get('estMinutes')) || 30),
        memo: String(fd.get('memo') || '').trim()
      };
      if (editId) {
        const idx = state.tasks.findIndex((t) => t.id === editId);
        if (idx >= 0) state.tasks[idx] = { ...state.tasks[idx], ...payload };
      } else {
        state.tasks.push({ id: uid(), ...payload, progress: 0, completedAt: null });
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast(editId ? '課題を更新しました' : '課題を追加しました');
    }

    // 2. 予定保存
    if (form.id === 'eventForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const editId = form.dataset.editId;
      const startDate = fd.get('startDate');
      const endDate = fd.get('endDate') || startDate;
      const payload = {
        title: String(fd.get('title')).trim(),
        startDate,
        endDate: endDate < startDate ? startDate : endDate,
        time: fd.get('time') || '',
        category: fd.get('category') || 'school',
        repeatWeekly: Boolean(fd.get('repeatWeekly')),
        note: String(fd.get('note') || '').trim()
      };
      if (editId) {
        const idx = state.events.findIndex((ev) => ev.id === editId);
        if (idx >= 0) state.events[idx] = { ...state.events[idx], ...payload };
      } else {
        state.events.push({ id: uid(), ...payload });
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast(editId ? '予定を更新しました' : '予定を追加しました');
    }

    // 3. 特定日持ち物保存
    if (form.id === 'extraItemForm') {
      e.preventDefault();
      const fd = new FormData(form);
      state.extraItems.push({
        id: uid(),
        date: fd.get('date'),
        name: String(fd.get('name')).trim(),
        checked: false
      });
      saveState();
      closeAllSheets();
      renderHome();
      showToast('持ち物を追加しました');
    }

    // 4. 連絡メモ保存
    if (form.id === 'memoForm') {
      e.preventDefault();
      const fd = new FormData(form);
      state.memos.push({
        id: uid(),
        date: fd.get('date'),
        text: String(fd.get('text')).trim(),
        done: false
      });
      saveState();
      closeAllSheets();
      renderHome();
      showToast('連絡メモを追加しました');
    }

    // 5. 曜日ごとの学校持ち物追加
    if (form.dataset.action === 'add-school-gear') {
      e.preventDefault();
      const dow = Number(form.dataset.dow);
      const val = form.querySelector('input[name="itemName"]').value.trim();
      if (!val) return;
      state.schoolWeeklyGear[dow].push(val);
      saveState();
      openSchoolWeeklyGearEditor();
      renderHome();
    }

    // 6. テスト新規追加
    if (form.id === 'addTestForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const type = fd.get('type');
      const title = String(fd.get('title')).trim();
      const startDate = fd.get('startDate');
      if (type === 'regular') {
        const selectedSubjs = fd.getAll('subjects').map((name) => ({
          name: String(name),
          scope: '',
          targetScore: '',
          actualScore: '',
          subtasks: []
        }));
        state.tests.push({
          id: uid(),
          type: 'regular',
          title,
          startDate,
          endDate: fd.get('endDate') || startDate,
          subjects: selectedSubjs
        });
      } else {
        state.tests.push({
          id: uid(),
          type: 'mock',
          title,
          startDate,
          endDate: startDate,
          targetScore: String(fd.get('targetScore') || '').trim(),
          actualScore: String(fd.get('actualScore') || '').trim(),
          memo: String(fd.get('memo') || '').trim()
        });
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast('テストを追加しました');
    }

    // 7. 定期テスト教科メタ保存
    if (form.id === 'testSubjectMetaForm') {
      e.preventDefault();
      const test = state.tests.find((t) => t.id === form.dataset.testId);
      const subj = test?.subjects?.[Number(form.dataset.sidx)];
      if (!subj) return;
      const fd = new FormData(form);
      subj.scope = String(fd.get('scope') || '').trim();
      subj.targetScore = fd.get('targetScore');
      subj.actualScore = fd.get('actualScore');
      saveState();
      renderTests();
      showToast('範囲・点数を保存しました');
    }

    // 8. 定期テスト小タスク追加
    if (form.id === 'addTestSubtaskForm') {
      e.preventDefault();
      const test = state.tests.find((t) => t.id === form.dataset.testId);
      const subj = test?.subjects?.[Number(form.dataset.sidx)];
      if (!subj) return;
      const val = form.querySelector('input[name="text"]').value.trim();
      if (!val) return;
      subj.subtasks.push({ id: uid(), text: val, done: false, pinned: true });
      saveState();
      openTestSubjectDetail(test.id, Number(form.dataset.sidx));
      renderTests();
      renderHome();
    }

    // 9. 模試編集保存
    if (form.id === 'editMockForm') {
      e.preventDefault();
      const test = state.tests.find((t) => t.id === form.dataset.id);
      if (!test) return;
      const fd = new FormData(form);
      test.title = String(fd.get('title')).trim();
      test.startDate = fd.get('startDate');
      test.endDate = test.startDate;
      test.targetScore = String(fd.get('targetScore') || '').trim();
      test.actualScore = String(fd.get('actualScore') || '').trim();
      test.memo = String(fd.get('memo') || '').trim();
      saveState();
      closeAllSheets();
      renderAll();
      showToast('模試を更新しました');
    }
  });
}

document.addEventListener('DOMContentLoaded', initApp);
