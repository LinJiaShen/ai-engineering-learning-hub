import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeSync, enqueue, acknowledge, sendBatch, validEndpoint, validToken, drainOutbox} from '../js/sync.mjs';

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

test('automatic sync drains 68 events in three batches', async () => {
  let events = Array.from({length:68}, (_, i) => ({id:String(i)}));
  const sizes = [];
  await drainOutbox({getEvents:()=>events,canContinue:()=>true,
    send:async batch=>{sizes.push(batch.length);return batch.map(e=>e.id);},
    commit:async ids=>{events=acknowledge({outbox:events},ids).outbox;return true;}});
  assert.deepEqual(sizes,[25,25,18]); assert.equal(events.length,0);
});
test('failed batch preserves unacknowledged events', async () => {
  let events = Array.from({length:30}, (_, i)=>({id:String(i)}));
  let count=0;
  await assert.rejects(drainOutbox({getEvents:()=>events,canContinue:()=>true,
    send:async batch=>{if(++count===2)throw Error('offline');return batch.map(e=>e.id);},
    commit:async ids=>{events=acknowledge({outbox:events},ids).outbox;return true;}}));
  assert.equal(events.length,5);
});
test('pause after send leaves events for safe retry', async () => {
  const events=[{id:'a'}];let active=true;
  await drainOutbox({getEvents:()=>events,canContinue:()=>active,
    send:async()=>{active=false;return ['a'];},commit:async()=>{throw Error('unexpected');}});
  assert.equal(events.length,1);
});
