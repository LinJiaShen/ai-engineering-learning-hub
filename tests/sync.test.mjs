import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeSync, enqueue, acknowledge, sendBatch, validEndpoint, validToken} from '../js/sync.mjs';

const url = 'https://script.google.com/macros/s/example/exec';
const token = 'a'.repeat(64);
test('legacy migration is idempotent and preserves old records', () => {
  const old = {version:1,reviews:{q:{attempts:2}},path:{},history:[]};
  const migrated = initializeSync(old, () => 'id-1', 1);
  assert.equal(migrated.outbox.length, 1);
  assert.deepEqual(migrated.reviews, old.reviews);
  assert.equal(initializeSync(migrated), migrated);
});
test('ack removes only accepted events, including concurrent additions', () => {
  const state = enqueue({outbox:[{id:'a'}]}, {id:'b'});
  assert.deepEqual(acknowledge(state,['a']).outbox,[{id:'b'}]);
});
test('only Apps Script HTTPS and strong-format token accepted', () => {
  assert.ok(validEndpoint(url)); assert.ok(validToken(token));
  assert.ok(!validEndpoint(url+'?token=x')); assert.ok(!validToken('short'));
});
test('server ack and invalid response', async () => {
  const events = [{id:'a'}];
  assert.deepEqual(await sendBatch(url,token,events,async () =>
      ({ok:true,json:async()=>({ok:true,acked:['a']})})),['a']);
  await assert.rejects(sendBatch(url,token,events,async () =>
      ({ok:true,json:async()=>({ok:true,acked:['other']})})));
  await assert.rejects(sendBatch(url,token,events,async () => {throw Error('offline');}));
});
