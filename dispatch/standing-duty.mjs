// RN-INFRA-011: Owner RIVER directly confirmed the standing scope on 2027-01-01.
// This module is pure; neither an account creation nor a publication capability.
import { liveLines } from './protocol.mjs';
export const STANDING_APPROVAL='8273459174';
export const SOCIAL_KIND='social-draft';
export function socialScope(comment,parsed,grant) {
  if(parsed.kind!==SOCIAL_KIND)return {ok:true};
  const fail={ok:false,code:7,reason:'INVALID_SOCIAL_SCOPE',eventId:parsed.eventId};
  const lines=liveLines(comment.body).filter(l=>l.trim());
  if(parsed.seat!=='MAYA'||grant?.mode!=='standing'||grant.approval!==STANDING_APPROVAL||
      !/^RN-SELECT-SOCIAL-\d{3}$/.test(parsed.taskId)||lines.length!==6||
      comment.body.split('\n').filter(l=>l.trim()).length!==6||
      lines[0]!=='【NOVA｜DISPATCH｜'+parsed.taskId+'】'||lines[2]!=='target: RN-SELECT'||
      lines[3]!=='operation: prepare-original-social-post'||lines[4]!=='channel: facebook'||
      lines[5]!=='ref-comment: '+STANDING_APPROVAL)return fail;
  return {ok:true,operation:'prepare-original-social-post',channel:'facebook',refComment:STANDING_APPROVAL};
}
