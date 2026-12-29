import { describe, it, expect } from 'vitest';
import { accountMessages, parseKisanEvent, type KisanRow } from '@/lib/kisan-chat';
const row = (user_id:string,id:string): KisanRow => ({id,user_id,role:'user',content:'Which crop should I plant?',request_id:id,created_at:'2026-12-29T00:00:00Z'});
describe('Kisan AI account conversation',() => {
  it('only restores messages owned by the signed-in account',() => {
    expect(accountMessages([row('owner','a'),row('other','b')],'owner').map(m => m.id)).toEqual(['a']);
  });
  it('restores all messages into one conversation without splitting by request',() => {
    expect(accountMessages([row('owner','first'),row('owner','second')],'owner').map(m => m.parts)).toEqual([[{type:'text',text:'Which crop should I plant?'}],[{type:'text',text:'Which crop should I plant?'}]]);
  });
  it('never treats malformed stream frames as completed answers',() => {
    expect(parseKisanEvent({type:'done'})).toBeNull();
    expect(parseKisanEvent({type:'done',id:'saved-message'})).toEqual({type:'done',id:'saved-message'});
  });
});
