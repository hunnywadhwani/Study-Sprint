/* StudySprint — Smart Study Planner
   Pure Vanilla JavaScript (ES6+)
   No frameworks · No external libraries · Offline LocalStorage persistence */

(function () {
  'use strict';

  /* ========================================================================
     1. Constants & Configuration
     ======================================================================== */
  const STORAGE_KEYS = {
    sessions: 'studysprint_sessions_v1',
    settings: 'studysprint_settings_v1',
    exams: 'studysprint_exams_v1',
  };

  const SUBJECTS = [
    'Maths',
    'Science',
    'Physics',
    'Chemistry',
    'Biology',
    'English',
    'Computer Science',
    'History',
    'Geography',
    'Other',
  ];

  const SUBJECT_COLORS = {
    Maths: '#5b46f6',
    Science: '#0ea5a4',
    Physics: '#2563eb',
    Chemistry: '#9333ea',
    Biology: '#0d8a5e',
    English: '#d97706',
    'Computer Science': '#4f46e5',
    History: '#b45309',
    Geography: '#0284c7',
    Other: '#64748b',
  };

  const CONFIDENCE_LABELS = {
    1: 'Very Low',
    2: 'Low',
    3: 'Average',
    4: 'Good',
    5: 'Excellent',
  };

  const DEFAULT_SETTINGS = {
    weeklyGoalHours: 10,
    theme: 'light',
    activeSubjects: SUBJECTS.slice(),
  };

  const TIMER_DURATIONS = {
    focus: 25 * 60,
    short: 5 * 60,
  };

  const TIMER_RING_CIRCUMFERENCE = 2 * Math.PI * 88;
  const BASE_TITLE = 'StudySprint — Smart Study Planner';

  /* ========================================================================
     2. Application State
     ======================================================================== */
  const state = {
    sessions: [],
    settings: { ...DEFAULT_SETTINGS, activeSubjects: SUBJECTS.slice() },
    exams: [],
    currentView: 'dashboard',
    filters: {
      search: '',
      subject: '',
      startDate: '',
      endDate: '',
    },
    selectedConfidence: 0,
    confirmCallback: null,
    timer: {
      mode: 'focus',
      durationSec: TIMER_DURATIONS.focus,
      remainingSec: TIMER_DURATIONS.focus,
      running: false,
      completedFocusReady: false,
      endTimestamp: null,
      intervalId: null,
    },
  };

  /* ========================================================================
     3. Pure Utility Helpers (Dates, Formatting, Security)
     ======================================================================== */
  function pad2(num) {
    return String(num).padStart(2, '0');
  }

  function getTodayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function isValidDateString(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const parts = value.split('-').map(Number);
    const year = parts[0];
    const month = parts[1];
    const day = parts[2];
    if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
      return false;
    }
    const check = new Date(year, month - 1, day);
    return (
      check.getFullYear() === year &&
      check.getMonth() === month - 1 &&
      check.getDate() === day
    );
  }

  function toUtcDayMs(dateKey) {
    const parts = dateKey.split('-').map(Number);
    return Date.UTC(parts[0], parts[1] - 1, parts[2]);
  }

  function diffCalendarDays(earlierKey, laterKey) {
    if (!isValidDateString(earlierKey) || !isValidDateString(laterKey)) {
      return NaN;
    }
    const msPerDay = 86400000;
    return Math.round((toUtcDayMs(laterKey) - toUtcDayMs(earlierKey)) / msPerDay);
  }

  function shiftDateKey(dateKey, deltaDays) {
    const parts = dateKey.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  function formatDisplayDate(dateKey, withRelative) {
    if (!isValidDateString(dateKey)) return dateKey;
    const todayKey = getTodayKey();
    if (withRelative) {
      const diff = diffCalendarDays(dateKey, todayKey);
      if (diff === 0) return 'Today';
      if (diff === 1) return 'Yesterday';
    }
    const parts = dateKey.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function formatShortDay(dateKey) {
    const parts = dateKey.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString(undefined, { weekday: 'short' });
  }

  function formatDuration(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const hrs = Math.floor(total / 60);
    const mins = total % 60;
    if (hrs === 0) return `${mins} min`;
    if (mins === 0) return `${hrs} hr`;
    return `${hrs} hr ${mins} min`;
  }

  function formatDurationProse(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const hrs = Math.floor(total / 60);
    const mins = total % 60;
    if (hrs === 0) return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
    if (mins === 0) return `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
    return `${hrs} ${hrs === 1 ? 'hr' : 'hr'} ${mins} min`;
  }

  function formatHoursDecimal(hours) {
    const rounded = Math.round(hours * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded} hr` : `${rounded.toFixed(1)} hr`;
  }

  function formatTimerClock(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${pad2(m)}:${pad2(s)}`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function generateId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function getSubjectColor(subject) {
    return SUBJECT_COLORS[subject] || '#64748b';
  }

  function sortSessionsNewestFirst(list) {
    return list.slice().sort((a, b) => {
      if (a.date !== b.date) {
        return a.date < b.date ? 1 : -1;
      }
      const timeA = Number(a.createdAt) || 0;
      const timeB = Number(b.createdAt) || 0;
      if (timeA !== timeB) return timeB - timeA;
      return a.id < b.id ? 1 : -1;
    });
  }

  function getGreetingCopy() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /* ========================================================================
     4. Safe LocalStorage Persistence
     ======================================================================== */
  function safeReadStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (err) {
      console.warn(`StudySprint: could not read "${key}" from LocalStorage.`, err);
      return fallback;
    }
  }

  function safeWriteStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.warn(`StudySprint: could not save "${key}" to LocalStorage.`, err);
      showToast('Could not save changes to browser storage.', 'error');
      return false;
    }
  }

  function sanitizeSession(item) {
    if (!item || typeof item !== 'object') return null;
    if (!isValidDateString(item.date)) return null;
    const subject = SUBJECTS.includes(item.subject) ? item.subject : null;
    const topic = typeof item.topic === 'string' ? item.topic.trim().slice(0, 100) : '';
    const minutes = Number(item.minutes);
    const confidence = Number(item.confidence);
    if (
      !subject ||
      !topic ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 1440 ||
      !Number.isInteger(confidence) ||
      confidence < 1 ||
      confidence > 5
    ) {
      return null;
    }
    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : generateId('s'),
      date: item.date,
      subject,
      topic,
      minutes,
      confidence,
      createdAt: Number(item.createdAt) || Date.now(),
      isDemo: Boolean(item.isDemo),
    };
  }

  function sanitizeSettings(raw) {
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_SETTINGS, activeSubjects: SUBJECTS.slice() };
    }
    const goal = Number(raw.weeklyGoalHours);
    const weeklyGoalHours = Number.isFinite(goal) && goal >= 0.5 && goal <= 168 ? goal : 10;
    const theme = raw.theme === 'dark' ? 'dark' : 'light';
    const activeSubjects = Array.isArray(raw.activeSubjects)
      ? raw.activeSubjects.filter((s) => SUBJECTS.includes(s))
      : SUBJECTS.slice();
    return {
      weeklyGoalHours,
      theme,
      activeSubjects,
    };
  }

  function sanitizeExam(item) {
    if (!item || typeof item !== 'object') return null;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
    if (!name || !isValidDateString(item.date)) return null;
    const subject = SUBJECTS.includes(item.subject) ? item.subject : '';
    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : generateId('e'),
      name,
      date: item.date,
      subject,
    };
  }

  function loadAllState() {
    const rawSessions = safeReadStorage(STORAGE_KEYS.sessions, []);
    state.sessions = Array.isArray(rawSessions)
      ? sortSessionsNewestFirst(rawSessions.map(sanitizeSession).filter(Boolean))
      : [];

    const rawSettings = safeReadStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    state.settings = sanitizeSettings(rawSettings);

    const rawExams = safeReadStorage(STORAGE_KEYS.exams, []);
    state.exams = Array.isArray(rawExams) ? rawExams.map(sanitizeExam).filter(Boolean) : [];
  }

  function saveSessions() {
    state.sessions = sortSessionsNewestFirst(state.sessions);
    safeWriteStorage(STORAGE_KEYS.sessions, state.sessions);
  }

  function saveSettings() {
    safeWriteStorage(STORAGE_KEYS.settings, state.settings);
  }

  function saveExams() {
    safeWriteStorage(STORAGE_KEYS.exams, state.exams);
  }

  /* ========================================================================
     5. Reusable Analytics & Smart Calculations (F5, F6, Streaks, Coach)
     ======================================================================== */
  function computeAnalytics() {
    const todayKey = getTodayKey();
    const goalHours = state.settings.weeklyGoalHours;
    const goalMinutes = Math.round(goalHours * 60);

    // Rolling last 7 calendar days including today (diff 0..6)
    const last7Sessions = state.sessions.filter((entry) => {
      const diff = diffCalendarDays(entry.date, todayKey);
      return diff >= 0 && diff <= 6;
    });

    const weeklyMinutes = last7Sessions.reduce((sum, s) => sum + s.minutes, 0);
    const weeklyHours = weeklyMinutes / 60;
    const rawPercent = goalHours > 0 ? (weeklyHours / goalHours) * 100 : 0;
    const progressPercent = Math.min(rawPercent, 100);
    const remainingMinutes = Math.max(goalMinutes - weeklyMinutes, 0);
    const remainingHours = Math.max(goalHours - weeklyHours, 0);

    const last7AvgConfidence =
      last7Sessions.length > 0
        ? last7Sessions.reduce((sum, s) => sum + s.confidence, 0) / last7Sessions.length
        : null;

    // Daily buckets for the last 7 calendar dates (oldest -> today)
    const dailyBuckets = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const key = shiftDateKey(todayKey, -offset);
      const dayMinutes = last7Sessions
        .filter((s) => s.date === key)
        .reduce((sum, s) => sum + s.minutes, 0);
      dailyBuckets.push({
        dateKey: key,
        label: offset === 0 ? 'Today' : formatShortDay(key),
        shortDate: key.slice(5),
        minutes: dayMinutes,
      });
    }

    // Subject-wise totals for last 7 days
    const weeklySubjectMap = new Map();
    for (const s of last7Sessions) {
      const current = weeklySubjectMap.get(s.subject) || { subject: s.subject, minutes: 0, sessions: 0 };
      current.minutes += s.minutes;
      current.sessions += 1;
      weeklySubjectMap.set(s.subject, current);
    }
    const weeklyBySubject = Array.from(weeklySubjectMap.values()).sort(
      (a, b) => b.minutes - a.minutes || a.subject.localeCompare(b.subject)
    );

    // Subject-wise all-time stats (confidence, last studied date, total minutes)
    const allSubjectMap = new Map();
    for (const s of state.sessions) {
      const current = allSubjectMap.get(s.subject) || {
        subject: s.subject,
        minutes: 0,
        sessions: 0,
        confidenceSum: 0,
        lastDate: s.date,
      };
      current.minutes += s.minutes;
      current.sessions += 1;
      current.confidenceSum += s.confidence;
      if (s.date > current.lastDate) {
        current.lastDate = s.date;
      }
      allSubjectMap.set(s.subject, current);
    }
    const allBySubject = Array.from(allSubjectMap.values()).map((row) => ({
      ...row,
      avgConfidence: row.confidenceSum / row.sessions,
      daysSinceLast: diffCalendarDays(row.lastDate, todayKey),
    }));

    // Weakest subject by lowest average confidence across all recorded sessions
    const weakestSubject =
      allBySubject.length > 0
        ? allBySubject.slice().sort((a, b) => {
            if (Math.abs(a.avgConfidence - b.avgConfidence) > 1e-6) {
              return a.avgConfidence - b.avgConfidence;
            }
            if (a.sessions !== b.sessions) return b.sessions - a.sessions;
            return a.subject.localeCompare(b.subject);
          })[0]
        : null;

    // Most and least studied subjects
    const mostStudiedWeekly = weeklyBySubject.length > 0 ? weeklyBySubject[0] : null;
    const mostStudiedAll =
      allBySubject.length > 0
        ? allBySubject.slice().sort((a, b) => b.minutes - a.minutes || a.subject.localeCompare(b.subject))[0]
        : null;
    const leastStudiedWeekly =
      weeklyBySubject.length > 1 ? weeklyBySubject[weeklyBySubject.length - 1] : null;
    const leastStudiedAll =
      allBySubject.length > 1
        ? allBySubject.slice().sort((a, b) => a.minutes - b.minutes || a.subject.localeCompare(b.subject))[0]
        : null;

    // Low-confidence subjects (average < 3.0)
    const lowConfidenceSubjects = allBySubject
      .filter((row) => row.avgConfidence < 3.0)
      .sort((a, b) => a.avgConfidence - b.avgConfidence);

    // Study Streaks
    const streak = computeStreaks(todayKey);

    // Smart Alerts (F6)
    const overdueAlerts = allBySubject
      .filter(
        (row) =>
          state.settings.activeSubjects.includes(row.subject) &&
          Number.isFinite(row.daysSinceLast) &&
          row.daysSinceLast >= 3
      )
      .sort((a, b) => b.daysSinceLast - a.daysSinceLast || a.subject.localeCompare(b.subject))
      .map((row) => ({
        type: 'inactivity',
        severity: 'warning',
        kicker: 'Revision reminder',
        subject: row.subject,
        days: row.daysSinceLast,
        message: `You haven't studied ${row.subject} for ${row.daysSinceLast} days. Time to revise it!`,
      }));

    let goalAlert;
    if (weeklyMinutes >= goalMinutes) {
      const extraMinutes = weeklyMinutes - goalMinutes;
      goalAlert = {
        type: 'goal',
        severity: 'success',
        kicker: 'Weekly goal reached',
        message:
          extraMinutes > 0
            ? `Great work! You achieved your ${formatHoursDecimal(goalHours)} target and studied ${formatDurationProse(extraMinutes)} beyond it.`
            : `Great work! You hit your exact ${formatHoursDecimal(goalHours)} target for the last 7 days.`,
      };
    } else {
      goalAlert = {
        type: 'goal',
        severity: 'info',
        kicker: 'Weekly goal reminder',
        message: `You're ${formatDurationProse(remainingMinutes)} short of this week's target.`,
      };
    }

    return {
      todayKey,
      goalHours,
      goalMinutes,
      last7Sessions,
      weeklyMinutes,
      weeklyHours,
      rawPercent,
      progressPercent,
      remainingMinutes,
      remainingHours,
      last7AvgConfidence,
      dailyBuckets,
      weeklyBySubject,
      allBySubject,
      weakestSubject,
      mostStudiedWeekly,
      mostStudiedAll,
      leastStudiedWeekly,
      leastStudiedAll,
      lowConfidenceSubjects,
      overdueAlerts,
      goalAlert,
      streak,
    };
  }

  function computeStreaks(todayKey) {
    const uniqueDates = Array.from(new Set(state.sessions.map((s) => s.date))).sort();
    if (uniqueDates.length === 0) {
      return { current: 0, longest: 0, studiedToday: false, atRisk: false };
    }

    const dateSet = new Set(uniqueDates);
    const studiedToday = dateSet.has(todayKey);
    const yesterdayKey = shiftDateKey(todayKey, -1);

    let current = 0;
    let cursor = studiedToday ? todayKey : dateSet.has(yesterdayKey) ? yesterdayKey : null;
    const atRisk = !studiedToday && cursor === yesterdayKey;

    while (cursor && dateSet.has(cursor)) {
      current += 1;
      cursor = shiftDateKey(cursor, -1);
    }

    let longest = 1;
    let run = 1;
    for (let i = 1; i < uniqueDates.length; i += 1) {
      const gap = diffCalendarDays(uniqueDates[i - 1], uniqueDates[i]);
      if (gap === 1) {
        run += 1;
        if (run > longest) longest = run;
      } else if (gap > 1) {
        run = 1;
      }
    }

    return { current, longest, studiedToday, atRisk };
  }

  function computeCoachRecommendations(analytics) {
    const recs = [];

    if (state.sessions.length === 0) {
      recs.push({
        kicker: 'Getting started',
        title: 'Log your first focused session',
        body: 'Once you save a study session, StudySprint analyzes your subject frequency, confidence scores, and weekly target pace to build tailored rule-based suggestions.',
      });
      recs.push({
        kicker: 'Recommended rhythm',
        title: 'Try a 25-minute sprint',
        body: 'Use the Focus Timer above for one distraction-free block, then record the topic and your honest confidence rating from 1 to 5.',
      });
      return recs;
    }

    // Upcoming exam within 14 days
    const upcomingExams = state.exams
      .map((ex) => ({ ...ex, daysLeft: diffCalendarDays(analytics.todayKey, ex.date) }))
      .filter((ex) => ex.daysLeft >= 0 && ex.daysLeft <= 14)
      .sort((a, b) => a.daysLeft - b.daysLeft);

    if (upcomingExams.length > 0) {
      const soonest = upcomingExams[0];
      const dayText =
        soonest.daysLeft === 0
          ? 'today'
          : soonest.daysLeft === 1
          ? 'tomorrow'
          : `in ${soonest.daysLeft} days`;
      recs.push({
        kicker: 'Upcoming exam',
        title: `Prioritize ${soonest.name} (${dayText})`,
        body: soonest.subject
          ? `Schedule targeted practice in ${soonest.subject} and focus on active recall for your lowest-confidence topics.`
          : 'Dedicate your next two focus sprints to timed review and practice questions before exam day.',
      });
    }

    // Overdue subject rule
    if (analytics.overdueAlerts.length > 0) {
      const top = analytics.overdueAlerts[0];
      recs.push({
        kicker: 'Spacing reminder',
        title: `Revisit ${top.subject} soon`,
        body: `It has been ${top.days} calendar days since your last ${top.subject} session. A brief 25–30 minute refresher helps retain key concepts.`,
      });
    }

    // Low confidence rule
    if (analytics.weakestSubject && analytics.weakestSubject.avgConfidence < 3.5) {
      const w = analytics.weakestSubject;
      recs.push({
        kicker: 'Confidence boost',
        title: `Strengthen ${w.subject} fundamentals`,
        body: `Your average confidence in ${w.subject} is ${w.avgConfidence.toFixed(1)}/5 across ${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}. Break the next topic into smaller sub-goals and review solved examples.`,
      });
    }

    // Weekly goal pace rule
    if (analytics.weeklyMinutes >= analytics.goalMinutes) {
      recs.push({
        kicker: 'Goal pace',
        title: 'Maintain your winning momentum',
        body: `You've already achieved your ${formatHoursDecimal(analytics.goalHours)} weekly goal. Keep sessions lighter and focus on reviewing weaker concepts.`,
      });
    } else if (analytics.progressPercent >= 70) {
      recs.push({
        kicker: 'Almost there',
        title: 'Close out your weekly goal',
        body: `You're at ${Math.round(analytics.progressPercent)}% of your target with just ${formatDurationProse(analytics.remainingMinutes)} left. One or two focused sessions will complete it.`,
      });
    } else {
      const dailySuggestion = Math.max(15, Math.ceil(analytics.remainingMinutes / 3));
      recs.push({
        kicker: 'Pacing plan',
        title: `Aim for ~${formatDuration(dailySuggestion)} per day`,
        body: `To cover the remaining ${formatDurationProse(analytics.remainingMinutes)} smoothly, split it into short daily blocks rather than cramming at once.`,
      });
    }

    // Streak nudge
    if (analytics.streak.atRisk && recs.length < 4) {
      recs.push({
        kicker: 'Streak alert',
        title: `Protect your ${analytics.streak.current}-day streak`,
        body: 'You studied yesterday! Logging even a short 20-minute review today keeps your consecutive-day streak alive.',
      });
    }

    return recs.slice(0, 4);
  }

  /* ========================================================================
     6. Rendering Helpers (SVG Icons & Components)
     ======================================================================== */
  function alertIconSvg(severity) {
    if (severity === 'success') {
      return '<svg class="alert-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.3 2.3 4.7-5"/></svg>';
    }
    if (severity === 'warning') {
      return '<svg class="alert-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>';
    }
    return '<svg class="alert-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>';
  }

  function confidenceBarsHtml(rating) {
    const levelClass = rating <= 2 ? 'is-low' : rating >= 4 ? 'is-high' : '';
    let bars = '';
    for (let i = 1; i <= 5; i += 1) {
      bars += `<span class="conf-bar-seg ${i <= rating ? 'is-filled' : ''} ${levelClass}"></span>`;
    }
    const label = CONFIDENCE_LABELS[rating] || '';
    return `<span class="conf-text" title="${escapeHtml(label)}"><span class="conf-bars" aria-hidden="true">${bars}</span><span>${rating}/5</span></span>`;
  }

  function renderEmptyStateHtml(title, desc, actionHtml) {
    return `
      <div class="empty-state">
        <div class="empty-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
        </div>
        <div class="empty-title">${escapeHtml(title)}</div>
        <p class="empty-desc">${escapeHtml(desc)}</p>
        ${actionHtml ? `<div class="empty-actions">${actionHtml}</div>` : ''}
      </div>
    `;
  }

  function renderSubjectChartHtml(weeklyBySubject, weeklyMinutes, compact) {
    if (weeklyBySubject.length === 0) {
      return renderEmptyStateHtml(
        'No weekly study data yet',
        'Add a study session from the last 7 days to compare time across subjects.',
        compact ? '' : '<button type="button" class="btn btn-primary btn-sm" data-open-session-modal>Add Study Session</button>'
      );
    }

    const rowsToShow = compact ? weeklyBySubject.slice(0, 5) : weeklyBySubject;
    const maxMinutes = Math.max(...weeklyBySubject.map((r) => r.minutes), 1);

    let html = '<div class="subject-chart-list">';
    for (const row of rowsToShow) {
      const ratio = Math.max(row.minutes / maxMinutes, 0.02);
      const share = weeklyMinutes > 0 ? Math.round((row.minutes / weeklyMinutes) * 100) : 0;
      const color = getSubjectColor(row.subject);
      html += `
        <div class="subject-bar-row">
          <div class="subject-bar-head">
            <span class="subject-name-wrap">
              <span class="subject-swatch" style="background:${color};" aria-hidden="true"></span>
              <span>${escapeHtml(row.subject)}</span>
            </span>
            <span class="subject-bar-meta">${escapeHtml(formatDuration(row.minutes))} · ${share}%</span>
          </div>
          <div class="subject-bar-track" aria-hidden="true">
            <div class="subject-bar-fill" style="background:${color}; transform: scaleX(${ratio.toFixed(4)});"></div>
          </div>
        </div>
      `;
    }
    html += '</div>';
    return html;
  }

  function renderDailyChartSvg(dailyBuckets) {
    const hasAny = dailyBuckets.some((b) => b.minutes > 0);
    if (!hasAny) {
      return renderEmptyStateHtml(
        'No daily activity yet',
        'Your last 7 calendar days will appear as columns once you log a session.',
        ''
      );
    }

    const width = 560;
    const height = 220;
    const padTop = 26;
    const padBottom = 38;
    const padLeft = 18;
    const padRight = 18;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const maxVal = Math.max(...dailyBuckets.map((b) => b.minutes), 60);
    const stepW = plotW / dailyBuckets.length;
    const barW = Math.min(42, stepW * 0.56);

    const gridColor = 'var(--divider)';
    const textMuted = 'var(--text-muted)';
    const textPrimary = 'var(--text-primary)';

    let svg = `<svg class="daily-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily study minutes for the last 7 days">`;

    // Horizontal reference lines
    for (let i = 0; i <= 2; i += 1) {
      const y = padTop + (plotH * i) / 2;
      svg += `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="${gridColor}" stroke-width="1" />`;
    }

    dailyBuckets.forEach((bucket, index) => {
      const centerX = padLeft + stepW * index + stepW / 2;
      const barH = bucket.minutes > 0 ? Math.max((bucket.minutes / maxVal) * plotH, 6) : 0;
      const x = centerX - barW / 2;
      const y = padTop + plotH - barH;
      const isToday = index === dailyBuckets.length - 1;
      const fill = isToday ? '#5b46f6' : '#2563eb';
      const tooltip = `${formatDisplayDate(bucket.dateKey, true)}: ${formatDuration(bucket.minutes)}`;

      svg += `<g><title>${escapeHtml(tooltip)}</title>`;
      if (bucket.minutes > 0) {
        svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="${fill}" opacity="${isToday ? '1' : '0.82'}" />`;
        svg += `<text x="${centerX.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" fill="${textPrimary}" font-size="11.5" font-weight="600" font-family="var(--font-mono)">${bucket.minutes}m</text>`;
      } else {
        svg += `<rect x="${x.toFixed(1)}" y="${(padTop + plotH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="var(--border-strong)" />`;
      }
      svg += `<text x="${centerX.toFixed(1)}" y="${(height - 14).toFixed(1)}" text-anchor="middle" fill="${isToday ? textPrimary : textMuted}" font-size="12" font-weight="${isToday ? '700' : '500'}">${escapeHtml(bucket.label)}</text>`;
      svg += `</g>`;
    });

    svg += '</svg>';
    return svg;
  }

  function renderAlertsHtml(analytics, limit) {
    const items = [];

    // Goal alert first
    items.push(analytics.goalAlert);

    // Overdue revision alerts (F6 Alert 1)
    for (const overdue of analytics.overdueAlerts) {
      items.push(overdue);
    }

    const slice = typeof limit === 'number' ? items.slice(0, limit) : items;

    let html = '';
    for (const item of slice) {
      const actionBtn =
        item.type === 'inactivity'
          ? `<button type="button" class="alert-action" data-quick-subject="${escapeHtml(item.subject)}">Log ${escapeHtml(item.subject)} session</button>`
          : '';
      html += `
        <div class="alert-item is-${item.severity}">
          ${alertIconSvg(item.severity)}
          <div class="alert-body">
            <div class="alert-kicker">${escapeHtml(item.kicker)}</div>
            <div class="alert-message">${escapeHtml(item.message)}</div>
            ${actionBtn}
          </div>
        </div>
      `;
    }

    if (typeof limit === 'number' && items.length > limit) {
      html += `<div style="font-size:12.5px; color:var(--text-muted); padding:2px 2px 0;">+${items.length - limit} more revision ${items.length - limit === 1 ? 'reminder' : 'reminders'} in Analytics</div>`;
    }

    return html;
  }

  /* ========================================================================
     7. Full Application Render Pipeline
     ======================================================================== */
  function renderAll() {
    const analytics = computeAnalytics();

    applyTheme(state.settings.theme);
    renderSidebarSummary(analytics);
    renderDashboard(analytics);
    renderHistory();
    renderAnalytics(analytics);
    renderTools(analytics);
    renderSettings();
  }

  function applyTheme(theme) {
    const safeTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', safeTheme);
    const switchBtn = document.getElementById('settings-theme-switch');
    const sidebarLabel = document.getElementById('sidebar-theme-label');
    const themeIcon = document.getElementById('theme-icon-moon');
    if (switchBtn) {
      switchBtn.setAttribute('aria-checked', safeTheme === 'dark' ? 'true' : 'false');
    }
    if (sidebarLabel) {
      sidebarLabel.textContent = safeTheme === 'dark' ? 'Light mode' : 'Dark mode';
    }
    if (themeIcon) {
      themeIcon.innerHTML =
        safeTheme === 'dark'
          ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
          : '<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"></path>';
    }
  }

  function renderSidebarSummary(analytics) {
    const curEl = document.getElementById('sidebar-streak-current');
    const bestEl = document.getElementById('sidebar-streak-best');
    const cur = analytics.streak.current;
    if (curEl) {
      curEl.textContent = `${cur} ${cur === 1 ? 'day' : 'days'}`;
    }
    if (bestEl) {
      bestEl.textContent = `Best ${analytics.streak.longest}`;
    }
  }

  function renderDashboard(analytics) {
    const todayDisplay = new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    document.getElementById('dashboard-date').textContent = todayDisplay;
    document.getElementById('dashboard-greeting').textContent = getGreetingCopy();

    const motivationEl = document.getElementById('dashboard-motivation');
    if (state.sessions.length === 0) {
      motivationEl.textContent = 'Start with one focused study session today—consistency compounds quickly.';
    } else if (analytics.weeklyMinutes >= analytics.goalMinutes) {
      motivationEl.textContent = 'You met your weekly study target. Keep the momentum steady with light revision.';
    } else if (analytics.streak.current >= 3) {
      motivationEl.textContent = `${analytics.streak.current}-day streak active. Stay focused and protect your consistency.`;
    } else {
      motivationEl.textContent = `Small steps add up. You have ${formatDurationProse(analytics.remainingMinutes)} left to reach this week's target.`;
    }

    // Welcome banner only when 0 records exist
    const welcomeBanner = document.getElementById('welcome-banner');
    welcomeBanner.hidden = state.sessions.length > 0;

    // KPI Cards
    document.getElementById('kpi-total-hours').textContent = formatHoursDecimal(analytics.weeklyHours);
    document.getElementById('kpi-total-hours-detail').textContent =
      analytics.weeklyMinutes > 0
        ? `${formatDuration(analytics.weeklyMinutes)} in last 7 days`
        : 'Last 7 calendar days';

    document.getElementById('kpi-sessions-count').textContent = String(analytics.last7Sessions.length);
    document.getElementById('kpi-sessions-detail').textContent =
      state.sessions.length === analytics.last7Sessions.length
        ? 'In the last 7 days'
        : `${state.sessions.length} total saved`;

    const avgConfEl = document.getElementById('kpi-avg-confidence');
    const confDetailEl = document.getElementById('kpi-confidence-detail');
    if (analytics.last7AvgConfidence !== null) {
      avgConfEl.textContent = `${analytics.last7AvgConfidence.toFixed(1)} / 5`;
      const rounded = Math.round(analytics.last7AvgConfidence);
      confDetailEl.textContent = `${CONFIDENCE_LABELS[rounded] || 'Average'} (last 7 days)`;
    } else if (state.sessions.length > 0) {
      const allAvg =
        state.sessions.reduce((sum, s) => sum + s.confidence, 0) / state.sessions.length;
      avgConfEl.textContent = `${allAvg.toFixed(1)} / 5`;
      confDetailEl.textContent = 'All-time (none in last 7 days)';
    } else {
      avgConfEl.textContent = '—';
      confDetailEl.textContent = 'No sessions recorded yet';
    }

    const goalPctRounded = Math.round(analytics.progressPercent);
    document.getElementById('kpi-goal-percent').textContent = `${goalPctRounded}%`;
    document.getElementById('kpi-goal-detail').textContent = `${formatHoursDecimal(analytics.weeklyHours)} of ${formatHoursDecimal(analytics.goalHours)} target`;

    // Weekly Progress Card
    document.getElementById('dash-goal-current').textContent = formatHoursDecimal(analytics.weeklyHours);
    document.getElementById('dash-goal-target').textContent = `/ ${formatHoursDecimal(analytics.goalHours)} target`;
    const pctEl = document.getElementById('dash-goal-pct');
    pctEl.textContent = `${goalPctRounded}%`;
    pctEl.classList.toggle('is-complete', analytics.weeklyMinutes >= analytics.goalMinutes);

    const fillEl = document.getElementById('dash-goal-fill');
    fillEl.style.transform = `scaleX(${(analytics.progressPercent / 100).toFixed(4)})`;
    fillEl.classList.toggle('is-complete', analytics.weeklyMinutes >= analytics.goalMinutes);
    document.getElementById('dash-goal-progressbar').setAttribute('aria-valuenow', String(goalPctRounded));

    document.getElementById('dash-goal-remaining').textContent =
      analytics.weeklyMinutes >= analytics.goalMinutes
        ? 'Goal achieved'
        : `${formatDurationProse(analytics.remainingMinutes)} remaining`;

    document.getElementById('dash-streak-inline').textContent = analytics.streak.atRisk
      ? `Current streak: ${analytics.streak.current}d (study today)`
      : `Current streak: ${analytics.streak.current} ${analytics.streak.current === 1 ? 'day' : 'days'}`;

    // Alerts Preview
    document.getElementById('dash-alerts-container').innerHTML = renderAlertsHtml(analytics, 3);

    // Subject Chart Preview
    document.getElementById('dash-subject-chart').innerHTML = renderSubjectChartHtml(
      analytics.weeklyBySubject,
      analytics.weeklyMinutes,
      true
    );

    // Recent Activity
    const recentContainer = document.getElementById('dash-recent-list');
    if (state.sessions.length === 0) {
      recentContainer.innerHTML = renderEmptyStateHtml(
        'No sessions yet',
        'Your most recent study entries will show up here.',
        '<button type="button" class="btn btn-secondary btn-sm" data-open-session-modal>Add First Session</button>'
      );
    } else {
      const recent = state.sessions.slice(0, 5);
      let html = '<div class="recent-list">';
      for (const s of recent) {
        const color = getSubjectColor(s.subject);
        html += `
          <div class="recent-item">
            <div class="recent-main">
              <div class="recent-title">${escapeHtml(s.topic)}</div>
              <div class="recent-meta">
                <span style="display:inline-flex;align-items:center;gap:6px;color:var(--text-secondary);font-weight:500;">
                  <span class="subject-swatch" style="background:${color};" aria-hidden="true"></span>
                  ${escapeHtml(s.subject)}
                </span>
                <span aria-hidden="true">·</span>
                <span>${escapeHtml(formatDisplayDate(s.date, true))}</span>
              </div>
            </div>
            <div class="recent-right">
              <div class="recent-duration">${escapeHtml(formatDuration(s.minutes))}</div>
              <div class="recent-conf">Confidence ${s.confidence}/5</div>
            </div>
          </div>
        `;
      }
      html += '</div>';
      recentContainer.innerHTML = html;
    }
  }

  function getFilteredSessions() {
    const query = state.filters.search.trim().toLowerCase();
    const subj = state.filters.subject;
    const start = state.filters.startDate;
    const end = state.filters.endDate;

    return state.sessions.filter((entry) => {
      if (subj && entry.subject !== subj) return false;
      if (start && isValidDateString(start) && entry.date < start) return false;
      if (end && isValidDateString(end) && entry.date > end) return false;
      if (query) {
        const haystack = `${entry.subject} ${entry.topic}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }

  function hasActiveFilters() {
    return Boolean(
      state.filters.search.trim() ||
        state.filters.subject ||
        state.filters.startDate ||
        state.filters.endDate
    );
  }

  function renderHistory() {
    const filtered = getFilteredSessions();
    const totalCount = state.sessions.length;
    const filtersOn = hasActiveFilters();

    const clearBtn = document.getElementById('filter-clear-btn');
    clearBtn.disabled = !filtersOn;

    const warningEl = document.getElementById('history-filter-warning');
    if (
      state.filters.startDate &&
      state.filters.endDate &&
      isValidDateString(state.filters.startDate) &&
      isValidDateString(state.filters.endDate) &&
      state.filters.startDate > state.filters.endDate
    ) {
      warningEl.hidden = false;
      warningEl.textContent = 'Start date is after end date.';
    } else {
      warningEl.hidden = true;
      warningEl.textContent = '';
    }

    document.getElementById('history-match-count').textContent = filtersOn
      ? `Showing ${filtered.length} of ${totalCount} ${totalCount === 1 ? 'session' : 'sessions'}`
      : `${totalCount} ${totalCount === 1 ? 'session' : 'sessions'} saved`;

    const filteredMinutes = filtered.reduce((sum, s) => sum + s.minutes, 0);
    document.getElementById('history-filtered-duration').textContent =
      filtered.length > 0 ? `Total: ${formatDuration(filteredMinutes)}` : '';

    const tbody = document.getElementById('history-table-body');
    const mobileList = document.getElementById('history-mobile-list');
    const desktopWrap = document.getElementById('history-desktop-wrap');
    const emptyContainer = document.getElementById('history-empty-container');

    if (totalCount === 0) {
      tbody.innerHTML = '';
      mobileList.innerHTML = '';
      desktopWrap.style.display = 'none';
      mobileList.style.display = 'none';
      emptyContainer.innerHTML = renderEmptyStateHtml(
        'Your study history is empty',
        'Add your first study session to start tracking topics, durations, and confidence over time.',
        '<button type="button" class="btn btn-primary btn-sm" data-open-session-modal>Add First Session</button>'
      );
      return;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      mobileList.innerHTML = '';
      desktopWrap.style.display = 'none';
      mobileList.style.display = 'none';
      emptyContainer.innerHTML = renderEmptyStateHtml(
        'No matching sessions found',
        'Try adjusting your search query, subject filter, or date range.',
        '<button type="button" class="btn btn-secondary btn-sm" id="empty-clear-filters-btn">Clear filters</button>'
      );
      return;
    }

    desktopWrap.style.display = '';
    mobileList.style.display = '';
    emptyContainer.innerHTML = '';

    let tableHtml = '';
    let mobileHtml = '';

    for (const s of filtered) {
      const color = getSubjectColor(s.subject);
      const demoMark = s.isDemo ? ' · Sample' : '';

      tableHtml += `
        <tr>
          <td class="table-date">${escapeHtml(formatDisplayDate(s.date, true))}</td>
          <td>
            <span class="table-subject">
              <span class="subject-swatch" style="background:${color};" aria-hidden="true"></span>
              <span>${escapeHtml(s.subject)}</span>
            </span>
          </td>
          <td class="table-topic" title="${escapeHtml(s.topic)}">${escapeHtml(s.topic)}${escapeHtml(demoMark)}</td>
          <td class="is-right table-duration">${escapeHtml(formatDuration(s.minutes))}</td>
          <td>${confidenceBarsHtml(s.confidence)}</td>
          <td class="is-right">
            <div class="row-actions">
              <button type="button" class="icon-btn" data-edit-session="${escapeHtml(s.id)}" aria-label="Edit ${escapeHtml(s.topic)}">
                Edit
              </button>
              <button type="button" class="icon-btn is-danger" data-delete-session="${escapeHtml(s.id)}" aria-label="Delete ${escapeHtml(s.topic)}">
                Delete
              </button>
            </div>
          </td>
        </tr>
      `;

      mobileHtml += `
        <article class="history-mobile-item">
          <div class="history-mobile-top">
            <div style="min-width:0; flex:1;">
              <div class="table-subject" style="font-size:13px; color:var(--text-secondary);">
                <span class="subject-swatch" style="background:${color};" aria-hidden="true"></span>
                <span>${escapeHtml(s.subject)}${escapeHtml(demoMark)}</span>
              </div>
              <div class="history-mobile-topic">${escapeHtml(s.topic)}</div>
            </div>
            <div class="table-duration" style="font-size:14.5px; flex-shrink:0;">${escapeHtml(formatDuration(s.minutes))}</div>
          </div>
          <div class="history-mobile-meta">
            <span>${escapeHtml(formatDisplayDate(s.date, true))}</span>
            <span aria-hidden="true">·</span>
            <span>Confidence ${s.confidence}/5 (${escapeHtml(CONFIDENCE_LABELS[s.confidence] || '')})</span>
          </div>
          <div class="history-mobile-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-session="${escapeHtml(s.id)}">Edit</button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-delete-session="${escapeHtml(s.id)}">Delete</button>
          </div>
        </article>
      `;
    }

    tbody.innerHTML = tableHtml;
    mobileList.innerHTML = mobileHtml;
  }

  function renderAnalytics(analytics) {
    const goalPctRounded = Math.round(analytics.progressPercent);
    const isComplete = analytics.weeklyMinutes >= analytics.goalMinutes;

    const statusEl = document.getElementById('analytics-goal-status');
    statusEl.textContent = `${goalPctRounded}%`;
    statusEl.classList.toggle('is-complete', isComplete);

    document.getElementById('analytics-goal-current').textContent = formatHoursDecimal(analytics.weeklyHours);
    document.getElementById('analytics-goal-target').textContent = `/ ${formatHoursDecimal(analytics.goalHours)} target`;
    document.getElementById('analytics-goal-remaining').textContent = isComplete
      ? `Target exceeded by ${formatDuration(analytics.weeklyMinutes - analytics.goalMinutes)}`
      : `${formatDurationProse(analytics.remainingMinutes)} remaining`;

    const fillEl = document.getElementById('analytics-goal-fill');
    fillEl.style.transform = `scaleX(${(analytics.progressPercent / 100).toFixed(4)})`;
    fillEl.classList.toggle('is-complete', isComplete);
    document.getElementById('analytics-goal-progressbar').setAttribute('aria-valuenow', String(goalPctRounded));

    const goalInput = document.getElementById('analytics-goal-input');
    if (document.activeElement !== goalInput) {
      goalInput.value = String(analytics.goalHours);
    }

    // Subject Chart (Full)
    document.getElementById('analytics-subject-chart').innerHTML = renderSubjectChartHtml(
      analytics.weeklyBySubject,
      analytics.weeklyMinutes,
      false
    );

    // Weakest Subject Spotlight
    const weakestEl = document.getElementById('analytics-weakest-subject');
    if (!analytics.weakestSubject) {
      weakestEl.innerHTML = renderEmptyStateHtml(
        'Not enough data yet',
        'Record at least one study session with a confidence rating to identify your weakest subject.',
        ''
      );
    } else {
      const w = analytics.weakestSubject;
      const color = getSubjectColor(w.subject);
      const isStrong = w.avgConfidence >= 4.0;
      let advice;
      if (w.avgConfidence < 2.5) {
        advice = `Prioritize active revision for ${w.subject}. Revisit core definitions, summarize notes in your own words, and work through simpler practice problems first.`;
      } else if (w.avgConfidence < 3.5) {
        advice = `Schedule one or two extra sessions for ${w.subject} this week and test yourself with recall questions to lift your confidence above 3.5.`;
      } else {
        advice = `Your lowest average is still strong! Keep spacing out periodic reviews in ${w.subject} to maintain steady retention.`;
      }

      weakestEl.innerHTML = `
        <div class="weakest-highlight">
          <div class="weakest-subject-line">
            <span class="weakest-name">
              <span class="subject-swatch" style="background:${color}; width:12px; height:12px;" aria-hidden="true"></span>
              <span>${escapeHtml(w.subject)}</span>
            </span>
            <span class="weakest-score ${isStrong ? 'is-strong' : ''}">${w.avgConfidence.toFixed(1)} / 5</span>
          </div>
          <div class="weakest-meta">
            Based on ${w.sessions} recorded ${w.sessions === 1 ? 'session' : 'sessions'} · Last studied ${escapeHtml(formatDisplayDate(w.lastDate, true))}
          </div>
          <p class="weakest-advice">${escapeHtml(advice)}</p>
          <div>
            <button type="button" class="btn btn-secondary btn-sm" data-quick-subject="${escapeHtml(w.subject)}">Log ${escapeHtml(w.subject)} revision</button>
          </div>
        </div>
      `;
    }

    // Daily Chart (SVG)
    document.getElementById('analytics-daily-chart').innerHTML = renderDailyChartSvg(analytics.dailyBuckets);

    // Key Insights Rows
    const insightsEl = document.getElementById('analytics-insights-rows');
    const mostRow = analytics.mostStudiedWeekly
      ? `${analytics.mostStudiedWeekly.subject} (${formatDuration(analytics.mostStudiedWeekly.minutes)}, 7d)`
      : analytics.mostStudiedAll
      ? `${analytics.mostStudiedAll.subject} (${formatDuration(analytics.mostStudiedAll.minutes)}, all time)`
      : 'Not enough data yet';

    const leastRow = analytics.leastStudiedWeekly
      ? `${analytics.leastStudiedWeekly.subject} (${formatDuration(analytics.leastStudiedWeekly.minutes)}, 7d)`
      : analytics.leastStudiedAll
      ? `${analytics.leastStudiedAll.subject} (${formatDuration(analytics.leastStudiedAll.minutes)}, all time)`
      : 'Need 2+ subjects';

    const recentRow =
      state.sessions.length > 0
        ? `${state.sessions[0].subject} — ${formatDisplayDate(state.sessions[0].date, true)}`
        : 'None recorded yet';

    const lowConfRow =
      analytics.lowConfidenceSubjects.length > 0
        ? analytics.lowConfidenceSubjects
            .slice(0, 2)
            .map((r) => `${r.subject} (${r.avgConfidence.toFixed(1)}/5)`)
            .join(', ')
        : state.sessions.length > 0
        ? 'None below 3.0'
        : 'Not enough data yet';

    const streakRow = `${analytics.streak.current} ${analytics.streak.current === 1 ? 'day' : 'days'} (longest ${analytics.streak.longest})`;

    insightsEl.innerHTML = `
      <div class="insight-row">
        <span class="insight-label">Most studied subject</span>
        <span class="insight-value">${escapeHtml(mostRow)}</span>
      </div>
      <div class="insight-row">
        <span class="insight-label">Least studied subject</span>
        <span class="insight-value">${escapeHtml(leastRow)}</span>
      </div>
      <div class="insight-row">
        <span class="insight-label">Most recent activity</span>
        <span class="insight-value">${escapeHtml(recentRow)}</span>
      </div>
      <div class="insight-row">
        <span class="insight-label">Low confidence (&lt; 3.0)</span>
        <span class="insight-value">${escapeHtml(lowConfRow)}</span>
      </div>
      <div class="insight-row">
        <span class="insight-label">Current / longest streak</span>
        <span class="insight-value">${escapeHtml(streakRow)}</span>
      </div>
    `;

    // Full Smart Alerts (F6)
    document.getElementById('analytics-alerts-container').innerHTML = renderAlertsHtml(analytics);
  }

  function renderTools(analytics) {
    // Exam Countdown List
    const examContainer = document.getElementById('exam-list-container');
    if (state.exams.length === 0) {
      examContainer.innerHTML = renderEmptyStateHtml(
        'No exams scheduled yet',
        'Add upcoming tests or project deadlines to track days remaining.',
        ''
      );
    } else {
      const sorted = state.exams
        .map((ex) => ({ ...ex, daysLeft: diffCalendarDays(analytics.todayKey, ex.date) }))
        .sort((a, b) => {
          const aPassed = a.daysLeft < 0 ? 1 : 0;
          const bPassed = b.daysLeft < 0 ? 1 : 0;
          if (aPassed !== bPassed) return aPassed - bPassed;
          return a.date.localeCompare(b.date);
        });

      let html = '<div class="exam-list">';
      for (const ex of sorted) {
        let numText;
        let subText;
        let stateClass = '';
        if (ex.daysLeft === 0) {
          numText = 'Today';
          subText = 'Exam day';
          stateClass = 'is-urgent';
        } else if (ex.daysLeft === 1) {
          numText = '1';
          subText = 'day left';
          stateClass = 'is-urgent';
        } else if (ex.daysLeft > 1) {
          numText = String(ex.daysLeft);
          subText = 'days left';
          if (ex.daysLeft <= 7) stateClass = 'is-urgent';
        } else {
          numText = `Passed ${Math.abs(ex.daysLeft)}d ago`;
          subText = '';
          stateClass = 'is-passed';
        }

        const subjectMeta = ex.subject ? `${ex.subject} · ` : '';
        html += `
          <div class="exam-row">
            <div class="exam-info">
              <div class="exam-name">${escapeHtml(ex.name)}</div>
              <div class="exam-date">${escapeHtml(subjectMeta)}${escapeHtml(formatDisplayDate(ex.date, false))}</div>
            </div>
            <div class="exam-right-cluster">
              <div class="exam-countdown">
                <div class="exam-days-num ${stateClass}">${escapeHtml(numText)}</div>
                ${subText ? `<div class="exam-days-label">${escapeHtml(subText)}</div>` : ''}
              </div>
              <div class="row-actions">
                <button type="button" class="icon-btn" data-edit-exam="${escapeHtml(ex.id)}" aria-label="Edit ${escapeHtml(ex.name)}">Edit</button>
                <button type="button" class="icon-btn is-danger" data-delete-exam="${escapeHtml(ex.id)}" aria-label="Delete ${escapeHtml(ex.name)}">Delete</button>
              </div>
            </div>
          </div>
        `;
      }
      html += '</div>';
      examContainer.innerHTML = html;
    }

    // Rule-Based Study Coach
    const coachRecs = computeCoachRecommendations(analytics);
    const coachContainer = document.getElementById('study-coach-container');
    let coachHtml = '<div class="coach-list">';
    for (const rec of coachRecs) {
      coachHtml += `
        <div class="coach-item">
          <div class="coach-item-kicker">${escapeHtml(rec.kicker)}</div>
          <div class="coach-item-title">${escapeHtml(rec.title)}</div>
          <p class="coach-item-body">${escapeHtml(rec.body)}</p>
        </div>
      `;
    }
    coachHtml += '</div>';
    coachContainer.innerHTML = coachHtml;

    // Timer readout sync
    updateTimerDisplay();
  }

  function renderSettings() {
    const goalInput = document.getElementById('settings-goal-input');
    if (document.activeElement !== goalInput) {
      goalInput.value = String(state.settings.weeklyGoalHours);
    }

    const subjGrid = document.getElementById('settings-subjects-grid');
    let html = '';
    for (const subj of SUBJECTS) {
      const checked = state.settings.activeSubjects.includes(subj);
      const color = getSubjectColor(subj);
      html += `
        <label class="subject-pref-label">
          <input type="checkbox" data-subject-pref="${escapeHtml(subj)}" ${checked ? 'checked' : ''} />
          <span class="subject-swatch" style="background:${color};" aria-hidden="true"></span>
          <span>${escapeHtml(subj)}</span>
        </label>
      `;
    }
    subjGrid.innerHTML = html;

    const hasDemo = state.sessions.some((s) => s.isDemo);
    const removeDemoBtn = document.getElementById('settings-remove-demo-btn');
    removeDemoBtn.hidden = !hasDemo;
  }

  /* ========================================================================
     8. Navigation & Modals
     ======================================================================== */
  function switchView(viewName) {
    const valid = ['dashboard', 'history', 'analytics', 'tools', 'settings'];
    if (!valid.includes(viewName)) return;
    state.currentView = viewName;

    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === `view-${viewName}`);
    });

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      const active = btn.getAttribute('data-nav') === viewName;
      btn.classList.toggle('is-active', active);
      if (active) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.remove('is-open');
    const anyOpen = document.querySelector('.modal-backdrop.is-open');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function openConfirmDialog(title, body, acceptLabel, isDanger, onAccept) {
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-body').textContent = body;
    const acceptBtn = document.getElementById('confirm-modal-accept');
    acceptBtn.textContent = acceptLabel;
    acceptBtn.className = isDanger ? 'btn btn-danger' : 'btn btn-primary';
    state.confirmCallback = onAccept;
    openModal('confirm-modal');
    acceptBtn.focus();
  }

  /* ========================================================================
     9. F1 & F3 — Add / Edit / Delete Study Session Form
     ======================================================================== */
  function setConfidenceSelection(rating) {
    const num = Number(rating) || 0;
    state.selectedConfidence = num;
    document.querySelectorAll('#session-form .conf-btn').forEach((btn) => {
      const val = Number(btn.getAttribute('data-confidence'));
      const selected = val === num;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
    if (num >= 1 && num <= 5) {
      clearFieldError('err-session-confidence');
    }
  }

  function setFieldError(errId, message, inputId) {
    const errEl = document.getElementById(errId);
    if (errEl) {
      errEl.textContent = message;
      errEl.classList.add('is-visible');
    }
    if (inputId) {
      const inputEl = document.getElementById(inputId);
      if (inputEl) inputEl.classList.add('is-invalid');
    }
  }

  function clearFieldError(errId, inputId) {
    const errEl = document.getElementById(errId);
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.remove('is-visible');
    }
    if (inputId) {
      const inputEl = document.getElementById(inputId);
      if (inputEl) inputEl.classList.remove('is-invalid');
    }
  }

  function clearAllSessionErrors() {
    clearFieldError('err-session-date', 'session-date-input');
    clearFieldError('err-session-subject', 'session-subject-input');
    clearFieldError('err-session-topic', 'session-topic-input');
    clearFieldError('err-session-minutes', 'session-minutes-input');
    clearFieldError('err-session-confidence');
  }

  function openSessionModal(options) {
    const opts = options || {};
    clearAllSessionErrors();

    const todayKey = getTodayKey();
    const dateInput = document.getElementById('session-date-input');
    dateInput.max = todayKey;

    if (opts.editId) {
      const record = state.sessions.find((s) => s.id === opts.editId);
      if (!record) return;
      document.getElementById('session-modal-title').textContent = 'Edit Study Session';
      document.getElementById('session-modal-subtitle').textContent = 'Update any detail and save to recalculate your dashboard.';
      document.getElementById('session-submit-btn').textContent = 'Save Changes';
      document.getElementById('session-id-input').value = record.id;
      dateInput.value = record.date;
      document.getElementById('session-subject-input').value = record.subject;
      document.getElementById('session-topic-input').value = record.topic;
      document.getElementById('session-minutes-input').value = String(record.minutes);
      setConfidenceSelection(record.confidence);
    } else {
      document.getElementById('session-modal-title').textContent = 'Add Study Session';
      document.getElementById('session-modal-subtitle').textContent = 'Log what you studied, how long it took, and your confidence.';
      document.getElementById('session-submit-btn').textContent = 'Save Session';
      document.getElementById('session-id-input').value = '';
      dateInput.value = todayKey;
      document.getElementById('session-subject-input').value = opts.prefillSubject || '';
      document.getElementById('session-topic-input').value = '';
      document.getElementById('session-minutes-input').value = opts.prefillMinutes ? String(opts.prefillMinutes) : '';
      setConfidenceSelection(0);
    }

    openModal('session-modal');
    setTimeout(() => {
      if (opts.prefillSubject) {
        document.getElementById('session-topic-input').focus();
      } else {
        document.getElementById('session-subject-input').focus();
      }
    }, 30);
  }

  function handleSessionFormSubmit(event) {
    event.preventDefault();
    clearAllSessionErrors();

    const editId = document.getElementById('session-id-input').value.trim();
    const dateVal = document.getElementById('session-date-input').value.trim();
    const subjectVal = document.getElementById('session-subject-input').value;
    const topicVal = document.getElementById('session-topic-input').value.trim();
    const rawMinutes = document.getElementById('session-minutes-input').value.trim();
    const confidenceVal = state.selectedConfidence;

    const todayKey = getTodayKey();
    let firstInvalid = null;

    if (!dateVal) {
      setFieldError('err-session-date', 'Please choose a study date.', 'session-date-input');
      firstInvalid = firstInvalid || 'session-date-input';
    } else if (!isValidDateString(dateVal)) {
      setFieldError('err-session-date', 'Please enter a valid calendar date.', 'session-date-input');
      firstInvalid = firstInvalid || 'session-date-input';
    } else if (diffCalendarDays(dateVal, todayKey) < 0) {
      setFieldError('err-session-date', 'Future dates are not allowed. Choose today or earlier.', 'session-date-input');
      firstInvalid = firstInvalid || 'session-date-input';
    }

    if (!subjectVal || !SUBJECTS.includes(subjectVal)) {
      setFieldError('err-session-subject', 'Please select a subject.', 'session-subject-input');
      firstInvalid = firstInvalid || 'session-subject-input';
    }

    if (!topicVal) {
      setFieldError('err-session-topic', 'Please enter the topic you studied.', 'session-topic-input');
      firstInvalid = firstInvalid || 'session-topic-input';
    } else if (topicVal.length > 100) {
      setFieldError('err-session-topic', 'Topic must be 100 characters or fewer.', 'session-topic-input');
      firstInvalid = firstInvalid || 'session-topic-input';
    }

    const minutesNum = Number(rawMinutes);
    if (!rawMinutes || !/^\d+$/.test(rawMinutes) || !Number.isInteger(minutesNum)) {
      setFieldError('err-session-minutes', 'Enter a positive whole number of minutes.', 'session-minutes-input');
      firstInvalid = firstInvalid || 'session-minutes-input';
    } else if (minutesNum < 1) {
      setFieldError('err-session-minutes', 'Study duration must be at least 1 minute.', 'session-minutes-input');
      firstInvalid = firstInvalid || 'session-minutes-input';
    } else if (minutesNum > 1440) {
      setFieldError('err-session-minutes', 'Single session cannot exceed 1,440 minutes (24 hours).', 'session-minutes-input');
      firstInvalid = firstInvalid || 'session-minutes-input';
    }

    if (!Number.isInteger(confidenceVal) || confidenceVal < 1 || confidenceVal > 5) {
      setFieldError('err-session-confidence', 'Please rate your confidence from 1 to 5.');
    }

    if (
      firstInvalid ||
      !Number.isInteger(confidenceVal) ||
      confidenceVal < 1 ||
      confidenceVal > 5
    ) {
      if (firstInvalid) {
        const el = document.getElementById(firstInvalid);
        if (el) el.focus();
      }
      return;
    }

    if (editId) {
      const idx = state.sessions.findIndex((s) => s.id === editId);
      if (idx !== -1) {
        state.sessions[idx] = {
          ...state.sessions[idx],
          date: dateVal,
          subject: subjectVal,
          topic: topicVal,
          minutes: minutesNum,
          confidence: confidenceVal,
        };
        saveSessions();
        closeModal('session-modal');
        renderAll();
        showToast(`Updated ${subjectVal} session.`, 'success');
      }
    } else {
      const newEntry = {
        id: generateId('s'),
        date: dateVal,
        subject: subjectVal,
        topic: topicVal,
        minutes: minutesNum,
        confidence: confidenceVal,
        createdAt: Date.now(),
        isDemo: false,
      };
      state.sessions.unshift(newEntry);
      saveSessions();
      document.getElementById('session-form').reset();
      setConfidenceSelection(0);
      closeModal('session-modal');
      renderAll();
      showToast(`Saved ${formatDuration(minutesNum)} of ${subjectVal}.`, 'success');
    }
  }

  function requestDeleteSession(sessionId) {
    const record = state.sessions.find((s) => s.id === sessionId);
    if (!record) return;
    openConfirmDialog(
      'Delete study session?',
      `Remove "${record.topic}" (${record.subject}, ${formatDuration(record.minutes)} on ${formatDisplayDate(record.date, false)}) from your history? This cannot be undone.`,
      'Delete session',
      true,
      () => {
        state.sessions = state.sessions.filter((s) => s.id !== sessionId);
        saveSessions();
        renderAll();
        showToast('Study session deleted.', 'success');
      }
    );
  }

  /* ========================================================================
     10. Goal Updates, Exams, Demo Data & CSV Export
     ======================================================================== */
  function updateWeeklyGoal(rawValue, errorElId, inputId) {
    clearFieldError(errorElId, inputId);
    const val = Number(rawValue);
    if (rawValue === '' || !Number.isFinite(val) || val < 0.5 || val > 168) {
      setFieldError(errorElId, 'Enter a weekly goal between 0.5 and 168 hours.', inputId);
      return;
    }
    const rounded = Math.round(val * 2) / 2;
    state.settings.weeklyGoalHours = rounded;
    saveSettings();
    renderAll();
    showToast(`Weekly goal updated to ${formatHoursDecimal(rounded)}.`, 'success');
  }

  function openExamModal(editId) {
    clearFieldError('err-exam-name', 'exam-name-input');
    clearFieldError('err-exam-date', 'exam-date-input');

    if (editId) {
      const ex = state.exams.find((e) => e.id === editId);
      if (!ex) return;
      document.getElementById('exam-modal-title').textContent = 'Edit Exam';
      document.getElementById('exam-submit-btn').textContent = 'Save Changes';
      document.getElementById('exam-id-input').value = ex.id;
      document.getElementById('exam-name-input').value = ex.name;
      document.getElementById('exam-subject-input').value = ex.subject || '';
      document.getElementById('exam-date-input').value = ex.date;
    } else {
      document.getElementById('exam-modal-title').textContent = 'Add Exam';
      document.getElementById('exam-submit-btn').textContent = 'Save Exam';
      document.getElementById('exam-id-input').value = '';
      document.getElementById('exam-name-input').value = '';
      document.getElementById('exam-subject-input').value = '';
      document.getElementById('exam-date-input').value = shiftDateKey(getTodayKey(), 14);
    }

    openModal('exam-modal');
    setTimeout(() => document.getElementById('exam-name-input').focus(), 30);
  }

  function handleExamFormSubmit(event) {
    event.preventDefault();
    clearFieldError('err-exam-name', 'exam-name-input');
    clearFieldError('err-exam-date', 'exam-date-input');

    const editId = document.getElementById('exam-id-input').value.trim();
    const name = document.getElementById('exam-name-input').value.trim();
    const subject = document.getElementById('exam-subject-input').value;
    const dateVal = document.getElementById('exam-date-input').value.trim();

    let invalid = false;
    if (!name) {
      setFieldError('err-exam-name', 'Please enter an exam name.', 'exam-name-input');
      invalid = true;
    }
    if (!dateVal || !isValidDateString(dateVal)) {
      setFieldError('err-exam-date', 'Please enter a valid calendar date.', 'exam-date-input');
      invalid = true;
    }
    if (invalid) return;

    if (editId) {
      const idx = state.exams.findIndex((e) => e.id === editId);
      if (idx !== -1) {
        state.exams[idx] = {
          ...state.exams[idx],
          name,
          subject: SUBJECTS.includes(subject) ? subject : '',
          date: dateVal,
        };
        saveExams();
        closeModal('exam-modal');
        renderAll();
        showToast('Exam updated.', 'success');
      }
    } else {
      state.exams.push({
        id: generateId('e'),
        name,
        subject: SUBJECTS.includes(subject) ? subject : '',
        date: dateVal,
      });
      saveExams();
      closeModal('exam-modal');
      renderAll();
      showToast(`Added "${name}" to countdown.`, 'success');
    }
  }

  function requestDeleteExam(examId) {
    const ex = state.exams.find((e) => e.id === examId);
    if (!ex) return;
    openConfirmDialog(
      'Delete exam?',
      `Remove "${ex.name}" (${formatDisplayDate(ex.date, false)}) from your exam countdown?`,
      'Delete exam',
      true,
      () => {
        state.exams = state.exams.filter((e) => e.id !== examId);
        saveExams();
        renderAll();
        showToast('Exam removed.', 'success');
      }
    );
  }

  function buildDemoEntries() {
    const today = getTodayKey();
    const now = Date.now();
    return [
      { id: generateId('demo'), date: today, subject: 'Maths', topic: 'Quadratic Equations Practice', minutes: 60, confidence: 4, createdAt: now - 1000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -1), subject: 'Computer Science', topic: 'Arrays and Sorting Logic', minutes: 75, confidence: 5, createdAt: now - 2000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -1), subject: 'English', topic: 'Essay Thesis Structure', minutes: 40, confidence: 4, createdAt: now - 3000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -2), subject: 'Physics', topic: 'Newton Laws Numericals', minutes: 55, confidence: 3, createdAt: now - 4000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -4), subject: 'Chemistry', topic: 'Organic Functional Groups', minutes: 50, confidence: 2, createdAt: now - 5000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -5), subject: 'Science', topic: 'Thermodynamics Overview', minutes: 45, confidence: 3, createdAt: now - 6000, isDemo: true },
      { id: generateId('demo'), date: shiftDateKey(today, -8), subject: 'History', topic: 'Industrial Revolution Notes', minutes: 50, confidence: 4, createdAt: now - 7000, isDemo: true },
    ];
  }

  function loadDemoData() {
    const executeLoad = () => {
      const existingNonDemo = state.sessions.filter((s) => !s.isDemo);
      state.sessions = existingNonDemo.concat(buildDemoEntries());
      saveSessions();
      renderAll();
      showToast('Fictional demo data loaded. Remove it anytime in Settings.', 'success');
    };

    if (state.sessions.some((s) => s.isDemo)) {
      executeLoad();
      return;
    }

    if (state.sessions.length > 0) {
      openConfirmDialog(
        'Add fictional demo data?',
        'Your existing study entries will be kept untouched. Fictional sample sessions will be added alongside them and tagged as Sample.',
        'Add demo data',
        false,
        executeLoad
      );
      return;
    }

    executeLoad();
  }

  function removeDemoData() {
    const demoCount = state.sessions.filter((s) => s.isDemo).length;
    if (demoCount === 0) return;
    openConfirmDialog(
      'Remove demo data?',
      `This removes the ${demoCount} fictional sample ${demoCount === 1 ? 'entry' : 'entries'} while keeping all sessions you created yourself.`,
      'Remove samples',
      true,
      () => {
        state.sessions = state.sessions.filter((s) => !s.isDemo);
        saveSessions();
        renderAll();
        showToast('Demo data removed.', 'success');
      }
    );
  }

  function requestClearAllRecords() {
    if (state.sessions.length === 0) {
      showToast('There are no study records to clear.', 'error');
      return;
    }
    openConfirmDialog(
      'Clear all study records?',
      `This permanently deletes all ${state.sessions.length} saved study ${state.sessions.length === 1 ? 'session' : 'sessions'} from LocalStorage. Consider exporting a CSV backup first.`,
      'Clear everything',
      true,
      () => {
        state.sessions = [];
        saveSessions();
        renderAll();
        showToast('All study records cleared.', 'success');
      }
    );
  }

  function csvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportCsv() {
    if (state.sessions.length === 0) {
      showToast('Add at least one study session before exporting.', 'error');
      return;
    }
    const header = ['ID', 'Date', 'Subject', 'Topic', 'Minutes', 'Confidence', 'Confidence Label', 'Sample'];
    const rows = state.sessions.map((s) =>
      [
        s.id,
        s.date,
        s.subject,
        s.topic,
        s.minutes,
        s.confidence,
        CONFIDENCE_LABELS[s.confidence] || '',
        s.isDemo ? 'Yes' : 'No',
      ]
        .map(csvCell)
        .join(',')
    );
    const csvContent = `${header.join(',')}\r\n${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `studysprint-history-${getTodayKey()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${state.sessions.length} sessions to CSV.`, 'success');
  }

  /* ========================================================================
     11. Bonus: Focus Timer (25m Focus / 5m Break)
     ======================================================================== */
  function playGentleChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.7);
      osc.onended = () => ctx.close();
    } catch (_) {
      // Ignore if audio playback is restricted
    }
  }

  function updateTimerDisplay() {
    const clockEl = document.getElementById('timer-clock');
    const phaseEl = document.getElementById('timer-phase-label');
    const startBtn = document.getElementById('timer-start-pause');
    const circle = document.getElementById('timer-progress-circle');
    const logBtn = document.getElementById('timer-log-session');

    clockEl.textContent = formatTimerClock(state.timer.remainingSec);
    circle.setAttribute('stroke-dasharray', String(TIMER_RING_CIRCUMFERENCE));
    const ratio = state.timer.durationSec > 0 ? state.timer.remainingSec / state.timer.durationSec : 1;
    circle.setAttribute('stroke-dashoffset', String(TIMER_RING_CIRCUMFERENCE * (1 - ratio)));
    circle.classList.toggle('is-break', state.timer.mode === 'short');

    if (state.timer.running) {
      phaseEl.textContent = state.timer.mode === 'focus' ? 'Focus session running' : 'Short break running';
      startBtn.textContent = 'Pause';
      document.title = `${formatTimerClock(state.timer.remainingSec)} · StudySprint`;
    } else if (state.timer.remainingSec === 0) {
      phaseEl.textContent = state.timer.mode === 'focus' ? 'Focus session complete' : 'Break complete';
      startBtn.textContent = 'Start';
      document.title = BASE_TITLE;
    } else if (state.timer.remainingSec < state.timer.durationSec) {
      phaseEl.textContent = 'Paused';
      startBtn.textContent = 'Resume';
      document.title = BASE_TITLE;
    } else {
      phaseEl.textContent = state.timer.mode === 'focus' ? 'Ready to focus' : 'Ready for a break';
      startBtn.textContent = 'Start';
      document.title = BASE_TITLE;
    }

    logBtn.hidden = !state.timer.completedFocusReady;
  }

  function stopTimerInterval() {
    if (state.timer.intervalId !== null) {
      window.clearInterval(state.timer.intervalId);
      state.timer.intervalId = null;
    }
  }

  function setTimerMode(mode) {
    if (mode !== 'focus' && mode !== 'short') return;
    stopTimerInterval();
    state.timer.mode = mode;
    state.timer.running = false;
    state.timer.endTimestamp = null;
    state.timer.durationSec = TIMER_DURATIONS[mode];
    state.timer.remainingSec = TIMER_DURATIONS[mode];
    state.timer.completedFocusReady = false;

    document.querySelectorAll('[data-timer-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-timer-mode') === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    updateTimerDisplay();
  }

  function toggleTimer() {
    if (state.timer.running) {
      state.timer.remainingSec = Math.max(0, Math.round((state.timer.endTimestamp - Date.now()) / 1000));
      state.timer.running = false;
      state.timer.endTimestamp = null;
      stopTimerInterval();
      updateTimerDisplay();
      return;
    }

    if (state.timer.remainingSec === 0) {
      state.timer.remainingSec = state.timer.durationSec;
      state.timer.completedFocusReady = false;
    }

    state.timer.running = true;
    state.timer.endTimestamp = Date.now() + state.timer.remainingSec * 1000;
    updateTimerDisplay();

    state.timer.intervalId = window.setInterval(() => {
      const left = Math.max(0, Math.round((state.timer.endTimestamp - Date.now()) / 1000));
      state.timer.remainingSec = left;
      if (left <= 0) {
        stopTimerInterval();
        state.timer.running = false;
        state.timer.endTimestamp = null;
        if (state.timer.mode === 'focus') {
          state.timer.completedFocusReady = true;
          showToast('25-minute focus sprint complete! You can log it now.', 'success');
        } else {
          showToast('Short break complete. Ready for your next focus sprint!', 'success');
        }
        playGentleChime();
      }
      updateTimerDisplay();
    }, 500);
  }

  function resetTimer() {
    stopTimerInterval();
    state.timer.running = false;
    state.timer.endTimestamp = null;
    state.timer.remainingSec = state.timer.durationSec;
    state.timer.completedFocusReady = false;
    updateTimerDisplay();
  }

  /* ========================================================================
     12. Toast Notifications
     ======================================================================== */
  function showToast(message, variant) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast${variant === 'success' ? ' is-success' : variant === 'error' ? ' is-error' : ''}`;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    container.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }, 3200);
  }

  /* ========================================================================
     13. Initialization & Event Binding
     ======================================================================== */
  function populateSubjectDropdowns() {
    const filterSel = document.getElementById('filter-subject');
    const sessionSel = document.getElementById('session-subject-input');
    const examSel = document.getElementById('exam-subject-input');

    for (const subj of SUBJECTS) {
      const opt1 = document.createElement('option');
      opt1.value = subj;
      opt1.textContent = subj;
      filterSel.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = subj;
      opt2.textContent = subj;
      sessionSel.appendChild(opt2);

      const opt3 = document.createElement('option');
      opt3.value = subj;
      opt3.textContent = subj;
      examSel.appendChild(opt3);
    }
  }

  function clearFilters() {
    state.filters = { search: '', subject: '', startDate: '', endDate: '' };
    document.getElementById('filter-search').value = '';
    document.getElementById('filter-subject').value = '';
    document.getElementById('filter-start-date').value = '';
    document.getElementById('filter-end-date').value = '';
    renderHistory();
  }

  function bindEvents() {
    // Delegated click handler for dynamic & static actions
    document.addEventListener('click', (event) => {
      const navBtn = event.target.closest('[data-nav]');
      if (navBtn) {
        switchView(navBtn.getAttribute('data-nav'));
        return;
      }

      const jumpBtn = event.target.closest('[data-nav-jump]');
      if (jumpBtn) {
        switchView(jumpBtn.getAttribute('data-nav-jump'));
        return;
      }

      const openSessionBtn = event.target.closest('[data-open-session-modal]');
      if (openSessionBtn) {
        openSessionModal();
        return;
      }

      const quickSubjBtn = event.target.closest('[data-quick-subject]');
      if (quickSubjBtn) {
        openSessionModal({ prefillSubject: quickSubjBtn.getAttribute('data-quick-subject') });
        return;
      }

      const closeModalBtn = event.target.closest('[data-close-modal]');
      if (closeModalBtn) {
        closeModal(closeModalBtn.getAttribute('data-close-modal'));
        return;
      }

      const editSessionBtn = event.target.closest('[data-edit-session]');
      if (editSessionBtn) {
        openSessionModal({ editId: editSessionBtn.getAttribute('data-edit-session') });
        return;
      }

      const deleteSessionBtn = event.target.closest('[data-delete-session]');
      if (deleteSessionBtn) {
        requestDeleteSession(deleteSessionBtn.getAttribute('data-delete-session'));
        return;
      }

      const editExamBtn = event.target.closest('[data-edit-exam]');
      if (editExamBtn) {
        openExamModal(editExamBtn.getAttribute('data-edit-exam'));
        return;
      }

      const deleteExamBtn = event.target.closest('[data-delete-exam]');
      if (deleteExamBtn) {
        requestDeleteExam(deleteExamBtn.getAttribute('data-delete-exam'));
        return;
      }

      const confBtn = event.target.closest('#session-form .conf-btn');
      if (confBtn) {
        setConfidenceSelection(confBtn.getAttribute('data-confidence'));
        return;
      }

      const timerModeBtn = event.target.closest('[data-timer-mode]');
      if (timerModeBtn) {
        setTimerMode(timerModeBtn.getAttribute('data-timer-mode'));
        return;
      }

      if (event.target.id === 'empty-clear-filters-btn') {
        clearFilters();
      }
    });

    // Close modals when clicking backdrop directly
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) {
          closeModal(backdrop.id);
        }
      });
    });

    // Escape key closes open modal
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const openModals = document.querySelectorAll('.modal-backdrop.is-open');
        if (openModals.length > 0) {
          closeModal(openModals[openModals.length - 1].id);
        }
      }
    });

    // Session Form submit & live error clearing
    document.getElementById('session-form').addEventListener('submit', handleSessionFormSubmit);
    document.getElementById('session-date-input').addEventListener('input', () => clearFieldError('err-session-date', 'session-date-input'));
    document.getElementById('session-subject-input').addEventListener('change', () => clearFieldError('err-session-subject', 'session-subject-input'));
    document.getElementById('session-topic-input').addEventListener('input', () => clearFieldError('err-session-topic', 'session-topic-input'));
    document.getElementById('session-minutes-input').addEventListener('input', () => clearFieldError('err-session-minutes', 'session-minutes-input'));

    // Exam modal & form
    document.getElementById('open-exam-modal-btn').addEventListener('click', () => openExamModal());
    document.getElementById('exam-form').addEventListener('submit', handleExamFormSubmit);

    // Confirmation modal accept
    document.getElementById('confirm-modal-accept').addEventListener('click', () => {
      const cb = state.confirmCallback;
      state.confirmCallback = null;
      closeModal('confirm-modal');
      if (typeof cb === 'function') cb();
    });

    // History Filters (F4)
    document.getElementById('filter-search').addEventListener('input', (event) => {
      state.filters.search = event.target.value;
      renderHistory();
    });
    document.getElementById('filter-subject').addEventListener('change', (event) => {
      state.filters.subject = event.target.value;
      renderHistory();
    });
    document.getElementById('filter-start-date').addEventListener('change', (event) => {
      state.filters.startDate = event.target.value;
      renderHistory();
    });
    document.getElementById('filter-end-date').addEventListener('change', (event) => {
      state.filters.endDate = event.target.value;
      renderHistory();
    });
    document.getElementById('filter-clear-btn').addEventListener('click', clearFilters);

    // Weekly Goal Editors (Analytics & Settings)
    document.getElementById('analytics-goal-form').addEventListener('submit', (event) => {
      event.preventDefault();
      updateWeeklyGoal(
        document.getElementById('analytics-goal-input').value.trim(),
        'analytics-goal-error',
        'analytics-goal-input'
      );
    });
    document.getElementById('settings-goal-form').addEventListener('submit', (event) => {
      event.preventDefault();
      updateWeeklyGoal(
        document.getElementById('settings-goal-input').value.trim(),
        'settings-goal-error',
        'settings-goal-input'
      );
    });

    // Theme toggles (Sidebar & Settings)
    const toggleTheme = () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      applyTheme(state.settings.theme);
    };
    document.getElementById('sidebar-theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('settings-theme-switch').addEventListener('click', toggleTheme);

    // Subject Preferences checkboxes
    document.getElementById('settings-subjects-grid').addEventListener('change', (event) => {
      const target = event.target;
      if (!target || !target.hasAttribute('data-subject-pref')) return;
      const subj = target.getAttribute('data-subject-pref');
      if (!SUBJECTS.includes(subj)) return;
      const set = new Set(state.settings.activeSubjects);
      if (target.checked) {
        set.add(subj);
      } else {
        set.delete(subj);
      }
      state.settings.activeSubjects = SUBJECTS.filter((s) => set.has(s));
      saveSettings();
      renderAll();
    });

    // Demo Data, CSV Export, Clear All
    document.getElementById('welcome-load-demo').addEventListener('click', loadDemoData);
    document.getElementById('settings-load-demo-btn').addEventListener('click', loadDemoData);
    document.getElementById('settings-remove-demo-btn').addEventListener('click', removeDemoData);
    document.getElementById('export-csv-btn').addEventListener('click', exportCsv);
    document.getElementById('clear-all-data-btn').addEventListener('click', requestClearAllRecords);

    // Focus Timer controls
    document.getElementById('timer-start-pause').addEventListener('click', toggleTimer);
    document.getElementById('timer-reset').addEventListener('click', resetTimer);
    document.getElementById('timer-log-session').addEventListener('click', () => {
      state.timer.completedFocusReady = false;
      updateTimerDisplay();
      openSessionModal({ prefillMinutes: 25 });
    });
  }

  function init() {
    populateSubjectDropdowns();
    loadAllState();
    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
