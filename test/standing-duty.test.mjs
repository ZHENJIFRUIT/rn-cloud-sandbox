import test from 'node:test';
import assert from 'node:assert/strict';
import { dutyState, decideDuty, recordDuty, authorizeClaim, authorizeOutreachHandoff, grantFingerprint } from '../dispatch/duty.mjs';
import { authState, validateMutation } from '../dispatch/dispatch.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';
import { STANDING_APPROVAL, SOCIAL_KIND } from '../dispatch/standing-duty.mjs';
import { OUTREACH_APPROVAL, OUTREACH_KIND, outreachTaskId } from '../dispatch/merchant-outreach.mjs';
const now='2027-05-01T00:00:00Z', session='test_standing_session';
const grant={seat:'MAYA',approvedBy:'NOVA',approval:STANDING_APPROVAL,activates:'2027-01-01T05:00:00Z',expires:null,mode:'standing',generation:'a'.repeat(32),kinds:[OUTREACH_KIND,SOCIAL_KIND],dailyTasks:4,revoked:false};
const inbox={number:11,title:'[RN-INBOX] MAYA'};
const empty={entries:[]};
const preflight={eventId:'D-20270501-001',seat:'MAYA',kind:SOCIAL_KIND,taskId:'RN-SELECT-SOCIAL-001',channel:'facebook',refComment:STANDING_APPROVAL,now,grant,ledger:empty,stop:{stop:false},ownerAway:true,rate:{resources:{core:{remaining:300}}},routineVerified:true,inbox};
const opts={seat:'MAYA',now,session};
function dispatch(p=preflight){const q=prepareDutyDispatch(p);assert.equal(q.ok,true,JSON.stringify(q));return {id:1234,user:{login:'ZHENJIFRUIT'},created_at:now,updated_at:now,body:q.body};}
test('standing grant survives seven days; exact authority, limited kinds, generation, and schema only',()=>{
  assert.equal(dutyState(grant,'MAYA',now).open,true);
  assert.equal(dutyState(grant,'MAYA','2027-01-01T04:59:59Z').reason,'DUTY_NOT_ACTIVE');
  for(const g of [{...grant,approval:OUTREACH_APPROVAL},{...grant,approval:'9999999999'},{...grant,mode:'other'},{...grant,kinds:['marketing-plan']},{...grant,kinds:['send-email']},{...grant,kinds:['social-publish']},{...grant,generation:''},{...grant,generation:1},{...grant,expires:'2027-06-01T00:00:00Z'},{...grant,dailyTasks:5},{...grant,extra:true},{...grant,revoked:true}]) assert.equal(dutyState(g,'MAYA',now).open,false,JSON.stringify(g));
  assert.equal(dutyState(grant,'CLAUDE',now).open,false);
  const {mode,generation,...legacy}=grant;
  assert.equal(dutyState(legacy,'MAYA',now).open,false);
});
test('MAYA missing/unreadable/revoked grant or STOP cannot fall back to prior window',()=>{
  const base={seat:'MAYA',now,stop:{stop:false},win:{approvedBy:'NOVA',opens:now,closes:'2027-05-01T02:00:00Z',allow:{MAYA:['D-20270501-001']},order:['D-20270501-001']}};
  assert.equal(authState({...base,grantRead:{state:'absent'}}).reason,'NO_DUTY');
  assert.equal(authState({...base,grantRead:{state:'present',grant:'BAD'}}).reason,'BAD_DUTY');
  assert.equal(authState({...base,grantRead:{state:'present',grant:{...grant,revoked:true}}}).reason,'DUTY_REVOKED');
  assert.equal(authState({...base,grantRead:{state:'present',grant},stop:{stop:true}}).reason,'STOP');
});
test('only original Facebook drafts, exact six-line scope, no fake account or direct post',()=>{
  const c=dispatch();
  assert.equal(decideDuty(empty,c,inbox,opts,grant).channel,'facebook');
  for(const args of [{ownerAway:false},{routineVerified:false},{channel:'instagram'},{kind:'social-publish'},{refComment:OUTREACH_APPROVAL},{productId:'RS-0001'},{stop:{stop:true}},{grant:{...grant,kinds:[OUTREACH_KIND]}}])assert.equal(prepareDutyDispatch({...preflight,...args}).ok,false,JSON.stringify(args));
  for(const body of [c.body+'\nurl: https://example.test',c.body.replace('channel: facebook','channel: instagram'),c.body.replace('prepare-original-social-post','publish'),c.body.replace(STANDING_APPROVAL,OUTREACH_APPROVAL),c.body.replace('RN-SELECT','RN-OTHER'),c.body+'\n> bypass']) assert.equal(decideDuty(empty,{...c,body},inbox,opts,grant).ok,false,body);
});
test('standing claim retains generation and real session through drafts; changes, revocation and timeout deny action',()=>{
  const c=dispatch(), claim=recordDuty(empty,c,inbox,'claimed',opts,grant);
  assert.equal(claim.ok,true);assert.equal(claim.ledger.entries[0].channel,'facebook');
  assert.equal(authorizeClaim(claim.ledger,c.id,'MAYA',now,grant,session).channel,'facebook');
  assert.equal(authorizeClaim(claim.ledger,c.id,'MAYA',now,grant,'wrong_session').reason,'CLAIM_SESSION_MISMATCH');
  for(const g of [{...grant,generation:'b'.repeat(32)},{...grant,dailyTasks:3},{...grant,kinds:[SOCIAL_KIND]},{...grant,revoked:true}]){
    assert.notEqual(authorizeClaim(claim.ledger,c.id,'MAYA',now,g,session).ok,true);
    assert.notEqual(recordDuty(claim.ledger,c,inbox,'done',opts,g).ok,true);
    assert.notEqual(grantFingerprint(grant),grantFingerprint(g));
    assert.equal(validateMutation(claim,{ok:true,mode:'duty',grant:g}).ok,false);
  }
  assert.equal(authorizeClaim(claim.ledger,c.id,'MAYA','2027-05-01T01:00:00Z',grant,session).reason,'TASK_TIME_LIMIT');
});
test('existing 14-SKU rights approval survives migration, exact handoff and no expansion',()=>{
  const p={...preflight,kind:OUTREACH_KIND,taskId:outreachTaskId('RS-0001'),productId:'RS-0001',refComment:OUTREACH_APPROVAL,channel:undefined};
  const c=dispatch(p);
  const claim=recordDuty(empty,c,inbox,'claimed',opts,grant);assert.equal(claim.ok,true);
  assert.equal(authorizeOutreachHandoff(claim.ledger,p.eventId,now,grant).ok,false);
  const done=recordDuty(claim.ledger,c,inbox,'done',{...opts,note:'maya/'+p.eventId},grant);
  assert.equal(done.ok,true);
  assert.equal(authorizeOutreachHandoff(done.ledger,p.eventId,now,grant).productId,'RS-0001');
  assert.equal(authorizeOutreachHandoff(done.ledger,p.eventId,now,{...grant,generation:'b'.repeat(32)}).ok,false);
  assert.equal(prepareDutyDispatch({...p,productId:'RS-0101',taskId:'RN-SELECT-0101-IMAGE-001'}).ok,false);
});
test('standing duty still applies quota, task dedupe and one active claim',()=>{
  const c=dispatch(), claim=recordDuty(empty,c,inbox,'claimed',opts,grant);
  const c2={...c,id:1235,body:c.body.replace('D-20270501-001','D-20270501-002').replaceAll('SOCIAL-001','SOCIAL-002')};
  assert.equal(decideDuty(claim.ledger,c2,inbox,opts,grant).reason,'SEAT_BUSY');
  assert.equal(decideDuty(claim.ledger,c,inbox,opts,grant).reason,'DUPLICATE');
  assert.equal(prepareDutyDispatch({...preflight,rate:{resources:{core:{remaining:0}}}}).reason,'QUOTA_UNKNOWN_OR_LOW');
});
