const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProjectReview}=require('../.test-dist/project-review.js');
test('unreviewed project cannot authorize any content',()=>{const r=new ProjectReview();assert.equal(r.matches(''),false);assert.equal(r.matches('{}'),false);});
test('review is exact, including whitespace and changed endpoint',()=>{const r=new ProjectReview();r.approve('{"url":"local"}');assert.equal(r.matches('{"url":"local"}'),true);assert.equal(r.matches('{"url":"remote"}'),false);assert.equal(r.matches('{"url":"local"} '),false);});
test('revocation invalidates prior text even after reverting edits',()=>{const r=new ProjectReview();r.approve('original');r.revoke();assert.equal(r.matches('original'),false);r.approve('updated');assert.equal(r.matches('updated'),true);assert.equal(r.matches('original'),false);});
