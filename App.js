/* =========================================================
   MODO v2 - Local-First Student Schedule, Task & Exam PWA
   ========================================================= */

const STORAGE_KEY = 'modo_app_data_v2';

const THEME_META_COLORS = {
  'light-mist': '#E8EEF4',
  'night-charcoal': '#111419',
  'sage-mist': '#EEF3F0',
  'dusty-rose': '#F5EFEF'
};

const WEEKDAYS_MON = ['月', '火', '水', '木', '金', '土', '日'];

const DEFAULT_SUBJECTS = [
  '英語',
  '数学',
  '言語文化',
  '論理国語',
  '物理',
  '化学',
  '生物',
  '地学',
  '日本史',
  '世界史',
  '地理',
  '情報'
];

const CATEGORY_LABELS = {
  school: '学校行事',
  match: '試合',
  mock: '模試',
  cram: '塾',
  private: 'プライベート'
};

const DEFAULT_STATE = {
  settings: {
    theme: 'light-mist',
    autoTomorrowHour: 18,
    subjects: [...DEFAULT_SUBJECTS],
    onboardingDone: false
  },
  // 単発持ち物: [{ id, date: 'YYYY-MM-DD', name, checked }]
  extraItems: [],
  // 連絡メモ: [{ id, date: 'YYYY-MM-DD', text }]
  memos: [],
  // 予定: [{ id, title, startDate, endDate, time, category, repeatWeekly, note }]
  events: [],
  // 課題: [{ id, subject, title, dueDate, estMinutes, progress, memo, completedAt }]
  tasks: [],
  // 小テスト: [{ id, subject, title, date, scope, done, isRetest }]
  quizzes: [],
  // 試験: [{ id, type: 'regular'|'mock', title, startDate, endDate, subjects: [{ name, scope, targetScore, actualScore, memo, subtasks: [{ id, text, done, pinned }] }], targetScore, actualScore, memo }]
  exams: []
};

let state = loadState();

const ui = {
  activeTab: 'home',
  taskStatus: 'active', // 'active' | 'done'
  taskSort: 'due_heavy',
  taskCondition: 'all', // 'all' | 'soon' | 'overdue' | 'heavy' | 'light'
  taskSubjectFilter: 'all',
  expandedTaskIds: new Set(),
  examFilter: 'all', // 'all' | 'regular' | 'mock'
  onboardingStep: 0,
  onboardingSelectedSubjects: [],
  onboardingCustomSubjects: [],
  calScrolledOnce: false,
  undoSnapshot: null,
  toastTimer: null
};

/* ---------------- Storage & Auto Cleanup ---------------- */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      settings: {
        ...DEFAULT_STATE.settings,
        ...(parsed.settings || {}),
        subjects: Array.isArray(parsed.settings?.subjects)
          ? parsed.settings.subjects
          : [...DEFAULT_SUBJECTS]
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

  // 提出期限を過ぎ、完了から3日以上経過した課題を自動削除
  const beforeTasks = state.tasks.length;
  state.tasks = state.tasks.filter((t) => {
    if (t.progress < 100 || !t.completedAt) return true;
    const isPastDue = t.dueDate && t.dueDate < todayStr;
    const isOver3Days = nowMs - t.completedAt >= THREE_DAYS_MS;
    return !(isPastDue && isOver3Days);
  });
  if (state.tasks.length !== beforeTasks) changed = true;

  // 対象日を過ぎた連絡メモを自動消去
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
  if (!dateStr) return '';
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
  renderTasks();
  renderQuizzes();
  renderExams();
  renderCalendar();
}

/* =========================================================
   0. ONBOARDING (5 SLIDES)
   ========================================================= */
const ONBOARDING_SLIDES = [
  {
    title: 'MODO',
    body: '課題・予定・試験をひとつに。',
    icon: `<svg viewBox="0 0 32 32" width="28" height="28"><circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M 24 16 A 8 8 0 1 0 20.5 22.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="22.5" cy="20.8" r="1.5" fill="currentColor"/></svg>`
  },
  {
    title: '今日やることだけ',
    body: '急ぎの課題や近い試験がホームに集まります。夕方になると明日の予定に切り替わります。',
    icon: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5z"/></svg>`
  },
  {
    title: '追加は「＋」から',
    body: '予定・連絡・持ち物・課題・小テスト・試験まで、左上の＋からすぐ登録できます。',
    icon: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`
  },
  {
    title: '進捗で残り時間を計算',
    body: '課題をタップしてバーを動かすと、残り時間が自動で減ります。',
    icon: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`
  },
  {
    title: '自分の科目',
    body: '使う科目を選んでください（あとから設定で変更できます）。',
    isSubjects: true
  }
];

function openOnboarding() {
  ui.onboardingStep = 0;
  ui.onboardingSelectedSubjects = [...state.settings.subjects];
  ui.onboardingCustomSubjects = state.settings.subjects.filter((s) => !DEFAULT_SUBJECTS.includes(s));
  document.getElementById('onboardingOverlay').classList.remove('hidden');
  renderOnboarding();
}

function renderOnboarding() {
  const step = ui.onboardingStep;
  const slide = ONBOARDING_SLIDES[step];

  // ドット
  document.getElementById('onboardingDots').innerHTML = ONBOARDING_SLIDES.map(
    (_, idx) => `<span class="ob-dot ${idx === step ? 'active' : ''}"></span>`
  ).join('');

  // スキップ・戻る・次へ
  document.getElementById('onboardingSkipBtn').classList.toggle('hidden', step === ONBOARDING_SLIDES.length - 1);
  document.getElementById('onboardingPrevBtn').classList.toggle('hidden', step === 0);
  document.getElementById('onboardingNextBtn').textContent =
    step === ONBOARDING_SLIDES.length - 1 ? 'はじめる' : '次へ';

  const contentEl = document.getElementById('onboardingContent');
  if (slide.isSubjects) {
    const allChoices = [...DEFAULT_SUBJECTS, ...ui.onboardingCustomSubjects];
    const chipsHtml = allChoices
      .map((s) => {
        const selected = ui.onboardingSelectedSubjects.includes(s);
        return `<button type="button" class="selectable-chip ${selected ? 'selected' : ''}"
                        data-action="ob-toggle-subject" data-subject="${escHtml(s)}">${escHtml(s)}</button>`;
      })
      .join('');

    contentEl.innerHTML = `
      <h2 class="ob-title">${escHtml(slide.title)}</h2>
      <p class="ob-body">${escHtml(slide.body)}</p>
      <div class="chip-select-wrap" style="margin-bottom:14px;">${chipsHtml}</div>
      <form id="onboardingAddSubjForm" class="inline-add-form">
        <input type="text" id="onboardingAddSubjInput" placeholder="科目を追加（例：政経）" />
        <button type="submit" class="chip-btn primary">追加</button>
      </form>
    `;
  } else {
    contentEl.innerHTML = `
      <div class="ob-icon-box">${slide.icon}</div>
      <h2 class="ob-title">${escHtml(slide.title)}</h2>
      <p class="ob-body">${escHtml(slide.body)}</p>
    `;
  }
}

function finishOnboarding() {
  if (ui.onboardingSelectedSubjects.length > 0) {
    state.settings.subjects = [...ui.onboardingSelectedSubjects];
  }
  state.settings.onboardingDone = true;
  saveState();
  document.getElementById('onboardingOverlay').classList.add('hidden');
  renderAll();
}

/* =========================================================
   1. HOME VIEW
   ========================================================= */
function resolveHomeTargetDate() {
  const now = new Date();
  const todayStr = toDateStr(now);
  const threshold = Number(state.settings.autoTomorrowHour);
  const isTomorrow = threshold >= 0 && now.getHours() >= threshold;
  return {
    todayStr,
    targetDate: isTomorrow ? addDays(todayStr, 1) : todayStr,
    dayLabel: isTomorrow ? '明日' : '今日'
  };
}

function renderHome() {
  const { todayStr, targetDate, dayLabel } = resolveHomeTargetDate();
  document.getElementById('homeDayBadge').textContent = dayLabel;
  document.getElementById('homeDateLabel').textContent = formatShortDate(targetDate);

  const scheduleCardHtml = buildHomeScheduleCard(targetDate);
  const taskCardHtml = buildHomeTaskCard(todayStr);
  const { html: examCardHtml, shouldFloat } = buildHomeExamCard(todayStr);

  const container = document.getElementById('homeCardsContainer');
  if (shouldFloat) {
    container.innerHTML = examCardHtml + scheduleCardHtml + taskCardHtml;
  } else {
    container.innerHTML = scheduleCardHtml + taskCardHtml + examCardHtml;
  }
}

function buildHomeScheduleCard(dateStr) {
  // 連絡メモ（対象日または未指定）
  const memos = state.memos.filter((m) => !m.date || m.date === dateStr);
  const memosHtml = memos.length
    ? `<div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">連絡</span></div>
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

  // 予定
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
    : `<p class="empty-hint">予定なし</p>`;

  // 単発持ち物
  const items = state.extraItems.filter((it) => it.date === dateStr);
  const itemsHtml = items.length
    ? `<div class="gear-chips-wrap">
        ${items
          .map(
            (it) => `
          <div class="gear-chip-item ${it.checked ? 'checked' : ''}">
            <button type="button" class="gear-chip-toggle" data-action="toggle-extra-item" data-id="${it.id}">
              <span class="gear-check-box">${it.checked ? '✓' : ''}</span>
              <span class="gear-chip-label">${escHtml(it.name)}</span>
            </button>
            <button type="button" class="gear-del-btn" data-action="del-extra-item" data-id="${it.id}" aria-label="削除">✕</button>
          </div>`
          )
          .join('')}
      </div>`
    : `<p class="empty-hint">なし</p>`;

  return `
    <article class="card">
      <div class="card-head">
        <h2 class="card-title">予定・持ち物</h2>
      </div>
      ${memosHtml}
      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">予定</span></div>
        ${eventsHtml}
      </div>
      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">持ち物</span></div>
        ${itemsHtml}
      </div>
    </article>
  `;
}

function buildHomeTaskCard(todayStr) {
  const urgentTasks = state.tasks
    .filter((t) => t.progress < 100 && t.dueDate)
    .map((t) => {
      const rem = calcRemainingMinutes(t);
      const diff = diffDays(todayStr, t.dueDate);
      let priority = 99;
      let badge = null; // { text, cls }

      if (diff < 0) {
        priority = 1;
        badge = { text: '間近', cls: 'urgent' };
      } else if (diff <= 1) {
        priority = 2;
        badge = { text: '間近', cls: 'urgent' };
      } else if (rem / diff >= 30) {
        priority = 3;
        badge = { text: '早め', cls: 'early' };
      }
      return { task: t, rem, diff, priority, badge };
    })
    .filter((x) => x.priority < 99)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.diff !== b.diff) return a.diff - b.diff;
      return b.rem - a.rem;
    });

  const totalRemMin = urgentTasks.reduce((sum, x) => sum + x.rem, 0);

  const listHtml = urgentTasks.length
    ? `<div class="task-flat-list">${urgentTasks
        .map((x) => renderTaskItemHtml(x.task, todayStr, true, x.badge))
        .join('')}</div>`
    : `<p class="empty-hint">なし</p>`;

  return `
    <article class="card">
      <div class="card-head">
        <h2 class="card-title">優先課題</h2>
        <span class="badge-pill ${totalRemMin > 0 ? 'urgent' : ''}">残り ${totalRemMin}分</span>
      </div>
      ${listHtml}
    </article>
  `;
}

function buildHomeExamCard(todayStr) {
  // 直近の試験（最大3件）
  const upcomingExams = state.exams
    .filter((ex) => ex.startDate && (ex.endDate || ex.startDate) >= todayStr)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 3);

  // 実施7日以内の未完了小テスト
  const upcomingQuizzes = state.quizzes
    .filter((q) => !q.done && q.date && diffDays(todayStr, q.date) <= 7)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 自動浮上判定：定期試験14日前 / 模試・小テスト7日前
  const shouldFloat =
    upcomingExams.some((ex) => {
      const d = diffDays(todayStr, ex.startDate);
      return ex.type === 'regular' ? d <= 14 : d <= 7;
    }) || upcomingQuizzes.length > 0;

  if (!upcomingExams.length && !upcomingQuizzes.length) {
    return {
      shouldFloat: false,
      html: `
        <article class="card">
          <div class="card-head">
            <h2 class="card-title">試験・小テスト</h2>
          </div>
          <p class="empty-hint">予定なし</p>
        </article>
      `
    };
  }

  const examBlocks = upcomingExams
    .map((ex) => {
      const diff = diffDays(todayStr, ex.startDate);
      const countLabel = diff > 0 ? `あと ${diff}日` : diff === 0 ? '本日' : '期間中';
      const typeLabel = ex.type === 'regular' ? '定期試験' : '模試';

      let pinnedHtml = '';
      if (ex.type === 'regular') {
        const pinned = [];
        (ex.subjects || []).forEach((subj, sIdx) => {
          (subj.subtasks || []).forEach((st) => {
            if (st.pinned) pinned.push({ subjName: subj.name, sIdx, st });
          });
        });

        pinnedHtml = pinned.length
          ? `<div class="home-pinned-list">
              ${pinned
                .map(
                  ({ subjName, sIdx, st }) => `
                <label class="subtask-row ${st.done ? 'done' : ''}">
                  <input type="checkbox" ${st.done ? 'checked' : ''}
                         data-action="toggle-exam-subtask" data-exam-id="${ex.id}" data-sidx="${sIdx}" data-st-id="${st.id}" />
                  <span class="subject-tag">${escHtml(subjName)}</span>
                  <span class="subtask-text">${escHtml(st.text)}</span>
                </label>`
                )
                .join('')}
            </div>`
          : `<p class="empty-hint" style="margin-top:6px;">ピン留めなし</p>`;
      }

      return `
        <div class="home-exam-block">
          <div class="home-exam-head">
            <div class="home-exam-title-wrap">
              <span class="subject-tag">${typeLabel}</span>
              <span class="home-exam-title">${escHtml(ex.title)}</span>
            </div>
            <span class="test-countdown-badge">${countLabel}</span>
          </div>
          ${pinnedHtml}
        </div>
      `;
    })
    .join('');

  const quizBlocks = upcomingQuizzes
    .map((q) => {
      const diff = diffDays(todayStr, q.date);
      const countLabel = diff > 0 ? `あと ${diff}日` : diff === 0 ? '本日' : `${Math.abs(diff)}日超過`;
      return `
        <div class="home-exam-block">
          <div class="home-exam-head">
            <label style="display:flex;align-items:center;gap:7px;min-width:0;flex:1;">
              <input type="checkbox" data-action="toggle-quiz-done" data-id="${q.id}" style="accent-color:var(--accent);" />
              <span class="subject-tag">${escHtml(q.subject)}</span>
              ${q.isRetest ? `<span class="retest-badge">再テスト</span>` : ''}
              <span class="home-exam-title">${escHtml(q.title)}</span>
            </label>
            <span class="badge-pill ${diff <= 1 ? 'urgent' : ''}">${countLabel}</span>
          </div>
        </div>
      `;
    })
    .join('');

  return {
    shouldFloat,
    html: `
      <article class="card">
        <div class="card-head">
          <h2 class="card-title">試験・小テスト</h2>
        </div>
        ${examBlocks}
        ${quizBlocks}
      </article>
    `
  };
}

/* =========================================================
   2. TASKS VIEW
   ========================================================= */
function renderTasks() {
  const todayStr = toDateStr(new Date());
  const tomorrowStr = addDays(todayStr, 1);

  document.querySelectorAll('#taskStatusSwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === ui.taskStatus);
  });

  // 教科プルダウン更新
  const subjSelect = document.getElementById('taskSubjectSelect');
  const subjectOptions = ['all', ...state.settings.subjects, 'その他'];
  if (!subjectOptions.includes(ui.taskSubjectFilter)) {
    ui.taskSubjectFilter = 'all';
  }
  subjSelect.innerHTML = subjectOptions
    .map(
      (s) =>
        `<option value="${escHtml(s)}" ${ui.taskSubjectFilter === s ? 'selected' : ''}>${
          s === 'all' ? '教科：すべて' : escHtml(s)
        }</option>`
    )
    .join('');

  document.getElementById('taskConditionSelect').value = ui.taskCondition;
  document.getElementById('taskSortSelect').value = ui.taskSort;

  // 絞り込み（掛け合わせ対応）
  let filtered = state.tasks.filter((t) => {
    const isDone = t.progress >= 100;
    if (ui.taskStatus === 'active' && isDone) return false;
    if (ui.taskStatus === 'done' && !isDone) return false;

    if (ui.taskSubjectFilter !== 'all' && (t.subject || 'その他') !== ui.taskSubjectFilter) {
      return false;
    }

    const rem = calcRemainingMinutes(t);
    if (ui.taskCondition === 'soon') {
      if (!t.dueDate || t.dueDate > tomorrowStr) return false;
    } else if (ui.taskCondition === 'overdue') {
      if (!t.dueDate || t.dueDate >= todayStr) return false;
    } else if (ui.taskCondition === 'heavy') {
      if (rem < 30) return false;
    } else if (ui.taskCondition === 'light') {
      if (rem > 15) return false;
    }

    return true;
  });

  // 並び替え
  filtered.sort((a, b) => {
    const remA = calcRemainingMinutes(a);
    const remB = calcRemainingMinutes(b);
    if (ui.taskSort === 'heavy') return remB - remA;
    if (ui.taskSort === 'light') return remA - remB;
    if (ui.taskSort === 'low_progress') return a.progress - b.progress;
    const dueA = a.dueDate || '9999-12-31';
    const dueB = b.dueDate || '9999-12-31';
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    return remB - remA;
  });

  const container = document.getElementById('taskListContainer');
  if (!filtered.length) {
    container.innerHTML = `<div class="card"><p class="empty-hint" style="text-align:center;">なし</p></div>`;
    return;
  }

  container.innerHTML = filtered.map((t) => renderTaskItemHtml(t, todayStr, false, null)).join('');
}

function renderTaskItemHtml(task, todayStr, isInHome, priorityBadge = null) {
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

  const badgeHtml = priorityBadge
    ? `<span class="priority-tag ${priorityBadge.cls}">${escHtml(priorityBadge.text)}</span>`
    : '';

  const accordionHtml = isExpanded
    ? `
      <div class="task-accordion" data-stop-expand="1">
        ${task.memo ? `<div class="task-memo-text">${escHtml(task.memo)}</div>` : ''}
        <div class="progress-slider-row">
          <span class="sub-block-label">進捗</span>
          <input type="range" min="0" max="100" step="5" value="${task.progress}"
                 data-action="slide-task-progress" data-id="${task.id}" />
          <span class="task-rem-min js-slider-pct" style="min-width:38px;text-align:right;">${task.progress}%</span>
        </div>
        <div class="task-action-btns">
          <button type="button" class="chip-btn" data-action="edit-task" data-id="${task.id}">編集</button>
          <button type="button" class="chip-btn" data-action="dup-task" data-id="${task.id}">複製</button>
          <button type="button" class="chip-btn danger" data-action="del-task" data-id="${task.id}">削除</button>
        </div>
      </div>`
    : '';

  return `
    <div class="task-card ${isInHome ? 'in-home' : ''}" data-action="toggle-task-expand" data-id="${task.id}">
      <div class="task-main-row">
        <button type="button" class="task-check-circle ${isDone ? 'done' : ''}"
                data-action="toggle-task-done" data-id="${task.id}" aria-label="完了切替">
          ${isDone ? '✓' : ''}
        </button>
        <div class="task-info">
          <div class="task-top-meta">
            <span class="subject-tag">${escHtml(task.subject || 'その他')}</span>
            ${badgeHtml}
            <span class="due-tag ${dueClass}">${dueLabel}</span>
          </div>
          <div class="task-title-text" style="${isDone ? 'text-decoration:line-through;opacity:0.6;' : ''}">
            ${escHtml(task.title)}
          </div>
        </div>
        <div class="task-time-box">
          <span class="task-rem-min js-task-rem">残${rem}分</span>
          <span class="task-pct-label js-task-pct">${task.progress}% / ${task.estMinutes}分</span>
        </div>
      </div>
      <div class="mini-progress-bar">
        <div class="mini-progress-fill js-task-bar" style="width:${task.progress}%"></div>
      </div>
      ${accordionHtml}
    </div>
  `;
}

/* =========================================================
   3. QUIZZES VIEW (小テスト)
   ========================================================= */
function renderQuizzes() {
  const todayStr = toDateStr(new Date());
  const container = document.getElementById('quizListContainer');

  if (!state.quizzes.length) {
    container.innerHTML = `<div class="card"><p class="empty-hint" style="text-align:center;">なし</p></div>`;
    return;
  }

  const active = state.quizzes
    .filter((q) => !q.done)
    .sort((a, b) => (a.date || '9999-12-31').localeCompare(b.date || '9999-12-31'));
  const done = state.quizzes
    .filter((q) => q.done)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const renderQuizCard = (q) => {
    let dateText = '日付未設定';
    let dueClass = '';
    if (q.date) {
      const diff = diffDays(todayStr, q.date);
      if (q.done) {
        dateText = formatShortDate(q.date);
      } else if (diff < 0) {
        dateText = `${formatShortDate(q.date)} (${Math.abs(diff)}日超過)`;
        dueClass = 'overdue';
      } else if (diff === 0) {
        dateText = `${formatShortDate(q.date)} (本日)`;
        dueClass = 'soon';
      } else if (diff === 1) {
        dateText = `${formatShortDate(q.date)} (明日)`;
        dueClass = 'soon';
      } else {
        dateText = `${formatShortDate(q.date)} (あと${diff}日)`;
      }
    }

    return `
      <article class="quiz-card ${q.done ? 'done' : ''}">
        <div class="quiz-main-row">
          <button type="button" class="task-check-circle ${q.done ? 'done' : ''}"
                  data-action="toggle-quiz-done" data-id="${q.id}" aria-label="完了切替">
            ${q.done ? '✓' : ''}
          </button>
          <div class="quiz-info">
            <div class="task-top-meta">
              <span class="subject-tag">${escHtml(q.subject || 'その他')}</span>
              ${q.isRetest ? `<span class="retest-badge">再テスト</span>` : ''}
              <span class="due-tag ${dueClass}">${dateText}</span>
            </div>
            <div class="quiz-title" style="${q.done ? 'text-decoration:line-through;' : ''}">${escHtml(q.title)}</div>
            ${q.scope ? `<div class="quiz-scope">${escHtml(q.scope)}</div>` : ''}
          </div>
        </div>
        <div class="quiz-actions">
          <button type="button" class="chip-btn warn" data-action="retest-quiz" data-id="${q.id}">再テスト</button>
          <button type="button" class="chip-btn" data-action="edit-quiz" data-id="${q.id}">編集</button>
          <button type="button" class="chip-btn danger" data-action="del-quiz" data-id="${q.id}">削除</button>
        </div>
      </article>
    `;
  };

  let html = '';
  if (active.length) {
    html += active.map(renderQuizCard).join('');
  } else {
    html += `<div class="card"><p class="empty-hint" style="text-align:center;">なし</p></div>`;
  }

  if (done.length) {
    html += `<div class="quiz-section-label">完了済み</div>`;
    html += done.map(renderQuizCard).join('');
  }

  container.innerHTML = html;
}

/* =========================================================
   4. EXAMS VIEW (試験：定期試験 / 模試)
   ========================================================= */
function renderExams() {
  document.querySelectorAll('#examFilterSwitch .pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === ui.examFilter);
  });

  const todayStr = toDateStr(new Date());
  const filtered = state.exams
    .filter((ex) => ui.examFilter === 'all' || ex.type === ui.examFilter)
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));

  const container = document.getElementById('examListContainer');
  if (!filtered.length) {
    container.innerHTML = `<div class="card"><p class="empty-hint" style="text-align:center;">なし</p></div>`;
    return;
  }

  container.innerHTML = filtered
    .map((exam) => {
      const diff = diffDays(todayStr, exam.startDate);
      const endDiff = diffDays(todayStr, exam.endDate || exam.startDate);
      let badgeText = formatShortDate(exam.startDate);
      let endedClass = '';
      if (diff > 0) badgeText = `あと ${diff}日`;
      else if (endDiff >= 0) badgeText = '実施中';
      else {
        badgeText = '終了';
        endedClass = 'ended';
      }

      const dateRange =
        exam.endDate && exam.endDate !== exam.startDate
          ? `${formatShortDate(exam.startDate)} 〜 ${formatShortDate(exam.endDate)}`
          : formatShortDate(exam.startDate);

      const typeLabel = exam.type === 'regular' ? '定期試験' : '模試';

      const subjGrid = (exam.subjects || [])
        .map((s, idx) => {
          const scoreTxt =
            s.actualScore !== '' && s.actualScore != null
              ? `結果 ${s.actualScore}`
              : s.targetScore !== '' && s.targetScore != null
              ? `目標 ${s.targetScore}`
              : '未入力';

          let metaTxt = scoreTxt;
          if (exam.type === 'regular') {
            const totalSt = (s.subtasks || []).length;
            const doneSt = (s.subtasks || []).filter((x) => x.done).length;
            metaTxt = `${scoreTxt} ・ やること ${doneSt}/${totalSt}`;
          }

          return `
            <button type="button" class="test-subj-tile" data-action="open-exam-subject" data-exam-id="${exam.id}" data-sidx="${idx}">
              <div class="test-subj-name">${escHtml(s.name)}</div>
              <div class="test-subj-meta">${escHtml(metaTxt)}</div>
            </button>`;
        })
        .join('');

      const mockOverallHtml =
        exam.type === 'mock' && (exam.targetScore || exam.actualScore || exam.memo)
          ? `<div class="sub-block" style="margin-bottom:${exam.subjects?.length ? '10px' : '0'};">
              <div class="sub-block-label">全体：目標 ${escHtml(exam.targetScore || '-')} / 結果 ${escHtml(exam.actualScore || '-')}</div>
              ${exam.memo ? `<p class="sub-text" style="margin:6px 0 0;white-space:pre-wrap;">${escHtml(exam.memo)}</p>` : ''}
            </div>`
          : '';

      return `
        <article class="card">
          <div class="card-head">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="subject-tag">${typeLabel}</span>
                <h3 class="card-title">${escHtml(exam.title)}</h3>
              </div>
              <div class="sub-text" style="margin:3px 0 0;">${dateRange}</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              <span class="test-countdown-badge ${endedClass}">${badgeText}</span>
              <button type="button" class="mini-icon-btn" data-action="edit-exam" data-id="${exam.id}" title="編集">✎</button>
              <button type="button" class="mini-icon-btn" data-action="del-exam" data-id="${exam.id}" title="削除">🗑</button>
            </div>
          </div>
          ${mockOverallHtml}
          ${subjGrid ? `<div class="test-subject-grid">${subjGrid}</div>` : ''}
        </article>
      `;
    })
    .join('');
}

/* =========================================================
   5. CALENDAR VIEW (縦スクロール式)
   ========================================================= */
let calObserver = null;

function renderCalendar() {
  const now = new Date();
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();
  const todayStr = toDateStr(now);

  document.getElementById('calCurrentLabel').textContent = `${baseYear}年 ${baseMonth + 1}月`;

  const regularExams = state.exams.filter((ex) => ex.type === 'regular' && ex.startDate);
  const container = document.getElementById('calScrollContainer');

  // 前月〜12ヶ月先（計14ヶ月）を縦に並べる
  let html = '';
  for (let offset = -1; offset <= 12; offset++) {
    const mDate = new Date(baseYear, baseMonth + offset, 1);
    const y = mDate.getFullYear();
    const m = mDate.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const startDow = mDate.getDay() === 0 ? 6 : mDate.getDay() - 1;
    const isCurrentMonth = offset === 0;

    let cells = '';
    for (let pad = 0; pad < startDow; pad++) {
      cells += `<div class="cal-cell empty"></div>`;
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = toDateStr(new Date(y, m, d));
      const isToday = dateStr === todayStr;

      const isTestPeriod = regularExams.some((ex) => {
        const end = ex.endDate || ex.startDate;
        return dateStr >= ex.startDate && dateStr <= end;
      });

      const dayEvents = getEventsForDate(dateStr);
      const dayTasks = state.tasks.filter((t) => t.dueDate === dateStr && t.progress < 100);
      const dayQuizzes = state.quizzes.filter((q) => q.date === dateStr && !q.done);
      const dayMocks = state.exams.filter((ex) => ex.type === 'mock' && ex.startDate === dateStr);

      const labels = [
        ...dayEvents.map((e) => e.title),
        ...dayMocks.map((ex) => ex.title),
        ...dayQuizzes.map((q) => q.title)
      ].slice(0, 2);

      const labelsHtml = labels
        .map((txt) => `<div class="cal-label-pill">${escHtml(txt)}</div>`)
        .join('');

      const dots = [];
      if (dayEvents.length) dots.push(`<span class="cat-dot cat-${dayEvents[0].category || 'school'}"></span>`);
      if (dayTasks.length) dots.push(`<span class="cat-dot" style="background:var(--danger);"></span>`);
      if (dayQuizzes.length || dayMocks.length) dots.push(`<span class="cat-dot cat-mock"></span>`);

      cells += `
        <button type="button" class="cal-cell ${isToday ? 'today' : ''} ${isTestPeriod ? 'test-period' : ''}"
                data-action="open-cal-day" data-date="${dateStr}">
          <span class="cal-day-num">${d}</span>
          ${labelsHtml}
          <div class="cal-dots-row">${dots.join('')}</div>
        </button>
      `;
    }

    html += `
      <div class="cal-month-block" data-month-label="${y}年 ${m + 1}月" ${isCurrentMonth ? 'id="calCurrentMonthBlock"' : ''}>
        <h3 class="cal-month-heading">${y}年 ${m + 1}月</h3>
        <div class="cal-grid">${cells}</div>
      </div>
    `;
  }

  container.innerHTML = html;
  setupCalendarObserver();
}

function setupCalendarObserver() {
  if (calObserver) calObserver.disconnect();
  const blocks = document.querySelectorAll('.cal-month-block');
  if (!blocks.length || !('IntersectionObserver' in window)) return;

  calObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) {
        document.getElementById('calCurrentLabel').textContent = visible[0].target.dataset.monthLabel;
      }
    },
    { rootMargin: '-120px 0px -65% 0px', threshold: 0.05 }
  );
  blocks.forEach((b) => calObserver.observe(b));
}

function scrollToCurrentMonth(smooth = true) {
  const el = document.getElementById('calCurrentMonthBlock');
  if (el) {
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  }
}

/* =========================================================
   6. SETTINGS RENDER & EXPORT
   ========================================================= */
function renderSettings() {
  document.getElementById('autoTomorrowHourSelect').value = String(state.settings.autoTomorrowHour);

  const subjEl = document.getElementById('settingsSubjectList');
  subjEl.innerHTML = state.settings.subjects
    .map(
      (s, idx) => `
      <span class="manage-chip">
        <span>${escHtml(s)}</span>
        <button type="button" data-action="del-subject" data-idx="${idx}" aria-label="削除">✕</button>
      </span>`
    )
    .join('');
}

function exportAllIcs() {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MODO//Student Planner//JP',
    'CALSCALE:GREGORIAN'
  ];

  state.events.forEach((ev) => {
    if (!ev.startDate) return;
    const compactDate = ev.startDate.replace(/-/g, '');
    const nextCompact = addDays(ev.endDate || ev.startDate, 1).replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:modo-ev-${ev.id}@modo.local`);
    lines.push(`DTSTAMP:${compactDate}T000000Z`);
    if (ev.time && /^\d{2}:\d{2}$/.test(ev.time)) {
      lines.push(`DTSTART:${compactDate}T${ev.time.replace(':', '')}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate}`);
      lines.push(`DTEND;VALUE=DATE:${nextCompact}`);
    }
    if (ev.repeatWeekly) {
      lines.push('RRULE:FREQ=WEEKLY');
    }
    lines.push(`SUMMARY:${ev.title}`);
    if (ev.note) lines.push(`DESCRIPTION:${ev.note.replace(/\n/g, '\\n')}`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MODO_calendar_${toDateStr(new Date())}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('カレンダーを書き出しました');
}

/* =========================================================
   7. BOTTOM SHEETS, SWIPE-DOWN & FORMS
   ========================================================= */
function closeAllSheets() {
  document.getElementById('quickAddBtn').classList.remove('open');
  ['quickAddSheet', 'dynamicSheet', 'settingsModal'].forEach((id) => {
    const el = document.getElementById(id);
    el.classList.add('hidden');
    el.classList.remove('dragging');
    el.style.transform = '';
  });
  document.getElementById('quickAddBackdrop').classList.add('hidden');
  document.getElementById('modalBackdrop').classList.add('hidden');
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
  const bodyEl = document.getElementById('dynamicSheetBody');
  bodyEl.innerHTML = bodyHtml;
  bodyEl.scrollTop = 0;
  document.getElementById('modalBackdrop').classList.remove('hidden');
  document.getElementById('dynamicSheet').classList.remove('hidden');
}

function openSettingsModal() {
  closeAllSheets();
  renderSettings();
  document.getElementById('modalBackdrop').classList.remove('hidden');
  document.getElementById('settingsModal').classList.remove('hidden');
}

// スワイプダウンで閉じる（誤爆防止付き）
function attachSwipeToClose(sheetEl) {
  let startX = 0;
  let startY = 0;
  let currentY = 0;
  let canDrag = false;
  let isDragging = false;
  let startTime = 0;

  sheetEl.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      const bodyEl = sheetEl.querySelector('.sheet-body');
      const onHandle = Boolean(e.target.closest('.sheet-handle-area, .sheet-header'));
      const onInput = Boolean(e.target.closest('input, textarea, select'));
      if (onInput && !onHandle) {
        canDrag = false;
        return;
      }
      // ハンドル・ヘッダー上、またはスクロール最上部のみ開始許可
      canDrag = onHandle || !bodyEl || bodyEl.scrollTop <= 0;
      startX = touch.clientX;
      startY = touch.clientY;
      currentY = 0;
      isDragging = false;
      startTime = Date.now();
    },
    { passive: true }
  );

  sheetEl.addEventListener(
    'touchmove',
    (e) => {
      if (!canDrag || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (!isDragging) {
        // 横スワイプまたは上スワイプは即キャンセル（誤爆防止）
        if (Math.abs(dx) > Math.abs(dy) || dy < 8) {
          if (Math.abs(dx) > 10 || dy < -8) canDrag = false;
          return;
        }
        isDragging = true;
        sheetEl.classList.add('dragging');
      }

      if (dy > 0) {
        currentY = dy;
        sheetEl.style.transform = `translate(-50%, ${dy}px)`;
      }
    },
    { passive: true }
  );

  const endDrag = () => {
    if (!isDragging) return;
    sheetEl.classList.remove('dragging');
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentY / elapsed;
    if (currentY > 90 || (currentY > 45 && velocity > 0.45)) {
      closeAllSheets();
    } else {
      sheetEl.style.transform = '';
    }
    canDrag = false;
    isDragging = false;
    currentY = 0;
  };

  sheetEl.addEventListener('touchend', endDrag, { passive: true });
  sheetEl.addEventListener('touchcancel', endDrag, { passive: true });
}

// --- フォーム①：予定 ---
function openEventForm(editId = null, defaultDate = toDateStr(new Date())) {
  const existing = editId ? state.events.find((e) => e.id === editId) : null;
  const html = `
    <form id="eventForm" class="form-stack" data-edit-id="${existing ? existing.id : ''}">
      <div class="form-group">
        <label>タイトル</label>
        <input type="text" name="title" required placeholder="例：練習試合、三者面談" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>開始日</label>
          <input type="date" name="startDate" id="eventStartDate" required value="${escHtml(existing?.startDate || defaultDate)}" />
        </div>
        <div class="form-group">
          <label>終了日</label>
          <input type="date" name="endDate" id="eventEndDate" value="${escHtml(existing?.endDate || existing?.startDate || defaultDate)}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>時間</label>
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
        <label>メモ</label>
        <input type="text" name="note" placeholder="場所など" value="${escHtml(existing?.note || '')}" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '保存' : '追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '予定を編集' : '予定を追加', html);
}

// --- フォーム②：連絡 ---
function openMemoForm(defaultDate = toDateStr(new Date())) {
  const html = `
    <form id="memoForm" class="form-stack">
      <div class="form-group">
        <label>日付</label>
        <input type="date" name="date" required value="${escHtml(defaultDate)}" />
      </div>
      <div class="form-group">
        <label>内容</label>
        <input type="text" name="text" required placeholder="例：朝のHRでプリント回収" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">追加</button>
    </form>
  `;
  openDynamicSheet('連絡を追加', html);
}

// --- フォーム③：持ち物 ---
function openExtraItemForm(defaultDate = toDateStr(new Date())) {
  const html = `
    <form id="extraItemForm" class="form-stack">
      <div class="form-group">
        <label>日付</label>
        <input type="date" name="date" required value="${escHtml(defaultDate)}" />
      </div>
      <div class="form-group">
        <label>持ち物</label>
        <input type="text" name="name" required placeholder="例：体育着、関数電卓" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">追加</button>
    </form>
  `;
  openDynamicSheet('持ち物を追加', html);
}

// --- フォーム④：課題 ---
function openTaskForm(editId = null, defaultDate = '') {
  const existing = editId ? state.tasks.find((t) => t.id === editId) : null;
  const subjects = state.settings.subjects;
  const defaultSubj = existing ? existing.subject : subjects[0] || 'その他';

  const subjList = [...new Set([...subjects, ...(existing?.subject ? [existing.subject] : []), 'その他'])];
  const subjOptions = subjList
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
        <input type="text" name="title" required placeholder="例：ワーク p.32〜35" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>提出期限</label>
          <input type="date" name="dueDate" value="${escHtml(existing?.dueDate || defaultDate)}" />
        </div>
        <div class="form-group">
          <label>時間（分）</label>
          <input type="number" name="estMinutes" min="5" step="5" required value="${existing ? existing.estMinutes : 30}" />
        </div>
      </div>
      <div class="form-group">
        <label>メモ</label>
        <textarea name="memo" rows="2" placeholder="提出場所など">${escHtml(existing?.memo || '')}</textarea>
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '保存' : '追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '課題を編集' : '課題を追加', html);
}

// --- フォーム⑤：小テスト ---
function openQuizForm(editId = null, defaultDate = toDateStr(new Date())) {
  const existing = editId ? state.quizzes.find((q) => q.id === editId) : null;
  const subjects = state.settings.subjects;
  const defaultSubj = existing ? existing.subject : subjects[0] || 'その他';
  const subjList = [...new Set([...subjects, ...(existing?.subject ? [existing.subject] : []), 'その他'])];
  const subjOptions = subjList
    .map((s) => `<option value="${escHtml(s)}" ${s === defaultSubj ? 'selected' : ''}>${escHtml(s)}</option>`)
    .join('');

  const html = `
    <form id="quizForm" class="form-stack" data-edit-id="${existing ? existing.id : ''}">
      <div class="form-group">
        <label>教科</label>
        <select name="subject">${subjOptions}</select>
      </div>
      <div class="form-group">
        <label>タイトル</label>
        <input type="text" name="title" required placeholder="例：英単語テスト" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-group">
        <label>実施日</label>
        <input type="date" name="date" required value="${escHtml(existing?.date || defaultDate)}" />
      </div>
      <div class="form-group">
        <label>範囲</label>
        <textarea name="scope" rows="2" placeholder="例：単語 1〜100">${escHtml(existing?.scope || '')}</textarea>
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '保存' : '追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '小テストを編集' : '小テストを追加', html);
}

function openQuizRetestForm(quizId) {
  const q = state.quizzes.find((x) => x.id === quizId);
  if (!q) return;
  const nextWeek = addDays(toDateStr(new Date()), 3);
  const html = `
    <form id="quizRetestForm" class="form-stack" data-id="${q.id}">
      <p class="sub-text">「${escHtml(q.title)}」の再テスト日を設定します。</p>
      <div class="form-group">
        <label>再テスト実施日</label>
        <input type="date" name="date" required value="${nextWeek}" />
      </div>
      <button type="submit" class="primary-pill-btn full-width">再テストに設定</button>
    </form>
  `;
  openDynamicSheet('再テスト', html);
}

// --- フォーム⑥：試験（定期試験 / 模試） ---
function openExamForm(editId = null) {
  const existing = editId ? state.exams.find((ex) => ex.id === editId) : null;
  const isMock = existing?.type === 'mock';
  const existingSubjNames = existing ? (existing.subjects || []).map((s) => s.name) : state.settings.subjects;
  const allSubjChoices = [...new Set([...state.settings.subjects, ...existingSubjNames])];

  const subjectsHtml = allSubjChoices
    .map((s) => {
      const checked = existingSubjNames.includes(s);
      return `
        <label class="selectable-chip ${checked ? 'selected' : ''}" data-action="toggle-subj-chip">
          <input type="checkbox" name="subjects" value="${escHtml(s)}" ${checked ? 'checked' : ''} hidden />
          ${escHtml(s)}
        </label>`;
    })
    .join('');

  const html = `
    <form id="examForm" class="form-stack" data-edit-id="${existing ? existing.id : ''}">
      <div class="form-group">
        <label>種別</label>
        <select name="type" id="examTypeSelect" ${existing ? 'disabled' : ''}>
          <option value="regular" ${!isMock ? 'selected' : ''}>定期試験</option>
          <option value="mock" ${isMock ? 'selected' : ''}>模試</option>
        </select>
        ${existing ? `<input type="hidden" name="type" value="${existing.type}" />` : ''}
      </div>
      <div class="form-group">
        <label>試験名</label>
        <input type="text" name="title" required placeholder="例：学年末試験 / 全統模試" value="${escHtml(existing?.title || '')}" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>開始日</label>
          <input type="date" name="startDate" id="examStartDate" required value="${escHtml(existing?.startDate || toDateStr(new Date()))}" />
        </div>
        <div class="form-group ${isMock ? 'hidden' : ''}" id="examEndDateGroup">
          <label>終了日</label>
          <input type="date" name="endDate" id="examEndDate" value="${escHtml(existing?.endDate || existing?.startDate || toDateStr(new Date()))}" />
        </div>
      </div>
      <div class="form-group">
        <label>受ける科目</label>
        <div class="chip-select-wrap">${subjectsHtml}</div>
      </div>
      <div id="mockOverallGroup" class="form-stack ${isMock ? '' : 'hidden'}">
        <div class="form-row-2">
          <div class="form-group">
            <label>全体目標点</label>
            <input type="text" name="targetScore" placeholder="例：650" value="${escHtml(existing?.targetScore || '')}" />
          </div>
          <div class="form-group">
            <label>全体結果点</label>
            <input type="text" name="actualScore" placeholder="点数" value="${escHtml(existing?.actualScore || '')}" />
          </div>
        </div>
        <div class="form-group">
          <label>メモ</label>
          <textarea name="memo" rows="2">${escHtml(existing?.memo || '')}</textarea>
        </div>
      </div>
      <button type="submit" class="primary-pill-btn full-width">${existing ? '保存' : '追加'}</button>
    </form>
  `;
  openDynamicSheet(existing ? '試験を編集' : '試験を追加', html);
}

// --- モーダル：試験科目別詳細（定期試験・模試 共通対応） ---
function openExamSubjectDetail(examId, sIdx) {
  const exam = state.exams.find((ex) => ex.id === examId);
  if (!exam || !exam.subjects?.[sIdx]) return;
  const subj = exam.subjects[sIdx];
  const isRegular = exam.type === 'regular';

  const subtasksSection = isRegular
    ? (() => {
        const subtasksHtml = (subj.subtasks || []).length
          ? subj.subtasks
              .map(
                (st) => `
              <div class="subtask-row ${st.done ? 'done' : ''}" style="justify-content:space-between;">
                <label style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;">
                  <input type="checkbox" ${st.done ? 'checked' : ''}
                         data-action="toggle-exam-subtask" data-exam-id="${exam.id}" data-sidx="${sIdx}" data-st-id="${st.id}" />
                  <span class="subtask-text">${escHtml(st.text)}</span>
                </label>
                <div style="display:flex;gap:4px;flex-shrink:0;">
                  <button type="button" class="chip-btn ${st.pinned ? 'primary' : ''}"
                          data-action="pin-exam-subtask" data-exam-id="${exam.id}" data-sidx="${sIdx}" data-st-id="${st.id}">
                    ${st.pinned ? '📌 表示中' : 'ピン留め'}
                  </button>
                  <button type="button" class="mini-icon-btn"
                          data-action="del-exam-subtask" data-exam-id="${exam.id}" data-sidx="${sIdx}" data-st-id="${st.id}">✕</button>
                </div>
              </div>`
              )
              .join('')
          : `<p class="empty-hint">なし</p>`;

        return `
          <div class="sub-block">
            <div class="sub-block-head"><span class="sub-block-label">やること</span></div>
            <div style="margin-bottom:8px;">${subtasksHtml}</div>
            <form id="addExamSubtaskForm" class="inline-add-form" data-exam-id="${exam.id}" data-sidx="${sIdx}">
              <input type="text" name="text" placeholder="例：ワーク2周目" required />
              <button type="submit" class="chip-btn primary">追加</button>
            </form>
          </div>`;
      })()
    : '';

  const html = `
    <div class="form-stack">
      <form id="examSubjectMetaForm" class="form-stack" data-exam-id="${exam.id}" data-sidx="${sIdx}">
        ${
          isRegular
            ? `<div class="form-group">
                <label>範囲</label>
                <textarea name="scope" rows="2" placeholder="例：教科書 p.40〜78">${escHtml(subj.scope || '')}</textarea>
              </div>`
            : `<div class="form-group">
                <label>メモ</label>
                <textarea name="memo" rows="2">${escHtml(subj.memo || '')}</textarea>
              </div>`
        }
        <div class="form-row-2">
          <div class="form-group">
            <label>目標点</label>
            <input type="number" name="targetScore" placeholder="85" value="${escHtml(subj.targetScore ?? '')}" />
          </div>
          <div class="form-group">
            <label>結果点</label>
            <input type="number" name="actualScore" placeholder="点数" value="${escHtml(subj.actualScore ?? '')}" />
          </div>
        </div>
        <button type="submit" class="primary-pill-btn full-width">保存</button>
      </form>
      ${subtasksSection}
    </div>
  `;
  openDynamicSheet(`${exam.title} - ${subj.name}`, html);
}

// --- モーダル：カレンダー日付詳細 ---
function openCalendarDaySheet(dateStr) {
  const events = getEventsForDate(dateStr);
  const tasks = state.tasks.filter((t) => t.dueDate === dateStr);
  const quizzes = state.quizzes.filter((q) => q.date === dateStr);
  const exams = state.exams.filter((ex) => {
    const end = ex.endDate || ex.startDate;
    return ex.startDate && dateStr >= ex.startDate && dateStr <= end;
  });
  const memos = state.memos.filter((m) => m.date === dateStr);
  const items = state.extraItems.filter((it) => it.date === dateStr);

  const html = `
    <div class="form-stack">
      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">予定</span></div>
        ${
          events.length
            ? events
                .map(
                  (ev) => `
                <div class="event-row" style="justify-content:space-between;">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                    <span class="cat-dot cat-${ev.category || 'school'}"></span>
                    <span class="event-time">${escHtml(ev.time || '終日')}</span>
                    <span>${escHtml(ev.title)}</span>
                  </div>
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="mini-icon-btn" data-action="edit-event" data-id="${ev.id}" title="編集">✎</button>
                    <button type="button" class="mini-icon-btn" data-action="del-event" data-id="${ev.id}" title="削除">🗑</button>
                  </div>
                </div>`
                )
                .join('')
            : `<p class="empty-hint">予定なし</p>`
        }
      </div>

      <div class="sub-block">
        <div class="sub-block-head"><span class="sub-block-label">課題</span></div>
        ${
          tasks.length
            ? tasks.map((t) => renderTaskItemHtml(t, toDateStr(new Date()), true, null)).join('')
            : `<p class="empty-hint">なし</p>`
        }
      </div>

      ${
        quizzes.length
          ? `<div class="sub-block">
              <div class="sub-block-head"><span class="sub-block-label">小テスト</span></div>
              ${quizzes
                .map(
                  (q) => `<div class="event-row"><span class="subject-tag">${escHtml(q.subject)}</span><span>${escHtml(q.title)}</span></div>`
                )
                .join('')}
            </div>`
          : ''
      }

      ${
        exams.length
          ? `<div class="sub-block">
              <div class="sub-block-head"><span class="sub-block-label">試験</span></div>
              ${exams
                .map(
                  (ex) => `<div class="event-row"><span class="subject-tag">${ex.type === 'regular' ? '定期試験' : '模試'}</span><span>${escHtml(ex.title)}</span></div>`
                )
                .join('')}
            </div>`
          : ''
      }

      ${
        items.length
          ? `<div class="sub-block">
              <div class="sub-block-head"><span class="sub-block-label">持ち物</span></div>
              <div class="gear-chips-wrap">
                ${items
                  .map(
                    (it) => `<span class="manage-chip">${escHtml(it.name)}</span>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        memos.length
          ? `<div class="sub-block">
              <div class="sub-block-head"><span class="sub-block-label">連絡</span></div>
              ${memos.map((m) => `<div class="memo-item"><span>${escHtml(m.text)}</span></div>`).join('')}
            </div>`
          : ''
      }
    </div>
  `;
  openDynamicSheet(formatShortDate(dateStr), html);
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

  undoBtn.classList.toggle('hidden', !undoCallback);
  toastEl.classList.remove('hidden');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
    ui.undoSnapshot = null;
  }, 3000);
}

/* =========================================================
   9. INIT & EVENT DELEGATION
   ========================================================= */
function initApp() {
  applyTheme(state.settings.theme);
  renderAll();

  if (!state.settings.onboardingDone) {
    openOnboarding();
  }

  if ('serviceWorker' in navigator) {
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }

  // スワイプダウン対応を全シートへ登録
  ['quickAddSheet', 'dynamicSheet', 'settingsModal'].forEach((id) => {
    attachSwipeToClose(document.getElementById(id));
  });

  // 下部5タブ切替
  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      ui.activeTab = tab;
      document.querySelectorAll('.bottom-nav .nav-item').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab}`));
      renderAll();
      if (tab === 'calendar') {
        requestAnimationFrame(() => scrollToCurrentMonth(false));
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    });
  });

  // 左上「＋」ボタン
  document.getElementById('quickAddBtn').addEventListener('click', () => {
    const isOpen = document.getElementById('quickAddBtn').classList.contains('open');
    if (isOpen) closeAllSheets();
    else openQuickAddSheet();
  });

  // 6択ボトムシート
  document.querySelectorAll('#quickAddSheet .quick-add-card').forEach((card) => {
    card.addEventListener('click', () => {
      const type = card.dataset.create;
      if (type === 'event') openEventForm();
      else if (type === 'memo') openMemoForm();
      else if (type === 'item') openExtraItemForm();
      else if (type === 'task') openTaskForm();
      else if (type === 'quiz') openQuizForm();
      else if (type === 'exam') openExamForm();
    });
  });

  // 閉じるボタン・背景タップ
  document.getElementById('settingsBtn').addEventListener('click', openSettingsModal);
  document.getElementById('settingsCloseBtn').addEventListener('click', closeAllSheets);
  document.getElementById('quickAddCloseBtn').addEventListener('click', closeAllSheets);
  document.getElementById('dynamicSheetClose').addEventListener('click', closeAllSheets);
  document.getElementById('quickAddBackdrop').addEventListener('click', closeAllSheets);
  document.getElementById('modalBackdrop').addEventListener('click', closeAllSheets);

  // カレンダー「今日」ボタン
  document.getElementById('calTodayBtn').addEventListener('click', () => scrollToCurrentMonth(true));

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
  document.getElementById('taskConditionSelect').addEventListener('change', (e) => {
    ui.taskCondition = e.target.value;
    renderTasks();
  });
  document.getElementById('taskSubjectSelect').addEventListener('change', (e) => {
    ui.taskSubjectFilter = e.target.value;
    renderTasks();
  });

  // 試験フィルタ
  document.querySelectorAll('#examFilterSwitch .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.examFilter = btn.dataset.filter;
      renderExams();
    });
  });

  // オンボーディング操作
  document.getElementById('onboardingPrevBtn').addEventListener('click', () => {
    if (ui.onboardingStep > 0) {
      ui.onboardingStep--;
      renderOnboarding();
    }
  });
  document.getElementById('onboardingNextBtn').addEventListener('click', () => {
    if (ui.onboardingStep < ONBOARDING_SLIDES.length - 1) {
      ui.onboardingStep++;
      renderOnboarding();
    } else {
      finishOnboarding();
    }
  });
  document.getElementById('onboardingSkipBtn').addEventListener('click', () => {
    ui.onboardingStep = ONBOARDING_SLIDES.length - 1;
    renderOnboarding();
  });

  // 設定画面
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

  document.getElementById('reopenOnboardingBtn').addEventListener('click', () => {
    closeAllSheets();
    openOnboarding();
  });

  document.getElementById('exportIcsBtn').addEventListener('click', exportAllIcs);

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
      showToast(`${count}件取り込みました`);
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
        showToast('復元しました');
      } catch (err) {
        alert('ファイルの読み込みに失敗しました。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // トースト「元に戻す」
  document.getElementById('toastUndoBtn').addEventListener('click', () => {
    if (typeof ui.undoSnapshot === 'function') {
      ui.undoSnapshot();
      document.getElementById('toast').classList.add('hidden');
    }
  });

  /* ---------------- 動的クリック委譲 ---------------- */
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    // オンボーディング科目トグル
    if (action === 'ob-toggle-subject') {
      const s = target.dataset.subject;
      const idx = ui.onboardingSelectedSubjects.indexOf(s);
      if (idx >= 0) ui.onboardingSelectedSubjects.splice(idx, 1);
      else ui.onboardingSelectedSubjects.push(s);
      renderOnboarding();
      return;
    }

    // 持ち物チェック＆削除
    if (action === 'toggle-extra-item') {
      const item = state.extraItems.find((i) => i.id === target.dataset.id);
      if (item) {
        item.checked = !item.checked;
        saveState();
        renderHome();
      }
      return;
    }
    if (action === 'del-extra-item') {
      const deleted = state.extraItems.find((i) => i.id === target.dataset.id);
      if (!deleted) return;
      state.extraItems = state.extraItems.filter((i) => i.id !== deleted.id);
      saveState();
      renderHome();
      showToast('持ち物を削除しました', () => {
        state.extraItems.push(deleted);
        saveState();
        renderHome();
      });
      return;
    }

    // 課題アコーディオン開閉（アコーディオン内操作は除外）
    if (action === 'toggle-task-expand') {
      if (e.target.closest('[data-stop-expand="1"]')) return;
      const id = target.dataset.id;
      if (ui.expandedTaskIds.has(id)) ui.expandedTaskIds.delete(id);
      else ui.expandedTaskIds.add(id);
      renderHome();
      renderTasks();
      return;
    }

    // 課題完了チェック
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
        showToast('複製しました');
      }
      return;
    }
    if (action === 'del-task') {
      const deleted = state.tasks.find((t) => t.id === target.dataset.id);
      if (!deleted) return;
      state.tasks = state.tasks.filter((t) => t.id !== deleted.id);
      saveState();
      renderAll();
      showToast('削除しました', () => {
        state.tasks.push(deleted);
        saveState();
        renderAll();
      });
      return;
    }

    // 小テスト操作
    if (action === 'toggle-quiz-done') {
      const q = state.quizzes.find((x) => x.id === target.dataset.id);
      if (!q) return;
      q.done = !q.done;
      saveState();
      renderAll();
      return;
    }
    if (action === 'retest-quiz') {
      openQuizRetestForm(target.dataset.id);
      return;
    }
    if (action === 'edit-quiz') {
      openQuizForm(target.dataset.id);
      return;
    }
    if (action === 'del-quiz') {
      const deleted = state.quizzes.find((x) => x.id === target.dataset.id);
      if (!deleted) return;
      state.quizzes = state.quizzes.filter((x) => x.id !== deleted.id);
      saveState();
      renderAll();
      showToast('削除しました', () => {
        state.quizzes.push(deleted);
        saveState();
        renderAll();
      });
      return;
    }

    // 試験操作
    if (action === 'toggle-subj-chip') {
      const cb = target.querySelector('input[type="checkbox"]');
      if (cb) {
        setTimeout(() => target.classList.toggle('selected', cb.checked), 0);
      }
      return;
    }
    if (action === 'open-exam-subject') {
      openExamSubjectDetail(target.dataset.examId, Number(target.dataset.sidx));
      return;
    }
    if (action === 'pin-exam-subtask') {
      const exam = state.exams.find((ex) => ex.id === target.dataset.examId);
      const st = exam?.subjects?.[Number(target.dataset.sidx)]?.subtasks?.find((x) => x.id === target.dataset.stId);
      if (st) {
        st.pinned = !st.pinned;
        saveState();
        openExamSubjectDetail(exam.id, Number(target.dataset.sidx));
        renderHome();
      }
      return;
    }
    if (action === 'del-exam-subtask') {
      const exam = state.exams.find((ex) => ex.id === target.dataset.examId);
      const subj = exam?.subjects?.[Number(target.dataset.sidx)];
      if (subj) {
        subj.subtasks = subj.subtasks.filter((x) => x.id !== target.dataset.stId);
        saveState();
        openExamSubjectDetail(exam.id, Number(target.dataset.sidx));
        renderExams();
        renderHome();
      }
      return;
    }
    if (action === 'edit-exam') {
      openExamForm(target.dataset.id);
      return;
    }
    if (action === 'del-exam') {
      const deleted = state.exams.find((ex) => ex.id === target.dataset.id);
      if (!deleted) return;
      state.exams = state.exams.filter((ex) => ex.id !== deleted.id);
      saveState();
      renderAll();
      showToast('削除しました', () => {
        state.exams.push(deleted);
        saveState();
        renderAll();
      });
      return;
    }

    // カレンダー日付タップ・予定編集削除
    if (action === 'open-cal-day') {
      openCalendarDaySheet(target.dataset.date);
      return;
    }
    if (action === 'edit-event') {
      openEventForm(target.dataset.id);
      return;
    }
    if (action === 'del-event') {
      const deleted = state.events.find((ev) => ev.id === target.dataset.id);
      if (!deleted) return;
      state.events = state.events.filter((ev) => ev.id !== deleted.id);
      saveState();
      closeAllSheets();
      renderAll();
      showToast('削除しました', () => {
        state.events.push(deleted);
        saveState();
        renderAll();
      });
      return;
    }

    // 設定：科目削除
    if (action === 'del-subject') {
      state.settings.subjects.splice(Number(target.dataset.idx), 1);
      saveState();
      renderSettings();
      renderTasks();
      return;
    }
  });

  /* ---------------- input / change / submit 委譲 ---------------- */
  // スライダー：ドラッグ中はDOMを再構築せず数値・バーのみ即時更新（滑らか操作）
  document.addEventListener('input', (e) => {
    const target = e.target;
    if (target.dataset.action === 'slide-task-progress') {
      const task = state.tasks.find((t) => t.id === target.dataset.id);
      if (!task) return;
      const val = Number(target.value);
      const rem = Math.round(((Number(task.estMinutes) || 0) * (100 - val)) / 100);
      const card = target.closest('.task-card');
      if (card) {
        const pctEl = card.querySelector('.js-slider-pct');
        const remEl = card.querySelector('.js-task-rem');
        const subPctEl = card.querySelector('.js-task-pct');
        const barEl = card.querySelector('.js-task-bar');
        if (pctEl) pctEl.textContent = `${val}%`;
        if (remEl) remEl.textContent = `残${rem}分`;
        if (subPctEl) subPctEl.textContent = `${val}% / ${task.estMinutes}分`;
        if (barEl) barEl.style.width = `${val}%`;
      }
    }
  });

  document.addEventListener('change', (e) => {
    const target = e.target;

    // 課題スライダー確定（change）で保存・再描画
    if (target.dataset.action === 'slide-task-progress') {
      const task = state.tasks.find((t) => t.id === target.dataset.id);
      if (!task) return;
      const prevProgress = task.progress;
      const val = Number(target.value);
      task.progress = val;
      if (val >= 100) {
        task.completedAt = Date.now();
        saveState();
        renderAll();
        showToast(`「${task.title}」を完了しました`, () => {
          task.progress = prevProgress < 100 ? prevProgress : 80;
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
      return;
    }

    // 連絡メモ確認済み（元に戻す付き）
    if (target.dataset.action === 'dismiss-memo') {
      const deleted = state.memos.find((m) => m.id === target.dataset.id);
      if (!deleted) return;
      state.memos = state.memos.filter((m) => m.id !== deleted.id);
      saveState();
      renderHome();
      showToast('確認済みにしました', () => {
        state.memos.push(deleted);
        saveState();
        renderHome();
      });
      return;
    }

    // 試験やることチェック
    if (target.dataset.action === 'toggle-exam-subtask') {
      const exam = state.exams.find((ex) => ex.id === target.dataset.examId);
      const st = exam?.subjects?.[Number(target.dataset.sidx)]?.subtasks?.find((x) => x.id === target.dataset.stId);
      if (st) {
        st.done = target.checked;
        saveState();
        renderHome();
        renderExams();
        if (!document.getElementById('dynamicSheet').classList.contains('hidden')) {
          openExamSubjectDetail(exam.id, Number(target.dataset.sidx));
        }
      }
      return;
    }

    // 試験フォーム種別切替
    if (target.id === 'examTypeSelect') {
      const isMock = target.value === 'mock';
      document.getElementById('examEndDateGroup').classList.toggle('hidden', isMock);
      document.getElementById('mockOverallGroup').classList.toggle('hidden', !isMock);
      return;
    }

    // 開始日変更時に終了日を自動追従
    if (target.id === 'eventStartDate') {
      const endEl = document.getElementById('eventEndDate');
      if (endEl && (!endEl.value || endEl.value < target.value)) {
        endEl.value = target.value;
      }
    }
    if (target.id === 'examStartDate') {
      const endEl = document.getElementById('examEndDate');
      if (endEl && (!endEl.value || endEl.value < target.value)) {
        endEl.value = target.value;
      }
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;

    // オンボーディング独自科目追加
    if (form.id === 'onboardingAddSubjForm') {
      e.preventDefault();
      const input = document.getElementById('onboardingAddSubjInput');
      const val = input.value.trim();
      if (!val) return;
      if (!DEFAULT_SUBJECTS.includes(val) && !ui.onboardingCustomSubjects.includes(val)) {
        ui.onboardingCustomSubjects.push(val);
      }
      if (!ui.onboardingSelectedSubjects.includes(val)) {
        ui.onboardingSelectedSubjects.push(val);
      }
      renderOnboarding();
      return;
    }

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
      showToast(editId ? '保存しました' : '追加しました');
      return;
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
      showToast(editId ? '保存しました' : '追加しました');
      return;
    }

    // 3. 持ち物保存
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
      showToast('追加しました');
      return;
    }

    // 4. 連絡保存
    if (form.id === 'memoForm') {
      e.preventDefault();
      const fd = new FormData(form);
      state.memos.push({
        id: uid(),
        date: fd.get('date'),
        text: String(fd.get('text')).trim()
      });
      saveState();
      closeAllSheets();
      renderHome();
      showToast('追加しました');
      return;
    }

    // 5. 小テスト保存
    if (form.id === 'quizForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const editId = form.dataset.editId;
      const payload = {
        subject: fd.get('subject'),
        title: String(fd.get('title')).trim(),
        date: fd.get('date'),
        scope: String(fd.get('scope') || '').trim()
      };
      if (editId) {
        const idx = state.quizzes.findIndex((q) => q.id === editId);
        if (idx >= 0) state.quizzes[idx] = { ...state.quizzes[idx], ...payload };
      } else {
        state.quizzes.push({ id: uid(), ...payload, done: false, isRetest: false });
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast(editId ? '保存しました' : '追加しました');
      return;
    }

    // 6. 小テスト再テスト設定
    if (form.id === 'quizRetestForm') {
      e.preventDefault();
      const q = state.quizzes.find((x) => x.id === form.dataset.id);
      if (!q) return;
      const fd = new FormData(form);
      q.date = fd.get('date');
      q.done = false;
      q.isRetest = true;
      saveState();
      closeAllSheets();
      renderAll();
      showToast('再テストを設定しました');
      return;
    }

    // 7. 試験保存（定期試験 / 模試）
    if (form.id === 'examForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const editId = form.dataset.editId;
      const type = fd.get('type');
      const title = String(fd.get('title')).trim();
      const startDate = fd.get('startDate');
      const rawEnd = type === 'mock' ? startDate : fd.get('endDate') || startDate;
      const endDate = rawEnd < startDate ? startDate : rawEnd;
      const selectedNames = fd.getAll('subjects').map(String);

      if (editId) {
        const existing = state.exams.find((ex) => ex.id === editId);
        if (existing) {
          existing.title = title;
          existing.startDate = startDate;
          existing.endDate = endDate;
          existing.targetScore = String(fd.get('targetScore') || '').trim();
          existing.actualScore = String(fd.get('actualScore') || '').trim();
          existing.memo = String(fd.get('memo') || '').trim();
          const prevMap = new Map((existing.subjects || []).map((s) => [s.name, s]));
          existing.subjects = selectedNames.map(
            (name) =>
              prevMap.get(name) || {
                name,
                scope: '',
                targetScore: '',
                actualScore: '',
                memo: '',
                subtasks: []
              }
          );
        }
      } else {
        state.exams.push({
          id: uid(),
          type,
          title,
          startDate,
          endDate,
          subjects: selectedNames.map((name) => ({
            name,
            scope: '',
            targetScore: '',
            actualScore: '',
            memo: '',
            subtasks: []
          })),
          targetScore: String(fd.get('targetScore') || '').trim(),
          actualScore: String(fd.get('actualScore') || '').trim(),
          memo: String(fd.get('memo') || '').trim()
        });
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast(editId ? '保存しました' : '追加しました');
      return;
    }

    // 8. 試験科目詳細保存
    if (form.id === 'examSubjectMetaForm') {
      e.preventDefault();
      const exam = state.exams.find((ex) => ex.id === form.dataset.examId);
      const subj = exam?.subjects?.[Number(form.dataset.sidx)];
      if (!subj) return;
      const fd = new FormData(form);
      if (exam.type === 'regular') {
        subj.scope = String(fd.get('scope') || '').trim();
      } else {
        subj.memo = String(fd.get('memo') || '').trim();
      }
      subj.targetScore = fd.get('targetScore');
      subj.actualScore = fd.get('actualScore');
      saveState();
      renderExams();
      showToast('保存しました');
      return;
    }

    // 9. 定期試験やること追加
    if (form.id === 'addExamSubtaskForm') {
      e.preventDefault();
      const exam = state.exams.find((ex) => ex.id === form.dataset.examId);
      const subj = exam?.subjects?.[Number(form.dataset.sidx)];
      if (!subj) return;
      const val = form.querySelector('input[name="text"]').value.trim();
      if (!val) return;
      if (!Array.isArray(subj.subtasks)) subj.subtasks = [];
      subj.subtasks.push({ id: uid(), text: val, done: false, pinned: true });
      saveState();
      openExamSubjectDetail(exam.id, Number(form.dataset.sidx));
      renderExams();
      renderHome();
      return;
    }
  });
}

document.addEventListener('DOMContentLoaded', initApp);
