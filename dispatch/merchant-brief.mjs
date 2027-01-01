// RN-INFRA-010 follow-up: narrow read-only input for a claimed merchant-photo task.
// Never return an affiliate URL or accept a user-controlled repo, ref, path, or SKU.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { OUTREACH_SKUS, OUTREACH_KIND, OUTREACH_APPROVAL } from './merchant-outreach.mjs';

const repo='ZHENJIFRUIT/rn-assets-private';
const catalog={path:'select/catalog.json',commit:'9d27973ddd61f13bf00f3845b9d8a1aff6023442',blob:'426fd3a63cfc6534f83c375047dde0824a5a00f2'};
const pilot={path:'select/evidence/RN-SELECT-IMAGE-001-RS-0001-CONTACT.json',commit:'ec8304f5790c9bda515fd71169f948bf4ce05b6a',blob:'c2eaec50cacd4d8a2c68018f7e17d3bb2ba33ca0'};
const realGh=args=>execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:512*1024});
const realClaim=id=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./dispatch.mjs',import.meta.url)),'work-check','--seat','MAYA','--comment-id',String(id)],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
const rejected=reason=>({ok:false,reason});
const check=c=>c?.ok===true && c.kind===OUTREACH_KIND && c.refComment===OUTREACH_APPROVAL && OUTREACH_SKUS.includes(c.productId) && /^D-\d{8}-\d{3}$/.test(c.eventId);
function readPinned(p,gh){
  const f=JSON.parse(gh(['api','repos/'+repo+'/contents/'+p.path+'?ref='+p.commit]));
  if(f.type!=='file'||f.encoding!=='base64'||f.sha!==p.blob||typeof f.content!=='string')throw Error('SOURCE_MISMATCH');
  const b=Buffer.from(f.content.replace(/\s/g,''),'base64');
  if(b.length>128*1024||b.length!==f.size||createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')!==p.blob)throw Error('SOURCE_MISMATCH');
  return JSON.parse(b.toString('utf8'));
}
export function selectBrief(c,source,contact){
  if(!check(c))return rejected('CLAIM_DENIED');
  const items=Array.isArray(source)?source:source?.products??source?.items;
  if(!Array.isArray(items))return rejected('SOURCE_INVALID');
  const hits=items.filter(x=>x?.id===c.productId&&x.status==='verified');
  if(hits.length!==1||typeof hits[0].name!=='string'||!hits[0].name.trim())return rejected('SOURCE_INVALID');
  const brief={sku:c.productId,productName:hits[0].name,operation:'request-original-photo-public-display-rights',seller:null,sourceRevision:catalog.commit};
  if(c.productId==='RS-0001'){
    if(contact?.sku!==c.productId||contact.stage!=='SELLER_IDENTITY_VERIFIED_NOT_SENT'||!/^\d+$/.test(contact.shopId)||!/^\d+$/.test(contact.itemId)||typeof contact.shopName!=='string')return rejected('SELLER_SOURCE_INVALID');
    brief.seller={shopId:contact.shopId,itemId:contact.itemId,shopName:contact.shopName,productPage:'https://shopee.tw/product/'+contact.shopId+'/'+contact.itemId,contactStatus:'EMAIL_UNVERIFIED',evidenceRevision:pilot.commit};
  }
  return {ok:true,eventId:c.eventId,brief};
}
export function merchantBrief(commentId,{gh=realGh,claim=realClaim}={}){
  if(!Number.isSafeInteger(commentId)||commentId<=0)return rejected('USAGE');
  try{
    const before=claim(commentId);
    if(!check(before))return rejected('CLAIM_DENIED');
    const src=readPinned(catalog,gh);
    const proof=before.productId==='RS-0001'?readPinned(pilot,gh):null;
    const after=claim(commentId);
    if(!check(after)||after.eventId!==before.eventId||after.productId!==before.productId||after.taskId!==before.taskId)return rejected('CLAIM_CHANGED');
    return selectBrief(after,src,proof);
  }catch{return rejected('CLAIM_OR_SOURCE_UNAVAILABLE');}
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
  const result=process.argv.length===4&&process.argv[2]==='--comment-id'?merchantBrief(Number(process.argv[3])):rejected('USAGE');
  console.log(JSON.stringify(result));
  process.exitCode=result.ok?0:3;
}
