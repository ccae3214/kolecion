import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { syncTrainingStatuses } from '../src/lib/hr-training-auto-sync.js';

function fixture(evidence, state) {
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push([sql, params]);
    if (sql.includes('FROM hr_workers WHERE')) return {rows:[{id:1}]};
    if (sql.includes('AS certificate_approved')) return {rows:evidence ? [evidence] : []};
    if (sql.includes('SELECT training_status')) return {rows:[{training_status:state}]};
    return {rows:[]};
  }, release() {} };
  return { calls, db:{query:async () => ({rows:[{worker_id:1}]}),connect:async () => client} };
}

test('training roster no longer writes workflow status from GET; startup wires job', async () => {
  const route = await readFile(new URL('../src/app/api/hr/route.js',import.meta.url),'utf8');
  const startup = await readFile(new URL('../src/instrumentation-node.js',import.meta.url),'utf8');
  assert.doesNotMatch(route.slice(route.indexOf('export async function GET'), route.indexOf('// All record/member updates')),/syncTrainingStatuses/);
  assert.match(startup,/startTrainingStatusJob\(\)/);
});

test('background training job locks, projects forward once and retains closed-case history', async () => {
  const { calls, db } = fixture({enrolled_classes:[{end:'2026-11-30'}]},'in_progress');
  await syncTrainingStatuses({db,today:'2026-12-01',refresh:async (_, id, options)=>{ assert.equal(id,1); assert.deepEqual(options,{openOnly:true}); }});
  assert.ok(calls.some(([sql])=>sql.includes('WHERE id=$1 FOR UPDATE')));
  const health = calls.filter(([sql])=>sql.startsWith('UPDATE hr_worker_health_training'));
  assert.equal(health.length,1);
  assert.deepEqual(health[0][1],[1,'completed']);
  assert.ok(calls.some(([sql])=>sql.includes("c.status<>'closed'")));
  assert.ok(!calls.some(([sql])=>sql.startsWith('UPDATE hr_cases SET training_status')));
  assert.equal(calls.at(-1)[0],'COMMIT');
});

test('unapproved documents or manual status ahead of evidence never advance', async () => {
  for (const [evidence, state] of [[null,'not_scheduled'],[{enrolled_classes:[{end:'2026-12-05'}]},'completed']]) {
    const {calls, db}=fixture(evidence,state);
    await syncTrainingStatuses({db,today:'2026-12-01',refresh:async ()=>assert.fail('should not refresh')});
    assert.ok(!calls.some(([sql])=>sql.startsWith('UPDATE')));
    assert.equal(calls.at(-1)[0],'ROLLBACK');
  }
});
