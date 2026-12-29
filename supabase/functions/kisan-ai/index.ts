import type {} from '../_shared/ai-gateway/models.d.ts';
import { streamResponse, GatewayError, type ResponsesInputItem } from 'npm:@lovable.dev/ai-gateway@0.4.1';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { farmingInstructions } from './guidance.ts';

const schema = z.object({ question: z.string().trim().min(1).max(4000), language: z.enum(['mr','en']), requestId: z.string().uuid() }).strict();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers: {...corsHeaders, 'Content-Type':'application/json'}});
function errorMessage(error: unknown, mr: boolean) {
  if (error instanceof GatewayError) {
    if (error.remote?.code === 'content_filter') return mr ? 'हा प्रश्न सुरक्षितपणे हाताळता आला नाही. कृपया कृषी तज्ज्ञांचा सल्ला घ्या.' : 'This request could not be answered safely. Please consult an agricultural expert.';
    if (error.code === 'payment_required') return mr ? 'AI वापराची शिल्लक संपली आहे. अ‍ॅप मालकाने AI credits वाढवणे आवश्यक आहे.' : 'AI credits are exhausted. The app owner needs to add AI credits.';
    if (error.code === 'rate_limited') return mr ? 'AI सध्या व्यस्त आहे. थोड्या वेळाने पुन्हा प्रयत्न करा.' : 'AI is busy. Please try again later.';
    if (error.code === 'permission_denied') return mr ? 'या AI सेवेसाठी workspace परवानगी आवश्यक आहे.' : 'Workspace permission is needed for this AI service.';
  }
  return mr ? 'उत्तर पूर्ण करता आले नाही. तुमचा प्रश्न जतन आहे; कृपया नंतर पुन्हा प्रयत्न करा.' : 'The answer could not be completed. Your question is saved; please try again later.';
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: corsHeaders});
  if (req.method !== 'POST') return json({error:'Method not allowed'},405);
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return json({error:'Please sign in to use Kisan AI.'},401);
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !key) return json({error:'Kisan AI is not configured.'},503);
  const db = createClient(url,key,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
  const {data:{user},error:authError} = await db.auth.getUser(auth.slice(7));
  if (!user || authError) return json({error:'Please sign in again.'},401);
  let body: unknown;
  try { body = await req.json(); } catch { return json({error:'Invalid request'},400); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({error:'Enter a question of 1–4000 characters.'},400);
  const {question,language,requestId} = parsed.data;
  const {data:existing,error:existingError} = await db.from('kisan_messages').select('id,role,content').eq('user_id',user.id).eq('request_id',requestId);
  if (existingError) return json({error:language === 'mr' ? 'Chat जतन सेवा सध्या उपलब्ध नाही.' : 'Chat storage is currently unavailable.'},503);
  const previous = existing?.find(m => m.role === 'assistant');
  if (previous) return json({answer:previous.content,id:previous.id});
  if (existing?.length) return json({error:language === 'mr' ? 'हा प्रश्न आधी पाठवला आहे. Chat पुन्हा उघडा.' : 'This question was already submitted. Reload the conversation.'},409);
  const {error:saveError} = await db.from('kisan_messages').insert({user_id:user.id,role:'user',content:question,request_id:requestId});
  if (saveError) return json({error:'Could not save your question.'},503);
  const {data:rows,error:historyError} = await db.from('kisan_messages').select('role,content').eq('user_id',user.id).order('created_at',{ascending:false}).limit(30);
  if (historyError) return json({error:'Could not load your conversation.'},503);
  const input: ResponsesInputItem[] = (rows ?? []).reverse().map(row => row.role === 'assistant'
    ? {role:'assistant',content:[{type:'output_text',text:row.content,annotations:[]}]}
    : {role:'user',content:row.content});
  const abort = new AbortController();
  req.signal.addEventListener('abort',() => abort.abort(),{once:true});
  try {
    const upstream = await streamResponse({model:'openai/gpt-6-astra',input,instructions:farmingInstructions(language,new Date().toISOString().slice(0,10)),reasoning:{effort:'low'},max_output_tokens:5000},{signal:abort.signal});
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        let answer = ''; let completed = false;
        try {
          for await (const event of upstream) {
            if (event.type === 'response.output_text.delta') { answer += event.delta; send({type:'delta',text:event.delta}); }
            if (event.type === 'response.refusal.delta') { answer += event.delta; send({type:'delta',text:event.delta}); }
            if (event.type === 'response.completed') completed = true;
            if (event.type === 'response.incomplete' || event.type === 'response.failed') throw new Error('Incomplete response');
          }
          if (!completed || !answer.trim()) throw new Error('Missing completed answer');
          const {data:saved,error} = await db.from('kisan_messages').insert({user_id:user.id,role:'assistant',content:answer,request_id:requestId}).select('id').single();
          if (error || !saved) { send({type:'error',error:language === 'mr' ? 'उत्तर मिळाले, पण जतन झाले नाही.' : 'Answer received but could not be saved.',keepPartial:true}); }
          else send({type:'done',id:saved.id});
        } catch (error) { send({type:'error',error:errorMessage(error,language === 'mr'),keepPartial:false}); }
        finally { controller.close(); }
      },
      cancel() { abort.abort(); }
    });
    return new Response(stream,{headers:{...corsHeaders,'Content-Type':'text/event-stream','Cache-Control':'no-cache',...(upstream.runId ? {'X-Lovable-AIG-Run-ID':upstream.runId,'Access-Control-Expose-Headers':'X-Lovable-AIG-Run-ID'} : {})}});
  } catch (error) {return json({error:errorMessage(error,language === 'mr')},error instanceof GatewayError ? (error.httpStatus ?? 502) : 502);}
});
