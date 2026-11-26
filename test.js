/* Локальные проверки банка заданий и логики. Запуск: node test.js */
'use strict';

var assert = require('node:assert/strict');
var DATA = require('./questions.js');
var E = require('./engine.js');

var checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks++;
}

/* 1. Банк заданий */
var ids = {};
var counts = {};
var usedSubtopics = {};
DATA.QUESTIONS.forEach(function (q) {
  ok(!ids[q.id], 'повторный id: ' + q.id);
  ids[q.id] = true;
  ok(DATA.TOPICS.indexOf(q.topic) !== -1, 'неизвестная тема: ' + q.id);
  ok(q.subtopic && q.type && q.prompt && q.explanation, 'неполное задание: ' + q.id);
  ok(DATA.RULES[q.subtopic], 'нет правила для темы: ' + q.subtopic + ' (' + q.id + ')');
  usedSubtopics[q.subtopic] = true;
  counts[q.topic] = (counts[q.topic] || 0) + 1;
  if (q.type === 'choice') {
    ok(Array.isArray(q.options) && q.options.length >= 3, 'мало вариантов: ' + q.id);
    ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, 'плохой ответ: ' + q.id);
  } else if (q.type === 'input') {
    var accepted = Array.isArray(q.answer) ? q.answer : [q.answer];
    ok(accepted.length && accepted.every(function (a) { return typeof a === 'string' && a.trim(); }), 'плохой текстовый ответ: ' + q.id);
  } else {
    assert.fail('неизвестный тип задания: ' + q.id);
  }
});
ok(DATA.QUESTIONS.length >= 60, 'слишком маленький банк заданий');
DATA.TOPICS.forEach(function (t) { ok(counts[t] >= 15, 'мало заданий по теме ' + t); });

/* 2. Проверка ответов */
var byId = {};
DATA.QUESTIONS.forEach(function (q) { byId[q.id] = q; });
ok(E.checkAnswer(byId.o01, '0').correct, 'верный ответ-option не принят');
ok(!E.checkAnswer(byId.o01, '1').correct, 'неверный answer-option принят');
ok(E.checkAnswer(byId.o12, 'идёшь').correct, 'ё/е не нормализуется');
ok(E.checkAnswer(byId.o12, 'идешь').correct, 'вариант без ё не принят');
ok(E.checkAnswer(byId.p11, 'И сады, и огороды были в цвету.').correct, 'точка в конце не принята');
ok(!E.checkAnswer(byId.p11, 'И сады и огороды были в цвету').correct, 'пропущенная запятая принята');

/* 3. Подбор заданий */
var state = E.freshState();
var plan = E.selectQuestions(DATA.QUESTIONS, state.questionStats, { count: 5, date: '2026-11-26' });
ok(plan.length === 5, 'не 5 заданий в плане');
ok(new Set(plan).size === 5, 'повторы в плане');
DATA.TOPICS.forEach(function (t) {
  ok(plan.some(function (id) { return byId[id].topic === t; }), 'в плане нет темы ' + t);
});
ok(JSON.stringify(plan) === JSON.stringify(E.selectQuestions(DATA.QUESTIONS, state.questionStats, { count: 5, date: '2026-11-26' })),
  'подбор не детерминирован');
var excluded = E.selectQuestions(DATA.QUESTIONS, state.questionStats, { count: 5, date: '2026-11-26', exclude: plan });
ok(excluded.every(function (id) { return plan.indexOf(id) === -1; }), 'исключённые задания попали в выборку');

/* 4. Адаптивность: слабая тема встречается чаще */
var weakState = E.freshState();
DATA.QUESTIONS.forEach(function (q) {
  weakState.questionStats[q.id] = {
    correct: q.topic === 'Стилистика' ? 0 : 4,
    wrong: q.topic === 'Стилистика' ? 5 : 0,
    lastSeen: '2026-11-25',
    wrongStreak: q.topic === 'Стилистика' ? 5 : 0
  };
});
var weakCount = 0;
for (var i = 0; i < 40; i++) {
  var set = E.selectQuestions(DATA.QUESTIONS, weakState.questionStats, {
    count: 5, date: E.shiftDate('2026-11-26', -i)
  });
  weakCount += set.filter(function (id) { return byId[id].topic === 'Стилистика'; }).length;
}
ok(weakCount > 40, 'слабая тема не получает больший вес: ' + weakCount);

/* 5. Адаптивность: повтор ошибок */
var errorState = E.freshState();
var wrongQ = DATA.QUESTIONS[10];
errorState.questionStats[wrongQ.id] = { correct: 0, wrong: 2, lastSeen: '2026-11-25', wrongStreak: 2 };
var retry = E.selectQuestions(DATA.QUESTIONS, errorState.questionStats, {
  count: 5, date: '2026-11-26', onlyWrong: true
});
ok(retry.indexOf(wrongQ.id) !== -1, 'задание с ошибкой не попало в повтор');
ok(retry.every(function (id) { return errorState.questionStats[id] && errorState.questionStats[id].wrong > 0; }),
  'в повтор попали задания без ошибок');

/* 6. Дни, серия и статистика */
var sim = E.freshState();
['2026-11-24', '2026-11-25', '2026-11-26'].forEach(function (date) {
  var idsForDay = E.selectQuestions(DATA.QUESTIONS, sim.questionStats, { count: 5, date: date });
  var day = E.ensureDay(sim, date);
  day.plan = idsForDay;
  idsForDay.forEach(function (id) {
    E.recordAnswer(sim, byId[id], true, 'verified', date, 'plan');
  });
});
ok(E.isDayComplete(sim.days['2026-11-26']), 'день не отмечен завершённым');
var stats = E.computeStats(sim, DATA.QUESTIONS, '2026-11-26');
ok(stats.daysCompleted === 3, 'неверное число дней: ' + stats.daysCompleted);
ok(stats.streak === 3, 'неверная серия: ' + stats.streak);
ok(stats.total === 15 && stats.correct === 15, 'неверные totals');
ok(stats.accuracy === 100, 'неверная точность');
ok(stats.history.length === 3, 'неверная история');

var extra = sim.days['2026-11-26'].extras;
extra.push({ mode: 'more', ids: ['o01'], results: [] });
E.recordAnswer(sim, byId.o01, false, '0', '2026-11-26', 'more', extra[0].results);
var withError = E.computeStats(sim, DATA.QUESTIONS, '2026-11-26');
ok(withError.errors.length === 1, 'ошибка из доп. заданий не учтена');
ok(withError.weakSubtopics.length === 1, 'слабая тема не найдена');
ok(withError.accuracy < 100, 'точность не упала после ошибки');

/* 7. Общий игровой слой */
var game = E.gameSummary(sim, DATA.QUESTIONS, '2026-11-26');
ok(game.planXP === 150, 'неверный XP плана: ' + game.planXP);
ok(game.level === 2 && game.progress === 50, 'неверный общий уровень');
ok(game.streak === 3 && game.dailyGoal === 5, 'неверная серия/цель');
var quizState = E.freshState();
E.finishQuizRound(quizState, { score: 120, results: [], reasons: {}, bestCombo: 4 });
var quizGame = E.gameSummary(quizState, DATA.QUESTIONS, '2026-11-26');
ok(quizGame.quizXP === 120 && quizGame.totalXP === 120 && quizGame.level === 2, 'XP викторины не учтён');

/* 8. Экспорт/импорт и битые данные */
var restored = E.validateImport(E.exportData(sim));
ok(restored.days['2026-11-26'].plan.length === 5, 'импорт потерял план дня');
ok(E.loadState('{битые данные').days && Object.keys(E.loadState('{битые данные').days).length === 0,
  'битые данные не заменены чистым состоянием');

console.log('Проверено ' + checks + ' утверждений. ВСЁ РАБОТАЕТ');
