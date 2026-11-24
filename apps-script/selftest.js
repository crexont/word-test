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

console.log('Code.gs selftest: 모두 통과');
