import test from 'node:test';
import assert from 'node:assert/strict';
import { merchantBrief,selectBrief } from '../dispatch/merchant-brief.mjs';
const c={ok:true,kind:'merchant-outreach',refComment:'8217108362',eventId:'D-20261231-001',taskId:'RN-SELECT-0001-IMAGE-001',productId:'RS-0001'};
const data={products:[{id:'RS-0001',status:'verified',name:'TEST PRODUCT',link:{url:'https://affiliate.example.test/secret'}},{id:'RS-0101',status:'verified',name:'EXCLUDED'},{id:'RS-0105',status:'verified',name:'OTHER PRODUCT'}]};
const proof={sku:'RS-0001',stage:'SELLER_IDENTITY_VERIFIED_NOT_SENT',shopId:'123',itemId:'456',shopName:'TEST SELLER',email:'unverified@example.test',productPage:'https://untrusted.example.test/'};
test('only claimed SKU, no arbitrary URLs/email, fixed direct product path',()=>{
 const r=selectBrief(c,data,proof);assert.equal(r.ok,true);assert.equal(r.brief.seller.productPage,'https://shopee.tw/product/123/456');assert.equal(r.brief.seller.contactStatus,'EMAIL_UNVERIFIED');assert.equal(JSON.stringify(r).includes('affiliate'),false);assert.equal(JSON.stringify(r).includes('unverified@example'),false);assert.equal(JSON.stringify(r).includes('EXCLUDED'),false);
});
test('other approved SKU has no fabricated merchant; excluded SKU and malformed proof rejected',()=>{
 assert.equal(selectBrief({...c,productId:'RS-0105'},data,proof).brief.seller,null);
 assert.equal(selectBrief({...c,productId:'RS-0101'},data,proof).ok,false);
 assert.equal(selectBrief(c,data,{...proof,shopId:'x?evil'}).ok,false);
 assert.equal(selectBrief(c,{products:[data.products[0],data.products[0]]},proof).ok,false);
});
test('no private read before successful matching claim, reject invalid source or failed hash',()=>{
 let reads=0;const gh=()=>{reads++;return JSON.stringify({type:'file',encoding:'base64',sha:'bad',content:'e30=',size:2});};
 assert.equal(merchantBrief(1,{gh,claim:()=>({ok:false})}).ok,false);assert.equal(reads,0);
 assert.equal(merchantBrief(1,{gh,claim:()=>c}).ok,false);assert.equal(reads,1);
});
