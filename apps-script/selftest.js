// Code.gs 자체 점검 (시트 없이 계산만): node apps-script/selftest.js
// 시트에 쓰는 규칙(머리글 찾기, 분반 이어받기, 새 학생 자리, 통과·재시험 칸 값)을 가짜 데이터로 확인한다.
var fs = require('fs'), path = require('path'), assert = require('assert');
eval(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'));

// 머리글: 제목 두 줄 아래 머리글, 분반 칸 있음
var L = layout_([['VOCA 진도표'], [], ['학년', '분반', '교재', '이름', '1', '2', '비고']]);
assert.deepStrictEqual([L.headerRow, L.firstDataRow, L.iGrade, L.iCls, L.iBook, L.iName, L.iNote], [2, 3, 0, 1, 2, 3, 6]);
assert.deepStrictEqual(L.units.map(function (u) { return u.label; }), ['1', '2']);
// 분반 칸 없는 예전 시트
assert.strictEqual(layout_([['학년', '교재', '이름', '1']]).iCls, -1);

// 분반: 병합(빈칸)은 위에서 이어받고, 학년이 새로 시작하면 초기화
var c = '', got = [];
[['중3', 'A반'], ['', ''], ['', 'B반'], ['', ''], ['고1', ''], ['', '']].forEach(function (r) {
  c = clsAt_(L, r, c); got.push(c);
});
assert.deepStrictEqual(got, ['A반', 'A반', 'B반', 'B반', '', '']);

// 새 학생 자리: 같은 학년·분반·교재 끝 → 같은 학년·분반 끝 → 같은 학년 끝 → 학년 순서
var rows = [
  { grade: '중3', cls: 'A반', book: '수능2000' }, { grade: '중3', cls: 'A반', book: '어원편' },
  { grade: '중3', cls: 'B반', book: '수능2000' }, { grade: '고1', cls: '', book: '수능2000' }];
assert.strictEqual(placeIdx_(rows, '중3', 'A반', '수능2000'), 1);
assert.strictEqual(placeIdx_(rows, '중3', 'A반', '새교재'), 2);
assert.strictEqual(placeIdx_(rows, '중3', 'C반', '수능2000'), 3);
assert.strictEqual(placeIdx_(rows, '중2', '', '수능2000'), 0);
assert.strictEqual(placeIdx_(rows, '고2', '', '수능2000'), 4);

// 반이 있는 학년에 분반 빈칸은 막고, 반 없는 학년은 허용
assert.throws(function () { needCls_(rows, '중3', '', null); }, /분반/);
assert.doesNotThrow(function () { needCls_(rows, '고1', '', null); });
assert.doesNotThrow(function () { needCls_(rows, '중3', 'A반', null); });
// 그 학년에서 반이 있는 학생이 자기뿐이면 반을 비워도 됨
assert.doesNotThrow(function () { needCls_([rows[3], rows[0]], '중3', '', rows[0]); });

// 통과·재시험 칸 값 (app.js cellAfterRecord와 같은 결과여야 함)
[[['', true, false], '11/20'],
 [['11/1, 재11/5', true, false], '11/1, 11/20'],
 [['11/1', false, false], '11/1, 재11/20'],
 [['재11/5', false, true], '']].forEach(function (t) {
  assert.strictEqual(cellAfter_(t[0][0], t[0][1], t[0][2], '11/20'), t[1]);
});
// ↶: 마지막 날짜 하나만 지움 (app.js cellAfterUndo와 같음)
assert.strictEqual(cellAfterUndo_('11/1, 11/9'), '11/1');
assert.strictEqual(cellAfterUndo_('11/1'), '');

// 가짜 시트: 값만 기억하고, 서식·병합 호출은 그냥 받아 넘긴다
function fakeSheet(grid) {
  var W = Math.max.apply(null, grid.map(function (r) { return r.length; }));
  grid.forEach(function (r) { while (r.length < W) r.push(''); });
  function at(i) { while (grid.length <= i) grid.push(new Array(W).fill('')); return grid[i]; }
  function range(r, c, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    function cells(f) {
      var out = [];
      for (var i = 0; i < nr; i++) { var line = []; for (var j = 0; j < nc; j++) line.push(f(r - 1 + i, c - 1 + j)); out.push(line); }
      return out;
    }
    var p, impl = {
      getDisplayValues: function () { return cells(function (i, j) { return String(at(i)[j]); }); },
      getDisplayValue: function () { return String(at(r - 1)[c - 1]); },
      getBackgrounds: function () { return cells(function () { return '#ffffff'; }); },
      getFontColors: function () { return cells(function () { return '#000000'; }); },
      setValues: function (v) { v.forEach(function (line, i) { line.forEach(function (x, j) { at(r - 1 + i)[c - 1 + j] = x; }); }); return p; },
      setValue: function (x) { at(r - 1)[c - 1] = x; return p; },
      clearContent: function () { cells(function (i, j) { at(i)[j] = ''; }); return p; }
    };
    p = new Proxy(impl, { get: function (t, k) { return k in t ? t[k] : function () { return p; }; } });
    return p;
  }
  var sh = {
    getDataRange: function () { return range(1, 1, grid.length, W); },
    getRange: range, getLastColumn: function () { return W; }, getMaxRows: function () { return grid.length; },
    insertRowsAfter: function (after, n) { for (var k = 0; k < n; k++) grid.splice(after, 0, new Array(W).fill('')); },
    getConditionalFormatRules: function () { return []; }, getName: function () { return '진도표'; }
  };
  return new Proxy(sh, { get: function (t, k) { return k in t ? t[k] : function () {}; } });
}
var current, chain = new Proxy({}, { get: function () { return function () { return chain; }; } });
var SpreadsheetApp = { getActiveSpreadsheet: function () { return { getSheets: function () { return [current]; } }; }, BorderStyle: {}, newConditionalFormatRule: function () { return chain; } };
var LockService = { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } };

// 학생 추가: 표 바로 아래 메모는 지워지지 않고 아래로 밀린다
var grid = [['학년', '분반', '교재', '이름', '1', '2', '비고'],
  ['중3', 'A반', '수능2000', '가', '11/1', '', ''],
  ['', '', '', '나', '', '', ''],
  ['메모: 보강 금요일', '', '', '', '', '', '']];
current = fakeSheet(grid);
ADMIN_ACTIONS.addStudent({ grade: '중3', cls: 'A반', book: '수능2000', name: '다' });
assert.deepStrictEqual(grid.map(function (r) { return r[3]; }), ['이름', '가', '나', '다', '']);
assert.strictEqual(grid[4][0], '메모: 보강 금요일');
assert.strictEqual(grid[1][4], '11/1'); // 통과 기록 유지
// 삭제해도 메모는 그대로
ADMIN_ACTIONS.deleteStudent({ r: 3, name: '나' });
assert.deepStrictEqual(grid.map(function (r) { return r[3]; }), ['이름', '가', '다', '', '']);
assert.strictEqual(grid[4][0], '메모: 보강 금요일');

console.log('Code.gs selftest: 모두 통과');
