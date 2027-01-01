import test from 'node:test';
import assert from 'node:assert/strict';
import { dutyState, decideDuty, recordDuty, authorizeClaim, grantFingerprint } from '../dispatch/duty.mjs';
import { authState, validateMutation } from '../dispatch/dispatch.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';

const time='2026-12-29T00:10:00Z';
const grant={seat:'CLAUDE',approvedBy:'NOVA',approval:'12345678',activates:'2026-12-29T00:00:00Z',expires:'2027-01-05T00:00:00Z',
  kinds:['ack-smoke','storefront-compliance'],dailyTasks:4,revoked:false};
const inbox={number:10,title:'[RN-INBOX] CLAUDE'};
const p={eventId:'D-20261229-001',seat:'CLAUDE',kind:'storefront-compliance',taskId:'RN-SELECT-SAFETY-001',
  productId:'RS-0101',refComment:'8142231898',now:time,grant,ledger:{entries:[]},stop:{stop:false},ownerAway:true,
  rate:{resources:{core:{remaining:200}}},routineVerified:true,inbox};
const ready=prepareDutyDispatch(p);
const c={id:8123,user:{login:'ZHENJIFRUIT'},created_at:time,updated_at:time,body:ready.body};
const opts={now:time,seat:'CLAUDE',session:'cse_actualA'};
test('new scoped task syntax and generator agree with actual duty parser',()=>{
  assert.equal(ready.ok,true,JSON.stringify(ready));
  assert.match(ready.body,/^【NOVA｜DISPATCH｜/);
  const got=decideDuty(p.ledger,c,inbox,opts,grant);
  assert.equal(got.ok,true,JSON.stringify(got));
  assert.equal(got.productId,'RS-0101');
  assert.equal(got.refComment,'8142231898');
});
test('authority and scope fail closed (CLAUDE, MAYA isolated)',()=>{
  for(const g of [{...grant,approval:['12345678']},{...grant,kinds:['deploy']},{...grant,dailyTasks:21},{...grant,revoked:true},
    {...grant,seat:'MAYA'}]) assert.equal(dutyState(g,'CLAUDE',time).open,false);
  assert.equal(dutyState(grant,'MAYA',time).open,false);
  assert.equal(authState({seat:'CLAUDE',now:time,stop:{stop:true},grantRead:{state:'present',grant},win:null}).reason,'STOP');
  for(const bad of [ready.body.replace('DISPATCH','URGENT EXECUTION'),
    ready.body.replace('storefront-compliance','deploy'),ready.body.replace('target: RN-SELECT','target: OTHER'),
    ready.body.replace('operation: suspend-product','operation: deploy'),ready.body.replace('product: RS-0101','product: *'),
    ready.body+'\nextra: arbitrary shell',ready.body.replace('ref-comment: 8142231898','ref-comment: x')]) {
    assert.equal(decideDuty(p.ledger,{...c,body:bad},inbox,opts,grant).ok,false,bad);
  }
  const bad={...c,body:ready.body.replace('operation: suspend-product','operation: deploy')};
  assert.equal(recordDuty(p.ledger,bad,inbox,'rejected',opts,grant).ledger.entries[0].note,'INVALID_COMPLIANCE_SCOPE');
});
test('preflight refuses when any verified prerequisite is absent',()=>{
  for(const f of [{ownerAway:false},{stop:{stop:true}},{stop:undefined},{routineVerified:false},{rate:null},{ledger:{}},
    {grant:{...grant,revoked:true}},{now:'2027-01-05T00:00:00Z'},{inbox:{number:11,title:inbox.title}},
    {productId:'RS-0101\noperation: deploy'},{eventId:'D-20261229-001\nunsafe'}])
    assert.equal(prepareDutyDispatch({...p,...f}).ok,false,JSON.stringify(f));
});
test('CLAUDE claim guards bind grant/seat/kind, close and time; duplicate event refused',()=>{
  const result=recordDuty(p.ledger,c,inbox,'claimed',opts,grant);
  assert.equal(result.ok,true);
  const ledger=result.ledger;
  assert.equal(ledger.entries[0].operation,'suspend-product');
  assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',time,grant,opts.session).ok,true);
  const newer={...grant,approval:'12345679'};
  assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',time,newer,opts.session).reason,'CLAIM_GRANT_CHANGED');
  assert.equal(recordDuty(ledger,c,inbox,'done',opts,newer).reason,'CLAIM_GRANT_CHANGED');
  assert.equal(authorizeClaim(ledger,c.id,'CLAUDE','2026-12-29T01:05:00Z',grant,opts.session).reason,'TASK_TIME_LIMIT');
  assert.equal(authorizeClaim(ledger,1,'CLAUDE',time,grant,opts.session).reason,'NO_CLAIM');
  assert.equal(prepareDutyDispatch({...p,ledger}).reason,'DUPLICATE');
  const rejected=recordDuty(ledger,c,inbox,'done',opts,grant);
  assert.equal(rejected.ok,true);
  assert.equal(authorizeClaim(rejected.ledger,c.id,'CLAUDE',time,grant,opts.session).reason,'CLAIM_CLOSED');
});

test('P2: same approval but changed grant time, types, cap or expiry cannot inherit a claim', () => {
  const claimResult = recordDuty(p.ledger,c,inbox,'claimed',opts,grant);
  const ledger = claimResult.ledger;
  const now='2026-12-29T00:20:00Z';
  assert.equal(ledger.entries[0].grantFingerprint,grantFingerprint(grant));
  const changes=[
    {...grant,activates:'2026-12-29T00:15:00Z'},
    {...grant,expires:'2027-01-04T00:00:00Z'},
    {...grant,kinds:['storefront-compliance']},
    {...grant,dailyTasks:3}
  ];
  for (const changed of changes) {
    assert.equal(dutyState(changed,'CLAUDE',now).open,true);
    assert.notEqual(grantFingerprint(changed),grantFingerprint(grant));
    assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',now,changed,opts.session).reason,'CLAIM_GRANT_CHANGED');
    for(const action of ['done','failed']) assert.equal(recordDuty(ledger,c,inbox,action,{...opts,now},changed).reason,'CLAIM_GRANT_CHANGED');
    assert.equal(validateMutation(claimResult,{ok:true,mode:'duty',grant:changed}).reason,'CLAIM_GRANT_CHANGED');
  }
  assert.equal(validateMutation(claimResult,{ok:true,mode:'duty',grant}).ok,true);
  assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',now,{...grant,revoked:true},opts.session).reason,'DUTY_REVOKED');
  const legacy={entries:ledger.entries.map(({grantFingerprint,...e})=>e)};
  assert.equal(authorizeClaim(legacy,c.id,'CLAUDE',now,grant,opts.session).reason,'CLAIM_GRANT_CHANGED');
});
test('P2: only claim holder session may work and close, unknown and absent identities fail closed', () => {
  const ledger=recordDuty(p.ledger,c,inbox,'claimed',opts,grant).ledger;
  assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',time,grant,opts.session).ok,true);
  for (const session of ['cse_otherB','unknown','',undefined,'a b']) {
    assert.equal(authorizeClaim(ledger,c.id,'CLAUDE',time,grant,session).reason,'CLAIM_SESSION_MISMATCH');
    for(const action of ['done','failed']) assert.equal(recordDuty(ledger,c,inbox,action,{...opts,session},grant).ok,false);
  }
  for(const session of ['unknown','',undefined]) assert.equal(recordDuty(p.ledger,c,inbox,'claimed',{...opts,session},grant).reason,'SESSION_REQUIRED');
  assert.equal(recordDuty(ledger,c,inbox,'done',opts,grant).ok,true);
});
test('P2: claims dated before current grant activation cannot be worked or closed', () => {
  const ledger=recordDuty(p.ledger,c,inbox,'claimed',opts,grant).ledger;
  const bad={entries:[{...ledger.entries[0],at:'2026-12-28T23:59:59Z'}]};
  assert.equal(authorizeClaim(bad,c.id,'CLAUDE',time,grant,opts.session).reason,'CLAIM_GRANT_CHANGED');
  assert.equal(recordDuty(bad,c,inbox,'done',opts,grant).reason,'CLAIM_GRANT_CHANGED');
});
