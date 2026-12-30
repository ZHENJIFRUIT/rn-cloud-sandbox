import test from 'node:test';
import assert from 'node:assert/strict';
import { decideDuty, dutyState, recordDuty, authorizeClaim, authorizeOutreachHandoff, grantFingerprint } from '../dispatch/duty.mjs';
import { prepareDutyDispatch } from '../dispatch/prepare.mjs';
import { OUTREACH_APPROVAL, OUTREACH_SKUS, outreachTaskId, checkOutreachReceipt, canReserveOutreach } from '../dispatch/merchant-outreach.mjs';
const now='2026-12-30T10:00:00Z';
const grant={seat:'MAYA',approvedBy:'NOVA',approval:OUTREACH_APPROVAL,activates:'2026-12-30T09:00:00Z',expires:'2027-01-06T09:00:00Z',kinds:['merchant-outreach'],dailyTasks:4,revoked:false};
const inbox={number:11,title:'[RN-INBOX] MAYA'};
const p={eventId:'D-20261230-021',seat:'MAYA',kind:'merchant-outreach',taskId:outreachTaskId('RS-0105'),productId:'RS-0105',refComment:OUTREACH_APPROVAL,now,grant,ledger:{entries:[]},stop:{stop:false},ownerAway:true,rate:{resources:{core:{remaining:300}}},routineVerified:true,inbox};
const ready=prepareDutyDispatch(p);
const c={id:12345678,user:{login:'ZHENJIFRUIT'},created_at:now,updated_at:now,body:ready.body};
const opts={now,seat:'MAYA',session:'synthetic_test_session'};
test('exact approved SKU can prepare, claim and bind to real-session contract (synthetic test only)',()=>{
  assert.equal(ready.ok,true,JSON.stringify(ready));
  const q=decideDuty(p.ledger,c,inbox,opts,grant);
  assert.equal(q.ok,true,JSON.stringify(q));assert.equal(q.productId,'RS-0105');
  const r=recordDuty(p.ledger,c,inbox,'claimed',opts,grant);
  assert.equal(r.ok,true);assert.equal(r.ledger.entries[0].productId,'RS-0105');
  assert.equal(authorizeClaim(r.ledger,c.id,'MAYA',now,grant,opts.session).ok,true);
  assert.equal(authorizeClaim(r.ledger,c.id,'MAYA',now,grant,'different_session').ok,false);
});
test('grant remains bounded to the Owner-approved exact scope only',()=>{
  for(const g of [{...grant,approval:'123456789'},{...grant,kinds:['merchant-outreach','marketing-plan']},{...grant,kinds:['send-email']},{...grant,revoked:true},{...grant,expires:now},{...grant,dailyTasks:5}]) assert.equal(dutyState(g,'MAYA',now).open,false);
  assert.equal(dutyState(grant,'CLAUDE',now).open,false);
  assert.equal(OUTREACH_SKUS.length,14);assert.equal(outreachTaskId('RS-0101'),null);
});
test('reject mask, other SKU, arbitrary send, wrong Owner ref, extra content and missing runtime preflight',()=>{
  for(const o of [{productId:'RS-0101',taskId:'RN-SELECT-0101-IMAGE-001'},{productId:'RS-9999',taskId:'RN-SELECT-9999-IMAGE-001'},{refComment:'123456789'},{ownerAway:false},{routineVerified:false},{stop:{stop:true}},{kind:'send-email'}]) assert.equal(prepareDutyDispatch({...p,...o}).ok,false,JSON.stringify(o));
  for(const body of [c.body.replace('prepare-photo-rights-request','send-email'),c.body.replace('RS-0105','RS-0101'),c.body.replace(OUTREACH_APPROVAL,'123456789'),c.body+'\nrecipient: fake@example.com',c.body+'\n> hidden']) assert.equal(decideDuty(p.ledger,{...c,body},inbox,opts,grant).ok,false,body);
});
const h='a'.repeat(64);
const draft={sku:'RS-0105',approval:OUTREACH_APPROVAL,stage:'prepared',channel:'gmail',from:'sender@example.test',to:'merchant@example.test',sellerId:'TEST SELLER',itemId:'TEST ITEM',contactSource:'TEST ONLY',contactProofSha256:h,sameSellerItem:true,contactReviewedBy:'NOVA',contactReviewedAt:now,messageSha256:h,claimEvent:p.eventId,grantFingerprint:grantFingerprint(grant),cost:0,commitment:false,operation:'request-original-photo-public-display-rights'};
test('receipt lifecycle distinguishes draft, real provider IDs, reply and photo authorization (synthetic placeholders only)',()=>{
  assert.equal(checkOutreachReceipt(draft).ok,true);
  assert.equal(checkOutreachReceipt({...draft,stage:'sent'}).ok,false);
  const sent={...draft,stage:'sent',reservedAt:now,reservationHash:h,providerMessageId:'synthetic_1',providerThreadId:'synthetic_2',sentAt:now};
  assert.equal(checkOutreachReceipt(sent).ok,true);
  assert.equal(checkOutreachReceipt({...sent,stage:'granted'}).ok,false);
  const reply={...sent,stage:'replied',replyMessageId:'synthetic_3',replyProofSha256:h,repliedAt:now};
  assert.equal(checkOutreachReceipt(reply).ok,true);
  assert.equal(checkOutreachReceipt({...reply,stage:'granted',rightsReviewedBy:'NOVA',rightsScope:'rn-select-public-website',originalPhoto:true,rightsProofSha256:h,imageSha256:h,rightsReviewedAt:now}).ok,true);
  for(const change of [{sameSellerItem:false},{contactSource:''},{to:draft.from},{cost:1},{commitment:true},{grantFingerprint:'invalid'}]) assert.equal(checkOutreachReceipt({...draft,...change}).ok,false);
});
test('relay refuses absent verified handoff, STOP, unverified sender, owner present and duplicate/uncertain attempts',()=>{
  const candidate={record:draft,previous:[],approvedSender:draft.from,stop:{stop:false},ownerAway:true,relayVerified:true,handoff:{ok:true,kind:'merchant-outreach',productId:draft.sku,eventId:draft.claimEvent,grantFingerprint:draft.grantFingerprint}};
  assert.equal(canReserveOutreach(candidate).ok,true);
  for(const change of [{ownerAway:false},{stop:{}},{relayVerified:false},{approvedSender:'different@example.test'},{handoff:null},{handoff:{...candidate.handoff,productId:'RS-0108'}},{previous:[{sku:draft.sku,stage:'uncertain'}]},{previous:[{sku:draft.sku,stage:'reserved'}]},{previous:null}]) assert.equal(canReserveOutreach({...candidate,...change}).ok,false);
});

test('relay requires a genuine completed, scoped, grant/session-bound draft handoff, not ACK alone',()=>{
  const claim=recordDuty(p.ledger,c,inbox,'claimed',opts,grant);
  assert.equal(authorizeOutreachHandoff(claim.ledger,p.eventId,now,grant).ok,false);
  const closed=recordDuty(claim.ledger,c,inbox,'done',{...opts,note:'maya/'+p.eventId},grant);
  assert.equal(closed.ok,true);
  const good=authorizeOutreachHandoff(closed.ledger,p.eventId,now,grant);
  assert.equal(good.ok,true,JSON.stringify(good));
  assert.equal(good.productId,'RS-0105');
  assert.equal(authorizeOutreachHandoff(closed.ledger,p.eventId,now,{...grant,expires:'2027-01-05T09:00:00Z'}).ok,false);
  assert.equal(authorizeOutreachHandoff({entries:closed.ledger.entries.map(e=>e.result==='done'?{...e,session:'other'}:e)},p.eventId,now,grant).ok,false);
});
