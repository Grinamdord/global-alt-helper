// Tests for model.js updateNotice: what the dashboard's "new version" banner says.
// Usage: node tests/js/test-update.js
const { updateNotice } = require('../../web/model.js');
let passes = 0, fails = 0;
// WHAT: Prints a failure with what was found. WHY: Same tiny runner as the other test files.
function check(name, cond, detail) { if (cond) passes++; else { fails++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } }

const rel = (latest, dashboard = '0.3.0') => ({ latest, url: 'https://github.com/x/y/releases/tag/v' + latest, dashboard });

check('all current: no banner', updateNotice(rel('0.3.0'), '0.3.0', null) === null);
let n = updateNotice(rel('0.4.0'), '0.3.0', null);
check('addon and dashboard old', n && n.latest === '0.4.0' && n.addon && n.dashboard && n.url.endsWith('v0.4.0'), n);
n = updateNotice(rel('0.4.0', '0.4.0'), '0.3.0', null);
check('only the addon old', n && n.addon && !n.dashboard, n);
n = updateNotice(rel('0.4.0', '0.3.0'), '0.4.0', null);
check('only the dashboard old', n && !n.addon && n.dashboard, n);
n = updateNotice({ latest: null, dashboard: '0.3.0' }, '0.3.0', '0.3.1');
check('offline: in-game hint still shows, no link', n && n.latest === '0.3.1' && n.addon && n.url === null, n);
n = updateNotice(rel('0.4.0'), '0.3.0', '0.5.0');
check('newest of online and in-game wins', n && n.latest === '0.5.0' && n.url === null, n);
check('numeric compare (0.10.0 > 0.9.0)', updateNotice(rel('0.10.0', '0.10.0'), '0.9.0', null).addon === true);
check('nothing known: no banner', updateNotice(null, '0.3.0', null) === null && updateNotice({ latest: 'junk' }, '0.3.0', 'x') === null);
check('no saved addon version: only the dashboard is judged', (() => { const r = updateNotice(rel('0.4.0'), null, null); return r && !r.addon && r.dashboard; })());
n = updateNotice({ ...rel('0.4.0', '0.3.0'), installed: '0.4.0' }, '0.4.0', null);
check('files updated under a running dashboard: restart', n && n.dashboard && n.restart === true, n);
n = updateNotice({ ...rel('0.4.0', '0.2.0'), installed: '0.3.0' }, '0.4.0', null);
check('files on disk still too old: update, not restart', n && n.dashboard && n.restart === false, n);
n = updateNotice(rel('0.4.0', '0.3.0'), '0.4.0', null);
check('installed version unknown: update, not restart', n && n.dashboard && n.restart === false, n);
check('restarted: no banner', updateNotice({ ...rel('0.4.0', '0.4.0'), installed: '0.4.0' }, '0.4.0', null) === null);

console.log(`${passes} passed, ${fails} failed`);
