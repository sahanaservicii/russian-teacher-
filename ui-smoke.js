/* Минимальная проверка интерфейса без браузера. Запуск: node ui-smoke.js */
'use strict';

var fs = require('node:fs');
var vm = require('node:vm');
var assert = require('node:assert/strict');
var path = require('node:path');

function El(id) {
  this.id = id || '';
  this._html = '';
  this.style = {};
  this.textContent = '';
  this.hidden = false;
  this.attrs = {};
  this.files = [];
  this.listeners = {};
  this.value = '';
  var classes = new Set();
  this.classList = {
    add: function (c) { classes.add(c); },
    remove: function (c) { classes.delete(c); },
    toggle: function (c, on) { if (on) classes.add(c); else classes.delete(c); },
    contains: function (c) { return classes.has(c); }
  };
}
El.prototype = {
  get innerHTML() { return this._html; },
  set innerHTML(v) { this._html = String(v); },
  addEventListener: function (type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); },
  querySelectorAll: function () { return []; },
  setAttribute: function (k, v) { this.attrs[k] = v; },
  removeAttribute: function (k) { delete this.attrs[k]; },
  getAttribute: function (k) { return this.attrs[k]; },
  closest: function () { return null; },
  click: function () {}
};

var tabs = ['train', 'quiz', 'stats', 'errors', 'rules'].map(function (name) {
  var el = new El('tab-' + name);
  el.setAttribute('data-tab', name);
  return el;
});
var panels = ['train', 'quiz', 'stats', 'errors', 'rules'].map(function (name) { return new El('panel-' + name); });
var elements = new Map();
var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
var match;
var idPattern = /id="([^"]+)"/g;
while ((match = idPattern.exec(html))) elements.set(match[1], new El(match[1]));

function element(id) {
  if (!elements.has(id)) elements.set(id, new El(id));
  return elements.get(id);
}

var documentStub = {
  getElementById: element,
  querySelectorAll: function (selector) {
    if (selector === '.tab') return tabs;
    if (selector === '.panel') return panels;
    return [];
  },
  addEventListener: function () {},
  createElement: function (tag) { return new El(tag); },
  body: new El('body'),
  hidden: false
};

var store = {};
var context = {
  console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
  Date: Date, JSON: JSON, Math: Math, Set: Set, Map: Map,
  Blob: function () {}, URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} },
  FileReader: function () {}, document: documentStub,
  localStorage: {
    getItem: function (key) { return store[key] || null; },
    setItem: function (key, value) { store[key] = value; },
    removeItem: function (key) { delete store[key]; }
  },
  confirm: function () { return false; },
  scrollTo: function () {}
};
context.window = context;
vm.createContext(context);
['questions.js', 'engine.js', 'app.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context, { filename: file });
});

var host = element('questionHost');
var quizHost = element('quizContent');
function fire(action, option) {
  var target = {
    closest: function (selector) {
      if (selector === '[data-option]' && option !== undefined) return { getAttribute: function () { return String(option); } };
      if (selector === '[data-action]' && action) return { getAttribute: function () { return action; } };
      return null;
    }
  };
  (host.listeners.click || []).forEach(function (fn) { fn({ target: target }); });
}

function fireQuiz(action, option, reason) {
  var target = {
    closest: function (selector) {
      if (selector === '[data-quiz-option]' && option !== undefined) return { getAttribute: function () { return String(option); } };
      if (selector === '[data-quiz-action]' && action) {
        return { getAttribute: function (key) { return key === 'data-reason' ? reason : action; } };
      }
      return null;
    }
  };
  (quizHost.listeners.click || []).forEach(function (fn) { fn({ target: target }); });
}

function currentQuestion(markup) {
  var text = markup || host.innerHTML;
  return context.RU_DATA.QUESTIONS.find(function (q) {
    return text.indexOf(q.prompt.replace(/&/g, '&amp;').replace(/"/g, '&quot;')) !== -1;
  });
}

function answerOne(wrong) {
  var question = currentQuestion();
  assert.ok(question, 'не удалось найти текущее задание');
  var given;
  if (question.type === 'choice') {
    var option = wrong ? (question.answer + 1) % question.options.length : question.answer;
    given = question.options[option];
    fire(null, option);
  } else {
    given = wrong ? 'заведомо неверно' : question.answer[0];
    element('answerInput').value = given;
  }
  fire('check');
  fire('next');
  return given;
}

assert.ok(host.innerHTML.indexOf('ЗАДАНИЕ 1 ИЗ 5') !== -1, 'первое задание не показано');
var wrongGiven = answerOne(true);
for (var i = 0; i < 4; i++) answerOne(false);

assert.ok(host.innerHTML.indexOf('План дня выполнен') !== -1, 'план дня не завершён');
assert.equal(element('dayCounter').textContent, '5 / 5');
assert.equal(element('dayProgress').style.width, '100%');
assert.equal(String(element('errorBadge').textContent), '1', 'ошибка не попала в счётчик');
assert.ok(element('errorList').innerHTML.indexOf(wrongGiven) !== -1, 'ошибка не показана в разборе');

fire('errors');
assert.ok(/Повтор ошибок|Дополнительная практика/.test(host.innerHTML), 'повтор ошибок не запустился');
for (var j = 0; j < 6 && host.innerHTML.indexOf('завершён') === -1; j++) answerOne(false);
assert.ok(host.innerHTML.indexOf('завершён') !== -1, 'повтор ошибок не завершён');

tabs[2].listeners.click[0]();
assert.ok(Number(element('kpiAnswers').textContent) >= 6, 'статистика не обновилась');
assert.ok((element('chart').innerHTML.match(/bar-col/g) || []).length === 14, 'график не построен');

/* Викторина: два раунда, ошибка с причиной и повышение уровня */
tabs[1].listeners.click[0]();
assert.ok(quizHost.innerHTML.indexOf('Готовы сыграть?') !== -1, 'стартовый экран викторины не показан');

function playQuizRound(wrongFirst) {
  fireQuiz('start');
  assert.ok(quizHost.innerHTML.indexOf('ВОПРОС 1') !== -1, 'раунд не начался');
  for (var i = 0; i < context.RU_ENGINE.QUIZ_ROUND_SIZE; i++) {
    var question = currentQuestion(quizHost.innerHTML);
    assert.ok(question, 'не найден вопрос викторины');
    var wrong = wrongFirst && i === 0;
    if (question.type === 'choice') {
      fireQuiz(null, wrong ? (question.answer + 1) % question.options.length : question.answer);
    } else {
      element('quizAnswerInput').value = wrong ? 'заведомо неверно' : question.answer[0];
    }
    fireQuiz('check');
    if (wrong) fireQuiz('reason', undefined, 'Торопился');
    fireQuiz('next');
  }
  assert.ok(/Раунд пройден|Новый личный рекорд/.test(quizHost.innerHTML), 'результат раунда не показан');
}

playQuizRound(true);
assert.equal(String(element('quizLevelBadge').textContent), '1', 'уровень после первого раунда неверен');
var saved = JSON.parse(store[context.RU_ENGINE.STORAGE_KEY]);
assert.equal(saved.quiz.rounds.length, 1, 'раунд не сохранён');
assert.equal(saved.quiz.attempts.length, context.RU_ENGINE.QUIZ_ROUND_SIZE, 'попытки не сохранены');
assert.ok(saved.quiz.attempts.some(function (a) { return a.reason === 'Торопился'; }), 'причина ошибки не сохранена');

playQuizRound(false);
assert.equal(String(element('quizLevelBadge').textContent), '2', 'уровень не повысился после двух раундов');
assert.ok(quizHost.innerHTML.indexOf('Уровень 2') !== -1, 'титул уровня не показан');
tabs[2].listeners.click[0]();
assert.ok(Number(element('kpiAnswers').textContent) >= 6, 'викторина изменила статистику плана');

console.log('UI SMOKE OK: план, разбор ошибок, повтор, викторина и статистика работают');
