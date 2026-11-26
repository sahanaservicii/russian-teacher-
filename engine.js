/* Чистая логика сайта: состояние, адаптивный подбор, проверка ответов, статистика. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RU_ENGINE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'gramotno-russian-progress-v1';
  var TOPICS = ['Орфография', 'Пунктуация', 'Грамматика', 'Стилистика'];
  var DAILY_GOAL = 5;
  var QUIZ_ROUND_SIZE = 10;
  var QUIZ_TITLES = ['Новичок', 'Любопытный', 'Смелый', 'Меткий', 'Словолов', 'Знаток', 'Мастер слова', 'Грамотный', 'Виртуоз', 'Корректор'];
  var GAME_TITLES = ['Новичок', 'Ученик', 'Прилежный', 'Смелый', 'Меткий', 'Словолов', 'Знаток', 'Мастер', 'Грамотный', 'Виртуоз',
    'Корректор', 'Стильвест', 'Пунктуатор', 'Грамматик', 'Редпрофи', 'Литератор', 'Словарь', 'Маэстро', 'Академик', 'Живая классика'];

  function num(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function normText(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е');
  }

  function dateKeyFromDate(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function todayKey(now) {
    return dateKeyFromDate(now ? new Date(now) : new Date());
  }

  function shiftDate(key, delta) {
    var parts = String(key).split('-').map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2] + delta);
    return dateKeyFromDate(d);
  }

  function blankStats() {
    return { correct: 0, wrong: 0, lastSeen: null, wrongStreak: 0 };
  }

  function freshState() {
    return {
      version: 1,
      app: 'gramotno-russian',
      createdAt: new Date().toISOString(),
      questionStats: {},
      days: {},
      quiz: { attempts: [], rounds: [] }
    };
  }

  function sanitizeQuiz(quiz) {
    var q = quiz && typeof quiz === 'object' ? quiz : {};
    return {
      attempts: Array.isArray(q.attempts) ? q.attempts.filter(function (a) { return a && typeof a === 'object'; }).map(function (a) {
        return {
          id: String(a.id || ''),
          correct: !!a.correct,
          given: String(a.given == null ? '' : a.given),
          reason: typeof a.reason === 'string' ? a.reason : '',
          round: num(a.round),
          at: typeof a.at === 'string' ? a.at : ''
        };
      }) : [],
      rounds: Array.isArray(q.rounds) ? q.rounds.filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
        return {
          score: num(r.score),
          correct: num(r.correct),
          total: num(r.total),
          bestCombo: num(r.bestCombo),
          level: num(r.level) || 1,
          at: typeof r.at === 'string' ? r.at : ''
        };
      }) : []
    };
  }

  function sanitizeResults(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
      return {
        id: String(r.id || ''),
        correct: !!r.correct,
        given: String(r.given == null ? '' : r.given),
        at: typeof r.at === 'string' ? r.at : '',
        mode: typeof r.mode === 'string' ? r.mode : 'plan'
      };
    });
  }

  function sanitizeDay(key, day) {
    var d = day && typeof day === 'object' ? day : {};
    return {
      date: key,
      plan: Array.isArray(d.plan) ? d.plan.map(String) : [],
      results: sanitizeResults(d.results),
      extras: Array.isArray(d.extras) ? d.extras.filter(function (e) { return e && typeof e === 'object'; }).map(function (e) {
        return {
          mode: typeof e.mode === 'string' ? e.mode : 'more',
          ids: Array.isArray(e.ids) ? e.ids.map(String) : [],
          results: sanitizeResults(e.results)
        };
      }) : []
    };
  }

  function loadState(raw) {
    if (!raw) return freshState();
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return freshState();
      var state = freshState();
      if (typeof parsed.createdAt === 'string') state.createdAt = parsed.createdAt;
      var qs = parsed.questionStats && typeof parsed.questionStats === 'object' ? parsed.questionStats : {};
      Object.keys(qs).forEach(function (id) {
        var s = qs[id] && typeof qs[id] === 'object' ? qs[id] : {};
        state.questionStats[id] = {
          correct: num(s.correct),
          wrong: num(s.wrong),
          lastSeen: typeof s.lastSeen === 'string' ? s.lastSeen : null,
          wrongStreak: num(s.wrongStreak)
        };
      });
      var days = parsed.days && typeof parsed.days === 'object' ? parsed.days : {};
      Object.keys(days).forEach(function (key) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key)) state.days[key] = sanitizeDay(key, days[key]);
      });
      state.quiz = sanitizeQuiz(parsed.quiz);
      return state;
    } catch (error) {
      return freshState();
    }
  }

  function ensureDay(state, date) {
    var key = date || todayKey();
    if (!state.days[key]) state.days[key] = sanitizeDay(key, {});
    return state.days[key];
  }

  function isDayComplete(day) {
    if (!day || !Array.isArray(day.plan) || day.plan.length === 0) return false;
    var answered = {};
    (day.results || []).forEach(function (r) { answered[r.id] = true; });
    return day.plan.every(function (id) { return !!answered[id]; });
  }

  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(items, rng) {
    var arr = items.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  function getStat(stats, id) {
    return stats[id] || blankStats();
  }

  function daysSince(lastSeen, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lastSeen || '')) return 30;
    var a = Date.parse(lastSeen + 'T00:00:00Z');
    var b = Date.parse(today + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return 30;
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  function topicRates(stats, questions) {
    var result = {};
    TOPICS.forEach(function (t) { result[t] = { correct: 0, wrong: 0 }; });
    questions.forEach(function (q) {
      var s = getStat(stats, q.id);
      if (result[q.topic]) {
        result[q.topic].correct += s.correct;
        result[q.topic].wrong += s.wrong;
      }
    });
    return result;
  }

  function baseWeight(q, stats, today, rates) {
    var s = getStat(stats, q.id);
    var attempts = s.correct + s.wrong;
    var weight = 1;
    weight += s.lastSeen ? Math.min(2, daysSince(s.lastSeen, today) * 0.15) : 2;
    if (attempts) weight += (s.wrong / attempts) * 5;
    weight += Math.min(3, s.wrongStreak || 0);
    var tr = rates[q.topic];
    if (tr && tr.correct + tr.wrong > 0) weight += (tr.wrong / (tr.correct + tr.wrong)) * 3;
    return weight;
  }

  function pickWeighted(pool, weightFn, rng, used) {
    var candidates = pool.filter(function (q) { return used.indexOf(q.id) === -1; });
    if (!candidates.length) return null;
    var weights = candidates.map(function (q) { return Math.max(0.01, weightFn(q)); });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var r = rng() * total;
    for (var i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  function selectQuestions(questions, stats, options) {
    var opts = options || {};
    var count = opts.count || DAILY_GOAL;
    var exclude = opts.exclude || [];
    var date = opts.date || todayKey();
    var onlyWrong = !!opts.onlyWrong;
    var rng = makeRng(hashString(date + '|' + count + '|' + exclude.join(',') + '|' + (onlyWrong ? 'w' : 'a')));
    var rates = topicRates(stats, questions);
    var used = exclude.slice();
    var chosen = [];

    function weight(q) {
      var w = baseWeight(q, stats, date, rates);
      if (onlyWrong) {
        var s = getStat(stats, q.id);
        w = s.wrong > 0 ? 5 + s.wrong * 3 + w : w * 0.05;
      }
      return w;
    }

    function takeFrom(pool) {
      var q = pickWeighted(pool, weight, rng, used);
      if (q) { chosen.push(q); used.push(q.id); }
      return !!q;
    }

    if (!onlyWrong) {
      var topics = shuffle(TOPICS, rng).filter(function (t) {
        return questions.some(function (q) { return q.topic === t; });
      });
      topics.forEach(function (t) {
        if (chosen.length < count) {
          takeFrom(questions.filter(function (q) { return q.topic === t; }));
        }
      });
    }

    var pool = onlyWrong
      ? questions.filter(function (q) { return getStat(stats, q.id).wrong > 0; })
      : questions;
    if (!pool.length) pool = questions;

    while (chosen.length < count) {
      if (!takeFrom(pool)) break;
    }
    return chosen.map(function (q) { return q.id; });
  }

  function checkAnswer(question, given) {
    if (!question) return { correct: false, correctText: '', givenText: '', explanation: '' };
    if (question.type === 'choice') {
      var index = typeof given === 'number' ? given : parseInt(given, 10);
      var correct = index === question.answer;
      var givenText = isFinite(index) && question.options[index] != null ? question.options[index] : String(given == null ? '' : given);
      return {
        correct: correct,
        correctText: question.options[question.answer],
        givenText: givenText,
        explanation: question.explanation
      };
    }
    var accepted = Array.isArray(question.answer) ? question.answer : [question.answer];
    var normalizedGiven = normText(given);
    var givenNoDot = normalizedGiven.replace(/\.$/, '');
    var correct = accepted.some(function (answer) {
      var a = normText(answer);
      return normalizedGiven === a || givenNoDot === a.replace(/\.$/, '');
    });
    return {
      correct: correct,
      correctText: accepted[0],
      givenText: String(given == null ? '' : given),
      explanation: question.explanation
    };
  }

  function recordAnswer(state, question, correct, given, date, mode, targetList) {
    var key = date || todayKey();
    var day = ensureDay(state, key);
    var st = state.questionStats[question.id] || blankStats();
    st.correct += correct ? 1 : 0;
    st.wrong += correct ? 0 : 1;
    st.lastSeen = key;
    st.wrongStreak = correct ? 0 : (st.wrongStreak || 0) + 1;
    state.questionStats[question.id] = st;
    var result = {
      id: question.id,
      correct: !!correct,
      given: String(given == null ? '' : given),
      at: new Date().toISOString(),
      mode: mode || 'plan'
    };
    (Array.isArray(targetList) ? targetList : day.results).push(result);
    return result;
  }

  function accuracy(correct, total) {
    return total ? Math.round((correct / total) * 100) : null;
  }

  function computeStats(state, questions, today) {
    var date = today || todayKey();
    var index = {};
    questions.forEach(function (q) { index[q.id] = q; });

    var byTopic = {};
    var bySubtopic = {};
    TOPICS.forEach(function (t) { byTopic[t] = { correct: 0, wrong: 0, answered: 0, accuracy: null }; });

    var total = 0;
    var correctTotal = 0;
    var errors = [];
    var history = [];
    var completedDates = {};

    Object.keys(state.days).sort().forEach(function (dateKey) {
      var day = state.days[dateKey];
      var complete = isDayComplete(day);
      if (complete) completedDates[dateKey] = true;
      var planCorrect = 0;
      var planAnswered = {};
      (day.results || []).forEach(function (r) {
        var q = index[r.id];
        if (!q) return;
        planAnswered[r.id] = true;
        if (r.correct) planCorrect++;
      });
      var extraCount = 0;
      (day.extras || []).forEach(function (extra) { extraCount += (extra.results || []).length; });
      var dayAnswered = Object.keys(planAnswered).length + extraCount;
      var dayCorrect = 0;

      (day.results || []).concat((day.extras || []).reduce(function (acc, e) {
        return acc.concat(e.results || []);
      }, [])).forEach(function (r) {
        var q = index[r.id];
        if (!q) return;
        total++;
        if (r.correct) { correctTotal++; dayCorrect++; }
        var t = byTopic[q.topic] || (byTopic[q.topic] = { correct: 0, wrong: 0, answered: 0, accuracy: null });
        var s = bySubtopic[q.subtopic] || (bySubtopic[q.subtopic] = {
          subtopic: q.subtopic, topic: q.topic, correct: 0, wrong: 0, answered: 0, accuracy: null
        });
        t.answered++;
        s.answered++;
        if (r.correct) { t.correct++; s.correct++; }
        else {
          t.wrong++; s.wrong++;
          errors.push({
            id: q.id, date: dateKey, at: r.at, given: r.given,
            prompt: q.prompt, topic: q.topic, subtopic: q.subtopic,
            correctText: checkAnswer(q, r.given).correctText,
            explanation: q.explanation, mode: r.mode
          });
        }
      });

      if (dayAnswered || complete) {
        history.push({
          date: dateKey,
          planned: (day.plan || []).length,
          answered: Object.keys(planAnswered).length,
          correct: planCorrect,
          accuracy: accuracy(planCorrect, Object.keys(planAnswered).length),
          extra: extraCount,
          complete: complete,
          dayAccuracy: accuracy(dayCorrect, dayAnswered)
        });
      }
    });

    TOPICS.forEach(function (t) { byTopic[t].accuracy = accuracy(byTopic[t].correct, byTopic[t].answered); });
    var weakSubtopics = Object.keys(bySubtopic).map(function (k) {
      var s = bySubtopic[k];
      s.accuracy = accuracy(s.correct, s.answered);
      return s;
    }).filter(function (s) { return s.wrong > 0; }).sort(function (a, b) {
      return b.wrong - a.wrong || (a.accuracy - b.accuracy) || (b.answered - a.answered);
    });

    var cursor = completedDates[date] ? date : shiftDate(date, -1);
    var streak = 0;
    while (completedDates[cursor]) {
      streak++;
      cursor = shiftDate(cursor, -1);
      if (streak > 5000) break;
    }

    var last14 = [];
    for (var i = 13; i >= 0; i--) {
      var key = shiftDate(date, -i);
      var day = state.days[key];
      var acc = null;
      var answered = 0;
      if (day) {
        var results = (day.results || []).concat((day.extras || []).reduce(function (acc2, e) {
          return acc2.concat(e.results || []);
        }, []));
        answered = results.length;
        if (answered) {
          var good = results.filter(function (r) { return r.correct; }).length;
          acc = accuracy(good, answered);
        }
      }
      last14.push({ date: key, accuracy: acc, answered: answered, complete: isDayComplete(day) });
    }

    history.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    errors.sort(function (a, b) { return (a.at || a.date) < (b.at || b.date) ? 1 : -1; });

    var bestStreak = 0;
    var run = 0;
    var previous = null;
    Object.keys(completedDates).sort().forEach(function (key) {
      run = previous && shiftDate(previous, 1) === key ? run + 1 : 1;
      previous = key;
      if (run > bestStreak) bestStreak = run;
    });

    return {
      today: date,
      total: total,
      correct: correctTotal,
      accuracy: accuracy(correctTotal, total),
      byTopic: byTopic,
      bySubtopic: bySubtopic,
      weakSubtopics: weakSubtopics,
      errors: errors,
      history: history,
      last14: last14,
      streak: streak,
      bestStreak: bestStreak,
      daysCompleted: Object.keys(completedDates).length,
      completedDates: completedDates
    };
  }

  function exportData(state) {
    return JSON.stringify({
      app: 'gramotno-russian',
      version: 1,
      exportedAt: new Date().toISOString(),
      state: state
    }, null, 2);
  }

  function validateImport(text) {
    var obj = JSON.parse(text);
    if (!obj || obj.app !== 'gramotno-russian' || !obj.state || typeof obj.state !== 'object') {
      throw new Error('Это не файл прогресса «Грамотно».');
    }
    return loadState(JSON.stringify(obj.state));
  }

  /* Викторина: отдельный счёт, не смешивается с планом 5 заданий в день. */
  function quizStats(quiz) {
    var result = {};
    ((quiz || {}).attempts || []).forEach(function (a) {
      var s = result[a.id] || blankStats();
      s[a.correct ? 'correct' : 'wrong']++;
      s.lastSeen = typeof a.at === 'string' && a.at.length >= 10 ? a.at.slice(0, 10) : null;
      s.wrongStreak = a.correct ? 0 : (s.wrongStreak || 0) + 1;
      result[a.id] = s;
    });
    return result;
  }

  function quizLevel(quiz) {
    var rounds = ((quiz || {}).rounds || []).length;
    return Math.min(QUIZ_TITLES.length, 1 + Math.floor(rounds / 2));
  }

  function quizTitle(level) {
    var index = Math.max(1, Math.min(QUIZ_TITLES.length, level || 1)) - 1;
    return QUIZ_TITLES[index];
  }

  function quizBest(quiz) {
    var rounds = (quiz || {}).rounds || [];
    var bestScore = 0;
    var bestCombo = 0;
    var totalPoints = 0;
    rounds.forEach(function (r) {
      if (r.score > bestScore) bestScore = r.score;
      if (r.bestCombo > bestCombo) bestCombo = r.bestCombo;
      totalPoints += r.score;
    });
    return { bestScore: bestScore, bestCombo: bestCombo, totalPoints: totalPoints };
  }

  function quizSummary(quiz) {
    var q = quiz || { attempts: [], rounds: [] };
    var best = quizBest(q);
    var level = quizLevel(q);
    var reasons = {};
    var misses = [];
    q.attempts.forEach(function (a) {
      if (a.correct) return;
      if (a.reason) reasons[a.reason] = (reasons[a.reason] || 0) + 1;
      misses.push(a);
    });
    return {
      rounds: q.rounds.length,
      level: level,
      title: quizTitle(level),
      bestScore: best.bestScore,
      bestCombo: best.bestCombo,
      totalPoints: best.totalPoints,
      toNextLevel: level >= QUIZ_TITLES.length ? null : 2 - (q.rounds.length % 2),
      reasons: reasons,
      misses: misses.slice(-5).reverse(),
      lastRounds: q.rounds.slice(-5).reverse()
    };
  }

  function selectQuizQuestions(questions, quiz, roundIndex, exclude) {
    return selectQuestions(questions, quizStats(quiz), {
      count: QUIZ_ROUND_SIZE,
      date: 'quiz|' + roundIndex + '|' + ((quiz || {}).attempts || []).length,
      exclude: exclude || []
    });
  }

  function finishQuizRound(state, round) {
    var quiz = state.quiz || (state.quiz = { attempts: [], rounds: [] });
    var roundNumber = quiz.rounds.length + 1;
    var reasons = round.reasons || {};
    var at = new Date().toISOString();
    (round.results || []).forEach(function (r) {
      quiz.attempts.push({
        id: String(r.id || ''),
        correct: !!r.correct,
        given: String(r.given == null ? '' : r.given),
        reason: reasons[r.id] || '',
        round: roundNumber,
        at: at
      });
    });
    var level = quizLevel({ rounds: quiz.rounds.concat([{}]) });
    quiz.rounds.push({
      score: num(round.score),
      correct: num(round.correct),
      total: num(round.total),
      bestCombo: num(round.bestCombo),
      level: level,
      at: at
    });
    return { level: level, title: quizTitle(level), best: quizBest(quiz) };
  }

  /* Единый игровой слой для всех вкладок. Ничего не меняет в плане и викторине. */
  function gameSummary(state, questions, today) {
    var stats = computeStats(state, questions, today);
    var planXP = 0;
    Object.keys(state.days).forEach(function (key) {
      var day = state.days[key];
      var results = (day.results || []).concat((day.extras || []).reduce(function (acc, e) {
        return acc.concat(e.results || []);
      }, []));
      results.forEach(function (r) { if (r.correct) planXP += 10; });
    });
    var quizXP = quizBest(state.quiz).totalPoints;
    var totalXP = planXP + quizXP;
    var level = Math.min(GAME_TITLES.length, 1 + Math.floor(totalXP / 100));
    var inLevel = level >= GAME_TITLES.length ? 100 : totalXP % 100;
    var day = state.days[today] || { results: [] };
    return {
      totalXP: totalXP,
      planXP: planXP,
      quizXP: quizXP,
      level: level,
      title: GAME_TITLES[level - 1],
      inLevel: inLevel,
      toNext: level >= GAME_TITLES.length ? 0 : 100 - inLevel,
      progress: inLevel,
      streak: stats.streak,
      daysCompleted: stats.daysCompleted,
      quizLevel: quizLevel(state.quiz),
      dailyAnswered: (day.results || []).length,
      dailyGoal: DAILY_GOAL,
      weakCount: stats.weakSubtopics.length,
      errorCount: stats.errors.length
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    TOPICS: TOPICS,
    DAILY_GOAL: DAILY_GOAL,
    QUIZ_ROUND_SIZE: QUIZ_ROUND_SIZE,
    QUIZ_TITLES: QUIZ_TITLES,
    GAME_TITLES: GAME_TITLES,
    normText: normText,
    todayKey: todayKey,
    shiftDate: shiftDate,
    freshState: freshState,
    loadState: loadState,
    ensureDay: ensureDay,
    isDayComplete: isDayComplete,
    selectQuestions: selectQuestions,
    checkAnswer: checkAnswer,
    recordAnswer: recordAnswer,
    computeStats: computeStats,
    quizStats: quizStats,
    quizLevel: quizLevel,
    quizTitle: quizTitle,
    quizBest: quizBest,
    quizSummary: quizSummary,
    selectQuizQuestions: selectQuizQuestions,
    finishQuizRound: finishQuizRound,
    gameSummary: gameSummary,
    exportData: exportData,
    validateImport: validateImport
  };
});
