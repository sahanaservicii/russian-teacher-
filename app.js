/* Интерфейс тренажёра. Только локальные данные и уже загруженные скрипты. */
(function () {
  'use strict';

  var DATA = window.RU_DATA;
  var ENGINE = window.RU_ENGINE;
  var QUESTIONS = DATA.QUESTIONS;
  var RULES = DATA.RULES;

  var questionIndex = {};
  QUESTIONS.forEach(function (q) { questionIndex[q.id] = q; });

  var storageAvailable = true;
  var rawState = null;
  try { rawState = localStorage.getItem(ENGINE.STORAGE_KEY); } catch (error) { storageAvailable = false; }

  var state = ENGINE.loadState(rawState);
  var today = ENGINE.todayKey();
  var day = ENGINE.ensureDay(state, today);

  if (!storageAvailable) {
    setTimeout(function () { toast('localStorage недоступен: прогресс не сохранится.'); }, 400);
  }

  var ui = {
    tab: 'train',
    mode: 'plan',
    extraIndex: null,
    selected: null,
    feedback: null,
    filter: 'all',
    quiz: {
      screen: 'intro',
      ids: [],
      index: 0,
      results: [],
      reasons: {},
      score: 0,
      combo: 0,
      bestCombo: 0,
      feedback: null,
      selected: null,
      lastSummary: null
    }
  };

  var host = document.getElementById('questionHost');
  var quizHost = document.getElementById('quizContent');
  var toastTimer = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function pct(correct, total) {
    return total ? Math.round((correct / total) * 100) : null;
  }

  function save() {
    if (!storageAvailable) return;
    try { localStorage.setItem(ENGINE.STORAGE_KEY, JSON.stringify(state)); }
    catch (error) { toast('Не удалось сохранить прогресс.'); }
  }

  function toast(message) {
    var el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 3200);
  }

  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  function formatDate(key, withYear) {
    var parts = String(key).split('-').map(Number);
    var text = parts[2] + ' ' + (MONTHS[parts[1] - 1] || '');
    return withYear ? text + ' ' + parts[0] : text;
  }

  function renderGameBar() {
    var game = ENGINE.gameSummary(state, QUESTIONS, today);
    document.getElementById('gameLevel').textContent = game.level;
    document.getElementById('gameTitle').textContent = game.title;
    document.getElementById('gameXpText').textContent = game.totalXP + ' XP · до уровня ' +
      (game.level >= ENGINE.GAME_TITLES.length ? 'MAX' : game.toNext + ' XP');
    document.getElementById('gameXpFill').style.width = game.progress + '%';
    document.getElementById('gameStreak').textContent = '🔥 ' + game.streak + ' дней';
    document.getElementById('gameDaily').textContent = '★ ' + game.dailyAnswered + ' / ' + game.dailyGoal + ' сегодня';
    document.getElementById('gameQuizLevel').textContent = 'Викторина: ур. ' + game.quizLevel;
    return game;
  }

  function levelPathHtml(level) {
    var shown = 10;
    var current = Math.min(level, shown);
    var html = '';
    for (var i = 1; i <= shown; i++) {
      var cls = i < current ? 'done' : (i === current ? 'current' : 'locked');
      html += '<div class="quest-node ' + cls + '">' + (i < current ? '✓' : i) + '</div>';
    }
    return '<div class="quest-path">' + html + '</div>';
  }

  function resetDayIfStale() {
    var valid = {};
    questionIndex && Object.keys(questionIndex).forEach(function (id) { valid[id] = true; });
    day.plan = (day.plan || []).filter(function (id) { return valid[id]; });
    if (day.plan.length < ENGINE.DAILY_GOAL) {
      var fresh = ENGINE.selectQuestions(QUESTIONS, state.questionStats, {
        count: ENGINE.DAILY_GOAL, date: today, exclude: day.plan
      });
      fresh.forEach(function (id) {
        if (day.plan.length < ENGINE.DAILY_GOAL && day.plan.indexOf(id) === -1) day.plan.push(id);
      });
      save();
    }
    day.extras.forEach(function (extra) {
      extra.ids = (extra.ids || []).filter(function (id) { return valid[id]; });
    });
  }

  function planAnswered() {
    var seen = {};
    day.results.forEach(function (r) { seen[r.id] = true; });
    return Object.keys(seen).length;
  }

  function planAccuracy() {
    var correct = day.results.filter(function (r) { return r.correct; }).length;
    return pct(correct, day.results.length);
  }

  function activeQueue() {
    if (ui.mode === 'extra' && day.extras[ui.extraIndex]) {
      var extra = day.extras[ui.extraIndex];
      return {
        ids: extra.ids,
        results: extra.results,
        mode: extra.mode,
        label: extra.mode === 'errors' ? 'Повтор ошибок' : 'Дополнительная практика'
      };
    }
    return { ids: day.plan, results: day.results, mode: 'plan', label: 'План дня' };
  }

  function nextQuestion() {
    var queue = activeQueue();
    for (var i = 0; i < queue.ids.length; i++) {
      var id = queue.ids[i];
      var answered = queue.results.some(function (r) { return r.id === id; });
      if (!answered && questionIndex[id]) return questionIndex[id];
    }
    return null;
  }

  function displayQuestion() {
    if (ui.feedback && questionIndex[ui.feedback.id]) return questionIndex[ui.feedback.id];
    return nextQuestion();
  }

  function updateDaySummary() {
    var answered = planAnswered();
    document.getElementById('todayLabel').textContent = 'Сегодня · ' + formatDate(today, true);
    document.getElementById('dayCounter').textContent = answered + ' / ' + ENGINE.DAILY_GOAL;
    document.getElementById('dayAccuracy').textContent = planAccuracy() == null ? '—' : planAccuracy() + '%';
    document.getElementById('dayProgress').style.width = Math.min(100, (answered / ENGINE.DAILY_GOAL) * 100) + '%';
  }

  function focusHtml(stats) {
    var items = stats.weakSubtopics.slice(0, 3);
    if (!items.length) {
      return '<p class="empty">Ошибок пока нет — решено верно ' +
        (stats.total ? stats.total + ' заданий' : 'ни одного задания') + '. Продолжайте в том же духе.</p>';
    }
    return items.map(function (item) {
      var rule = RULES[item.subtopic];
      return '<div class="focus-item">' +
        '<div class="focus-title"><span>' + esc(item.subtopic) + '</span><span>−' + item.wrong + '</span></div>' +
        (rule ? '<div class="focus-rule">' + esc(rule.text) + '</div>' : '') +
        '</div>';
    }).join('');
  }

  function renderTrain() {
    renderGameBar();
    updateDaySummary();
    var stats = ENGINE.computeStats(state, QUESTIONS, today);
    document.getElementById('focusList').innerHTML = focusHtml(stats);

    var queue = activeQueue();
    var q = displayQuestion();

    if (ui.mode === 'plan') {
      document.getElementById('trainTitle').textContent = 'Пять заданий на сегодня';
      document.getElementById('trainLead').textContent = 'Отвечайте спокойно: после каждого задания будет короткое объяснение.';
    } else {
      document.getElementById('trainTitle').textContent = queue.label;
      document.getElementById('trainLead').textContent = 'Дополнительная тренировка не меняет план дня, но помогает закрепить слабые темы.';
    }

    if (!q) { renderDone(queue, stats); return; }

    var position = queue.ids.indexOf(q.id) + 1;
    var html = '<div class="card question-card">';
    if (ui.mode === 'extra') {
      html += '<div class="extra-banner">Дополнительно · ' + esc(queue.label) + '</div>';
    }
    html += '<div class="question-top">' +
      '<span class="question-index">ЗАДАНИЕ ' + position + ' ИЗ ' + queue.ids.length + '</span>' +
      '<span class="chip">' + esc(q.topic) + '</span>' +
      '</div>' +
      '<h2 class="question-prompt">' + esc(q.prompt) + '</h2>' +
      '<p class="question-sub">Тема: ' + esc(q.subtopic) + '</p>';

    if (q.type === 'choice') {
      if (ui.feedback) {
        html += '<div class="options">' + q.options.map(function (option, i) {
          var cls = 'option';
          if (i === q.answer) cls += ' is-correct';
          if (ui.feedback.given !== q.answer && String(ui.feedback.given) === String(i)) cls += ' is-wrong';
          return '<button type="button" class="' + cls + '" disabled>' +
            '<span class="option-letter">' + 'АБВГ'[i] + '</span><span>' + esc(option) + '</span></button>';
        }).join('') + '</div>';
      } else {
        html += '<div class="options">' + q.options.map(function (option, i) {
          var cls = 'option' + (ui.selected === i ? ' is-selected' : '');
          return '<button type="button" class="' + cls + '" data-option="' + i + '">' +
            '<span class="option-letter">' + 'АБВГ'[i] + '</span><span>' + esc(option) + '</span></button>';
        }).join('') + '</div>';
      }
    } else {
      var value = ui.feedback ? ui.feedback.given : '';
      var inputClass = ui.feedback ? (ui.feedback.correct ? 'is-correct' : 'is-wrong') : '';
      html += '<div class="answer-field"><input id="answerInput" type="text" autocomplete="off" spellcheck="false" ' +
        'placeholder="Введите ответ" value="' + esc(value) + '" class="' + inputClass + '"' +
        (ui.feedback ? ' readonly' : ' autofocus') + '></div>';
    }

    if (ui.feedback) {
      var result = ui.feedback.result;
      html += '<div class="feedback ' + (ui.feedback.correct ? 'ok' : 'bad') + '">' +
        '<div class="feedback-title">' + (ui.feedback.correct ? 'Верно ✓ +10 XP' : 'Не совсем ✗ · разбор даст XP позже') + '</div>' +
        (ui.feedback.correct ? '' : '<div class="feedback-answer">Ваш ответ: <b>' + esc(result.givenText || '—') + '</b>. ' +
          'Правильно: <b>' + esc(result.correctText) + '</b>.</div>') +
        '<div class="feedback-rule">' + esc(result.explanation) + '</div>' +
        '</div>' +
        '<div class="question-actions"><button type="button" class="button primary" data-action="next">Дальше →</button></div>';
    } else {
      html += '<div class="question-actions"><button type="button" class="button primary" data-action="check">Проверить</button></div>';
    }
    html += '</div>';
    host.innerHTML = html;
  }

  function renderDone(queue, stats) {
    var planDone = ENGINE.isDayComplete(day);
    if (!planDone && ui.mode === 'plan') {
      host.innerHTML = '<div class="card done-card"><h2>План дня ещё не собран</h2>' +
        '<p class="lead">Обновите страницу — задания будут подготовлены заново.</p></div>';
      return;
    }

    if (ui.mode === 'extra') {
      var extraCorrect = queue.results.filter(function (r) { return r.correct; }).length;
      var extraAcc = pct(extraCorrect, queue.results.length);
      host.innerHTML = '<div class="card done-card">' +
        '<div class="done-icon">✓</div><h2>' + esc(queue.label) + ' завершён</h2>' +
        '<p class="lead">Верно ' + extraCorrect + ' из ' + queue.results.length + ' · точность ' +
        (extraAcc == null ? '—' : extraAcc + '%') + '</p>' +
        '<div class="done-actions">' +
        '<button type="button" class="button primary" data-action="back-to-plan">К плану дня</button>' +
        '<button type="button" class="button" data-action="more">Ещё 5 заданий</button>' +
        '<button type="button" class="button" data-action="go-stats">Статистика</button>' +
        '</div></div>';
      return;
    }

    var correct = day.results.filter(function (r) { return r.correct; }).length;
    var acc = pct(correct, day.results.length);
    var hasErrors = stats.errors.length > 0;
    host.innerHTML = '<div class="card done-card">' +
      '<div class="done-icon">✓</div>' +
      '<h2>План дня выполнен</h2>' +
      '<p class="lead">Пять заданий позади. За день начислено ' + (correct * 10) +
      ' XP. Посмотрите слабые места и возвращайтесь завтра за новыми.</p>' +
      '<div class="done-stats">' +
      '<div><strong>' + correct + ' / ' + day.results.length + '</strong><span>верных ответов</span></div>' +
      '<div><strong>' + (acc == null ? '—' : acc + '%') + '</strong><span>точность</span></div>' +
      '<div><strong>' + stats.streak + '</strong><span>дней подряд</span></div>' +
      '</div>' +
      (stats.weakSubtopics.length ? '<p class="lead">Сегодня стоит подтянуть: ' +
        stats.weakSubtopics.slice(0, 3).map(function (x) { return esc(x.subtopic); }).join(', ') + '.</p>' : '') +
      '<div class="done-actions">' +
      (hasErrors ? '<button type="button" class="button primary" data-action="errors">Повторить ошибки</button>' : '') +
      '<button type="button" class="button" data-action="more">Ещё 5 заданий</button>' +
      '<button type="button" class="button" data-action="go-stats">Статистика</button>' +
      '</div></div>';
  }

  function answerCurrent() {
    var q = displayQuestion();
    if (!q || ui.feedback) return;
    var given = q.type === 'choice' ? ui.selected : (document.getElementById('answerInput') || {}).value;
    if (q.type === 'choice' && (ui.selected === null || ui.selected === undefined)) {
      toast('Сначала выберите вариант ответа.');
      return;
    }
    if (q.type === 'input' && !String(given || '').trim()) {
      toast('Введите ответ.');
      return;
    }
    var result = ENGINE.checkAnswer(q, given);
    var storedGiven = q.type === 'choice' ? q.options[ui.selected] : given;
    var queue = activeQueue();
    var target = queue.mode === 'plan' ? null : queue.results;
    ENGINE.recordAnswer(state, q, result.correct, storedGiven, today, queue.mode, target);
    save();
    ui.feedback = { id: q.id, given: given, correct: result.correct, result: result };
    renderTrain();
    renderStats();
    renderErrors();
  }

  function startExtra(mode) {
    var stats = ENGINE.computeStats(state, QUESTIONS, today);
    if (mode === 'errors' && !stats.errors.length) {
      toast('Ошибок пока нет — нечего повторять.');
      return;
    }
    var exclude = mode === 'errors' ? [] : day.plan.slice();
    day.extras.forEach(function (e) {
      if (mode !== 'errors') exclude = exclude.concat(e.ids);
    });
    var ids = ENGINE.selectQuestions(QUESTIONS, state.questionStats, {
      count: ENGINE.DAILY_GOAL,
      date: today + '|' + mode + '|' + day.extras.length,
      exclude: exclude,
      onlyWrong: mode === 'errors'
    });
    if (!ids.length) { toast('Не нашлось подходящих заданий.'); return; }
    day.extras.push({ mode: mode, ids: ids, results: [] });
    save();
    ui.mode = 'extra';
    ui.extraIndex = day.extras.length - 1;
    ui.feedback = null;
    ui.selected = null;
    setTab('train');
  }

  host.addEventListener('click', function (event) {
    var option = event.target.closest('[data-option]');
    if (option && !ui.feedback) {
      ui.selected = parseInt(option.getAttribute('data-option'), 10);
      renderTrain();
      return;
    }
    var action = event.target.closest('[data-action]');
    if (!action) return;
    switch (action.getAttribute('data-action')) {
      case 'check': answerCurrent(); break;
      case 'next':
        ui.feedback = null;
        ui.selected = null;
        renderTrain();
        break;
      case 'back-to-plan':
        ui.mode = 'plan';
        ui.extraIndex = null;
        ui.feedback = null;
        renderTrain();
        break;
      case 'more': startExtra('more'); break;
      case 'errors': startExtra('errors'); break;
      case 'go-stats': setTab('stats'); break;
    }
  });

  host.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && event.target && event.target.id === 'answerInput' && !ui.feedback) {
      event.preventDefault();
      answerCurrent();
    }
  });

  function renderStats() {
    var stats = ENGINE.computeStats(state, QUESTIONS, today);
    var game = renderGameBar();
    document.getElementById('xpHero').innerHTML =
      '<div class="game-xp-top"><strong>Уровень ' + game.level + ' · ' + esc(game.title) + '</strong>' +
      '<span>' + game.totalXP + ' XP · до следующего ' + game.toNext + ' XP</span></div>' +
      levelPathHtml(game.level) +
      '<div class="xp-track"><div class="xp-fill" style="width:' + game.progress + '%"></div></div>' +
      '<p class="muted">XP начисляется за верные ответы плана и за раунды викторины. Ошибки не штрафуются.</p>';
    document.getElementById('kpiDays').textContent = stats.daysCompleted;
    document.getElementById('kpiStreak').textContent = stats.streak;
    document.getElementById('kpiAccuracy').textContent = stats.accuracy == null ? '—' : stats.accuracy + '%';
    document.getElementById('kpiAnswers').textContent = stats.total;

    document.getElementById('chart').innerHTML = stats.last14.map(function (item) {
      var height = item.accuracy == null ? 4 : Math.max(6, item.accuracy);
      var cls = 'bar' + (item.accuracy == null ? ' empty-bar' : '') + (item.complete ? ' complete-bar' : '');
      var label = item.date.slice(8) + '.' + item.date.slice(5, 7);
      var title = formatDate(item.date, true) + ': ' +
        (item.accuracy == null ? 'нет ответов' : item.accuracy + '%');
      return '<div class="bar-col" title="' + esc(title) + '">' +
        '<span class="bar-value">' + (item.accuracy == null ? '' : item.accuracy + '%') + '</span>' +
        '<div class="' + cls + '" style="height:' + height + '%"></div>' +
        '<span class="bar-label">' + label + '</span></div>';
    }).join('');

    document.getElementById('topicBars').innerHTML = ENGINE.TOPICS.map(function (topic) {
      var t = stats.byTopic[topic];
      var acc = t.accuracy == null ? 0 : t.accuracy;
      var cls = acc && acc < 70 ? 'mini-fill low' : 'mini-fill';
      return '<div class="topic-row"><div class="topic-row-top"><span>' + esc(topic) +
        '</span><b>' + (t.accuracy == null ? '—' : acc + '%') + '</b></div>' +
        '<div class="mini-track"><div class="' + cls + '" style="width:' + acc + '%"></div></div>' +
        '<div class="topic-meta">' + t.answered + ' ответов · ' + t.wrong + ' ошибок</div></div>';
    }).join('');

    document.getElementById('weakList').innerHTML = stats.weakSubtopics.length
      ? stats.weakSubtopics.slice(0, 4).map(function (item) {
        var rule = RULES[item.subtopic];
        return '<div class="weak-item"><div class="weak-item-head"><span>' + esc(item.subtopic) +
          '</span><b>−' + item.wrong + '</b></div>' +
          '<small>' + esc(item.topic) + ' · точность ' + item.accuracy + '%' +
          (rule ? ' · ' + esc(rule.text) : '') + '</small></div>';
      }).join('')
      : '<p class="empty">Ошибок нет. Так держать!</p>';

    document.getElementById('historyBody').innerHTML = stats.history.length
      ? stats.history.slice(0, 10).map(function (item) {
        return '<tr><td>' + formatDate(item.date, true) + '</td>' +
          '<td class="' + (item.complete ? 'done' : '') + '">' + item.answered + ' / ' + item.planned + '</td>' +
          '<td>' + item.correct + '</td>' +
          '<td>' + (item.accuracy == null ? '—' : item.accuracy + '%') + '</td>' +
          '<td>' + item.extra + '</td></tr>';
      }).join('')
      : '<tr><td colspan="5" class="empty">История появится после первых заданий.</td></tr>';
  }

  function renderErrors() {
    var stats = ENGINE.computeStats(state, QUESTIONS, today);
    var game = renderGameBar();
    document.getElementById('errorGameNote').innerHTML =
      '<strong>Ошибка — это будущий XP.</strong> Промахов: ' + game.errorCount +
      ', слабых тем: ' + game.weakCount + '. Повторите тему — и верните очки в тренировке или викторине. ' +
      'Никаких штрафов и сердечек нет.';
    var unique = {};
    stats.errors.forEach(function (e) { unique[e.id] = true; });
    document.getElementById('errorBadge').textContent = Object.keys(unique).length;

    var filtered = stats.errors.filter(function (e) {
      return ui.filter === 'all' || e.topic === ui.filter;
    });
    document.getElementById('errorList').innerHTML = filtered.length
      ? filtered.map(function (e) {
        return '<article class="error-card">' +
          '<div class="error-card-head"><span class="chip">' + esc(e.topic) + '</span>' +
          '<span class="chip warm">' + esc(e.subtopic) + '</span>' +
          '<span class="error-date">' + formatDate(e.date, true) + '</span></div>' +
          '<div class="error-prompt">' + esc(e.prompt) + '</div>' +
          '<div class="error-answers"><div>Ваш ответ: <b>' + esc(e.given || '—') + '</b></div>' +
          '<div class="good">Правильно: <b>' + esc(e.correctText) + '</b></div></div>' +
          '<div class="error-explain">' + esc(e.explanation) + '</div></article>';
      }).join('')
      : '<div class="card"><p class="empty">' +
      (ui.filter === 'all' ? 'Ошибок пока нет — это отличный результат.' : 'В этой теме ошибок пока нет.') +
      '</p></div>';
  }

  function renderRules() {
    var stats = ENGINE.computeStats(state, QUESTIONS, today);
    var game = renderGameBar();
    document.getElementById('rulesGameNote').innerHTML =
      '<strong>Правило = XP в будущем.</strong> Уровень ' + game.level + ' · ' + esc(game.title) +
      '. ' + (stats.weakSubtopics.length
        ? 'Сейчас стоит перечитать: ' + stats.weakSubtopics.slice(0, 3).map(function (x) {
          return '<span class="chip warm">' + esc(x.subtopic) + '</span>';
        }).join(' ')
        : 'Ошибок пока нет — правила можно просто освежить.');
    var byTopic = {};
    Object.keys(RULES).forEach(function (subtopic) {
      var q = QUESTIONS.find(function (item) { return item.subtopic === subtopic; });
      var topic = q ? q.topic : 'Разное';
      (byTopic[topic] || (byTopic[topic] = [])).push(subtopic);
    });
    document.getElementById('rulesList').innerHTML = ENGINE.TOPICS.map(function (topic) {
      var items = byTopic[topic] || [];
      if (!items.length) return '';
      return '<div class="rules-group"><h2>' + esc(topic) + '</h2>' +
        items.map(function (name) {
          var rule = RULES[name];
          return '<details class="rule-item"><summary>' + esc(name) + '</summary>' +
            '<p>' + esc(rule.text) + '</p><p><code>' + esc(rule.example) + '</code></p></details>';
        }).join('') + '</div>';
    }).join('');
  }

  /* ---------- Викторина: отдельный режим, план 5 заданий не трогаем ---------- */

  function quizSummary() {
    return ENGINE.quizSummary(state.quiz);
  }

  function updateQuizBadge() {
    document.getElementById('quizLevelBadge').textContent = quizSummary().level;
  }

  function resetQuizUi() {
    ui.quiz.screen = 'intro';
    ui.quiz.ids = [];
    ui.quiz.index = 0;
    ui.quiz.results = [];
    ui.quiz.reasons = {};
    ui.quiz.score = 0;
    ui.quiz.combo = 0;
    ui.quiz.bestCombo = 0;
    ui.quiz.feedback = null;
    ui.quiz.selected = null;
    ui.quiz.lastSummary = null;
  }

  function renderQuizIntro() {
    var s = quizSummary();
    var misses = s.misses.length
      ? s.misses.map(function (a) {
        var q = questionIndex[a.id];
        return '<div class="miss-item">' + esc(q ? q.prompt : a.id) +
          '<br><b>' + esc(q ? q.explanation : '') + '</b></div>';
      }).join('')
      : '<p class="empty">Промахов пока нет. Первый же раунд покажет, что подтянуть.</p>';
    var rounds = s.lastRounds.length
      ? s.lastRounds.map(function (r, i) {
        return '<div class="round-item">Раунд ' + (s.rounds - i) + ': <b>' + r.score + ' очков</b>' +
          '<span>' + r.correct + '/' + r.total + '</span></div>';
      }).join('')
      : '<p class="empty">Рекорд появится после первого раунда.</p>';

    var path = '';
    for (var level = 1; level <= ENGINE.QUIZ_TITLES.length; level++) {
      var nodeClass = level < s.level ? 'done' : (level === s.level ? 'current' : 'locked');
      path += '<div class="quest-node ' + nodeClass + '" title="Уровень ' + level + ' — ' +
        esc(ENGINE.quizTitle(level)) + '">' + (level < s.level ? '✓' : level) + '</div>';
    }
    var xpWidth = s.toNextLevel == null ? 100 : (s.rounds % 2) * 50;

    quizHost.innerHTML = '<div class="quiz-grid">' +
      '<div class="card quiz-intro">' +
      '<span class="quiz-kicker">Раунд ' + (s.rounds + 1) + ' · ' + ENGINE.QUIZ_ROUND_SIZE + ' вопросов</span>' +
      '<h2>Готовы сыграть?</h2>' +
      '<p class="lead">Отвечайте без спешки: очки растут за серию, а ошибка ничего не отнимает. Вы играете только со своим рекордом.</p>' +
      '<div class="level-line"><div class="level-badge">' + s.level + '</div>' +
      '<div class="level-text"><strong>Уровень ' + s.level + ' · ' + esc(s.title) + '</strong>' +
      '<span>' + (s.toNextLevel ? 'До следующего уровня: ' + s.toNextLevel + ' раунд(а)' : 'Максимальный уровень достигнут') + '</span></div></div>' +
      '<div class="quest-path">' + path + '</div>' +
      '<div class="xp-line"><span>XP до следующего уровня</span><span>' +
      (s.toNextLevel == null ? 'MAX' : s.rounds % 2 + ' / 2 раунда') + '</span></div>' +
      '<div class="xp-track"><div class="xp-fill" style="width:' + xpWidth + '%"></div></div>' +
      '<div class="record-grid">' +
      '<div class="record"><strong>' + s.bestScore + '</strong><span>лучший XP</span></div>' +
      '<div class="record"><strong>🔥' + s.bestCombo + '</strong><span>лучшая серия</span></div>' +
      '<div class="record"><strong>' + s.totalPoints + '</strong><span>XP всего</span></div>' +
      '</div>' +
      '<ul class="quiz-rules">' +
      '<li><b>+10</b> за верный ответ, до <b>+30</b> за длинную серию.</li>' +
      '<li><b>0</b> штрафа за ошибку: она становится подсказкой.</li>' +
      '<li><b>+2</b> очка, если назвать причину ошибки — вопрос вернётся позже.</li>' +
      '</ul>' +
      '<button type="button" class="button primary" data-quiz-action="start">Начать раунд →</button>' +
      '</div>' +
      '<aside class="quiz-side">' +
      '<div class="card"><h2>Последние раунды</h2><div class="round-list">' + rounds + '</div></div>' +
      '<div class="card"><h2>Промахи, которые вернутся</h2><div class="miss-list">' + misses + '</div></div>' +
      '</aside></div>';
  }

  function renderQuizGame() {
    var qz = ui.quiz;
    var q = questionIndex[qz.ids[qz.index]];
    if (!q) { finishQuizRound(); return; }

    var html = '<div class="quiz-hud">' +
      '<div class="hud-item"><span>XP</span><strong>★ ' + qz.score + '</strong></div>' +
      '<div class="hud-item hot"><span>Серия</span><strong>🔥×' + qz.combo + '</strong></div>' +
      '<div class="hud-item"><span>Вопрос</span><strong>' + (qz.index + 1) + '/' + ENGINE.QUIZ_ROUND_SIZE + '</strong></div>' +
      '<div class="hud-item"><span>Уровень</span><strong>' + quizSummary().level + '</strong></div>' +
      '</div>' +
      '<div class="quiz-progress"><div class="quiz-progress-fill" style="width:' +
      ((qz.index / ENGINE.QUIZ_ROUND_SIZE) * 100) + '%"></div></div>' +
      '<div class="card quiz-card">' +
      '<div class="question-top"><span class="question-index">ВОПРОС ' + (qz.index + 1) + '</span>' +
      '<span class="chip warm">' + esc(q.topic) + '</span></div>' +
      '<h2 class="question-prompt">' + esc(q.prompt) + '</h2>' +
      '<p class="question-sub">Подтема: ' + esc(q.subtopic) + '</p>';

    if (q.type === 'choice') {
      if (qz.feedback) {
        html += '<div class="options">' + q.options.map(function (option, i) {
          var cls = 'option';
          if (i === q.answer) cls += ' is-correct';
          if (qz.feedback.given !== q.answer && String(qz.feedback.given) === String(i)) cls += ' is-wrong';
          return '<button type="button" class="' + cls + '" disabled>' +
            '<span class="option-letter">' + 'АБВГ'[i] + '</span><span>' + esc(option) + '</span></button>';
        }).join('') + '</div>';
      } else {
        html += '<div class="options">' + q.options.map(function (option, i) {
          var cls = 'option' + (qz.selected === i ? ' is-selected' : '');
          return '<button type="button" class="' + cls + '" data-quiz-option="' + i + '">' +
            '<span class="option-letter">' + 'АБВГ'[i] + '</span><span>' + esc(option) + '</span></button>';
        }).join('') + '</div>';
      }
    } else {
      var value = qz.feedback ? qz.feedback.given : '';
      var cls = qz.feedback ? (qz.feedback.correct ? 'is-correct' : 'is-wrong') : '';
      html += '<div class="answer-field"><input id="quizAnswerInput" type="text" autocomplete="off" spellcheck="false" ' +
        'placeholder="Введите ответ" value="' + esc(value) + '" class="' + cls + '"' +
        (qz.feedback ? ' readonly' : ' autofocus') + '></div>';
    }

    if (qz.feedback) {
      var result = qz.feedback.result;
      var reason = qz.reasons[q.id];
      html += '<div class="quiz-feedback ' + (qz.feedback.correct ? 'ok' : 'bad') + '">' +
        '<div class="quiz-feedback-title">' +
        (qz.feedback.correct ? 'Верно! +' + qz.feedback.gain + ' очков' : 'Ошибка — это подсказка') + '</div>' +
        (qz.feedback.correct ? '' : '<div>Ваш ответ: <b>' + esc(result.givenText || '—') + '</b>. ' +
          'Правильно: <b>' + esc(result.correctText) + '</b>.</div>') +
        '<div class="feedback-rule">' + esc(result.explanation) + '</div>';
      if (!qz.feedback.correct) {
        html += '<div class="reason-row">' +
          ['Не знал правило', 'Торопился', 'Перепутал похожее'].map(function (label) {
            var picked = reason === label;
            return '<button type="button" class="reason-button' + (picked ? ' is-picked' : '') + '" ' +
              'data-quiz-action="reason" data-reason="' + esc(label) + '"' + (reason ? ' disabled' : '') + '>' +
              esc(label) + '</button>';
          }).join('') + '</div>' +
          (reason ? '<div class="quiz-bonus">+2 очка за честный разбор · этот вопрос вернётся позже</div>'
            : '<div class="quiz-bonus">Назовите причину — получите +2 очка</div>') +
          '<div class="growth-note">Как ошибаться правильно: прочитайте правило, назовите причину и дайте себе повторить тему позже. Ошибка — не оценка, а данные.</div>';
      }
      html += '</div>' +
        '<div class="question-actions"><button type="button" class="button primary" data-quiz-action="' +
        (qz.index === qz.ids.length - 1 ? 'finish' : 'next') + '">' +
        (qz.index === qz.ids.length - 1 ? 'Завершить раунд →' : 'Дальше →') + '</button></div>';
    } else {
      html += '<div class="question-actions"><button type="button" class="button primary" data-quiz-action="check">Ответить</button></div>';
    }
    html += '</div>';
    quizHost.innerHTML = html;
  }

  function quizAnswer() {
    var qz = ui.quiz;
    if (qz.feedback) return;
    var q = questionIndex[qz.ids[qz.index]];
    if (!q) return;
    var given = q.type === 'choice' ? qz.selected : (document.getElementById('quizAnswerInput') || {}).value;
    if (q.type === 'choice' && (qz.selected === null || qz.selected === undefined)) {
      toast('Выберите вариант.');
      return;
    }
    if (q.type === 'input' && !String(given || '').trim()) {
      toast('Введите ответ.');
      return;
    }
    var result = ENGINE.checkAnswer(q, given);
    var gain = 0;
    if (result.correct) {
      qz.combo++;
      gain = 10 + Math.min(4, qz.combo - 1) * 5;
      if (qz.combo > qz.bestCombo) qz.bestCombo = qz.combo;
    } else {
      qz.combo = 0;
    }
    qz.score += gain;
    qz.results.push({
      id: q.id,
      correct: result.correct,
      given: q.type === 'choice' ? q.options[qz.selected] : given
    });
    qz.feedback = { id: q.id, given: qz.selected, correct: result.correct, result: result, gain: gain };
    renderQuiz();
  }

  function startQuizRound() {
    var qz = ui.quiz;
    var recent = {};
    state.quiz.attempts.slice(-ENGINE.QUIZ_ROUND_SIZE * 3).forEach(function (a) { recent[a.id] = true; });
    var ids = ENGINE.selectQuizQuestions(QUESTIONS, state.quiz, state.quiz.rounds.length + 1, Object.keys(recent));
    if (ids.length < ENGINE.QUIZ_ROUND_SIZE) ids = ENGINE.selectQuizQuestions(QUESTIONS, state.quiz, state.quiz.rounds.length + 1);
    qz.ids = ids;
    qz.index = 0;
    qz.results = [];
    qz.reasons = {};
    qz.score = 0;
    qz.combo = 0;
    qz.bestCombo = 0;
    qz.feedback = null;
    qz.selected = null;
    qz.screen = 'game';
    renderQuiz();
  }

  function finishQuizRound() {
    var qz = ui.quiz;
    var previousBest = ENGINE.quizBest(state.quiz).bestScore;
    var info = ENGINE.finishQuizRound(state, {
      score: qz.score,
      results: qz.results,
      reasons: qz.reasons,
      bestCombo: qz.bestCombo
    });
    save();
    var correct = qz.results.filter(function (r) { return r.correct; }).length;
    qz.lastSummary = {
      newRecord: qz.score > previousBest,
      correct: correct,
      accuracy: pct(correct, qz.results.length),
      score: qz.score,
      level: info.level,
      title: info.title
    };
    qz.screen = 'result';
    updateQuizBadge();
    renderQuiz();
  }

  function renderQuizResult() {
    var qz = ui.quiz;
    var s = qz.lastSummary;
    quizHost.innerHTML = '<div class="card quiz-intro quiz-result">' +
      '<div class="result-banner' + (s.newRecord ? ' is-record' : '') + '">' +
      '<span class="result-icon">★</span>' +
      '<h2>' + (s.newRecord ? 'Новый личный рекорд!' : 'Раунд пройден') + '</h2>' +
      '</div>' +
      '<p class="lead">Вы набрали ' + s.score + ' XP. Уровень ' + s.level + ' — ' + esc(s.title) + '.</p>' +
      '<div class="record-grid">' +
      '<div class="record"><strong>★ ' + s.score + '</strong><span>XP в раунде</span></div>' +
      '<div class="record"><strong>' + s.accuracy + '%</strong><span>точность</span></div>' +
      '<div class="record"><strong>🔥 ' + qz.bestCombo + '</strong><span>лучшая серия</span></div>' +
      '</div>' +
      '<div class="growth-note"><b>Как ошибаться правильно:</b> ' +
      '1) прочитайте правило к ошибке; 2) назовите причину — не знали, торопились или перепутали; ' +
      '3) дайте теме вернуться в следующем раунде. Так ошибка становится тренировкой, а не провалом.</div>' +
      '<div class="done-actions">' +
      '<button type="button" class="button primary" data-quiz-action="start">Ещё раунд →</button>' +
      '<button type="button" class="button" data-quiz-action="intro">К рекордам</button>' +
      '<button type="button" class="button" data-quiz-action="plan">К плану дня</button>' +
      '</div></div>';
  }

  function renderQuiz() {
    renderGameBar();
    updateQuizBadge();
    if (ui.quiz.screen === 'game') renderQuizGame();
    else if (ui.quiz.screen === 'result') renderQuizResult();
    else renderQuizIntro();
  }

  quizHost.addEventListener('click', function (event) {
    var option = event.target.closest('[data-quiz-option]');
    if (option && !ui.quiz.feedback) {
      ui.quiz.selected = parseInt(option.getAttribute('data-quiz-option'), 10);
      renderQuiz();
      return;
    }
    var action = event.target.closest('[data-quiz-action]');
    if (!action) return;
    switch (action.getAttribute('data-quiz-action')) {
      case 'start': startQuizRound(); break;
      case 'check': quizAnswer(); break;
      case 'next':
        ui.quiz.feedback = null;
        ui.quiz.selected = null;
        ui.quiz.index++;
        renderQuiz();
        break;
      case 'finish': finishQuizRound(); break;
      case 'reason':
        var reason = action.getAttribute('data-reason');
        var id = ui.quiz.feedback && ui.quiz.feedback.id;
        if (reason && id && !ui.quiz.reasons[id]) {
          ui.quiz.reasons[id] = reason;
          ui.quiz.score += 2;
          renderQuiz();
        }
        break;
      case 'intro':
        resetQuizUi();
        renderQuiz();
        break;
      case 'plan':
        resetQuizUi();
        setTab('train');
        break;
    }
  });

  quizHost.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && event.target && event.target.id === 'quizAnswerInput' && !ui.quiz.feedback) {
      event.preventDefault();
      quizAnswer();
    }
  });

  function setTab(name) {
    ui.tab = name;
    renderGameBar();
    document.querySelectorAll('.tab').forEach(function (tab) {
      var active = tab.getAttribute('data-tab') === name;
      tab.classList.toggle('is-active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    document.querySelectorAll('.panel').forEach(function (panel) {
      var active = panel.id === 'panel-' + name;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
    if (name === 'stats') renderStats();
    if (name === 'errors') renderErrors();
    if (name === 'train') renderTrain();
    if (name === 'quiz') renderQuiz();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () { setTab(tab.getAttribute('data-tab')); });
  });

  document.getElementById('errorFilter').addEventListener('change', function (event) {
    ui.filter = event.target.value;
    renderErrors();
  });

  document.getElementById('practiceErrors').addEventListener('click', function () { startExtra('errors'); });

  var modal = document.getElementById('settingsModal');
  function closeModal() { modal.hidden = true; }
  document.getElementById('openSettings').addEventListener('click', function () { modal.hidden = false; });
  modal.querySelectorAll('[data-close-modal]').forEach(function (el) {
    el.addEventListener('click', closeModal);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !modal.hidden) closeModal();
  });

  document.getElementById('exportProgress').addEventListener('click', function () {
    var blob = new Blob([ENGINE.exportData(state)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'gramotno-progress-' + today + '.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Файл прогресса скачан.');
  });

  document.getElementById('importFile').addEventListener('change', function (event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var imported = ENGINE.validateImport(String(reader.result));
        if (!window.confirm('Заменить текущий прогресс загруженным файлом?')) return;
        state = imported;
        today = ENGINE.todayKey();
        day = ENGINE.ensureDay(state, today);
        resetDayIfStale();
        ui.mode = 'plan';
        ui.extraIndex = null;
        ui.feedback = null;
        resetQuizUi();
        renderQuiz();
        save();
        closeModal();
        setTab('train');
        toast('Прогресс восстановлен.');
      } catch (error) {
        toast('Файл не подошёл: ' + error.message);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  });

  document.getElementById('resetProgress').addEventListener('click', function () {
    if (!window.confirm('Сбросить всю историю и статистику? Это нельзя отменить.')) return;
    if (!window.confirm('Точно сбросить? Сначала скачайте файл прогресса, если он нужен.')) return;
    state = ENGINE.freshState();
    try { localStorage.removeItem(ENGINE.STORAGE_KEY); } catch (error) { /* уже недоступно */ }
    today = ENGINE.todayKey();
    day = ENGINE.ensureDay(state, today);
    resetDayIfStale();
    save();
    ui.mode = 'plan';
    ui.extraIndex = null;
    ui.feedback = null;
    resetQuizUi();
    renderQuiz();
    closeModal();
    setTab('train');
    toast('Прогресс сброшен.');
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && ENGINE.todayKey() !== today) window.location.reload();
  });

  resetDayIfStale();
  renderRules();
  renderTrain();
  renderStats();
  renderErrors();
  renderQuiz();
})();
