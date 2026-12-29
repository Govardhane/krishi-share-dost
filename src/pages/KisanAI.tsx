import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ChatStatus, UIMessage } from 'ai';
import { ArrowUp, Copy, Leaf, RefreshCw, Square, Sprout, Droplets, Bug, Wheat } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { Button } from '@/components/ui/button';
import { Conversation, ConversationContent, ConversationScrollButton } from '@/components/ai-elements/conversation';
import { Message, MessageContent, MessageResponse } from '@/components/ai-elements/message';
import { PromptInput, PromptInputTextarea, PromptInputFooter, PromptInputSubmit } from '@/components/ai-elements/prompt-input';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { useAuth } from '@/hooks/useAuth';
import { useLang } from '@/lib/i18n';
import { accountMessages, kisanClient, parseKisanEvent } from '@/lib/kisan-chat';
import aiImage from '@/assets/AI.webp.asset.json';
import { toast } from 'sonner';

const KisanAI = () => {
  const { user, session, loading: authLoading } = useAuth();
  const { lang } = useLang();
  const mr = lang === 'mr';
  const text = (en: string, marathi: string) => mr ? marathi : en;
  const [messages,setMessages] = useState<UIMessage[]>([]);
  const [input,setInput] = useState('');
  const [status,setStatus] = useState<ChatStatus>('ready');
  const [historyLoading,setHistoryLoading] = useState(false);
  const [historyReady,setHistoryReady] = useState(false);
  const [error,setError] = useState('');
  const [revision,setRevision] = useState(0);
  const composer = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const focus = useCallback(() => { const active = document.activeElement; if (!active || active === document.body || composer.current?.contains(active)) composer.current?.querySelector('textarea')?.focus(); },[]);
  useEffect(() => {
    setMessages([]); setHistoryReady(false); setError('');
    if (!user || !session) return;
    let active = true;
    setHistoryLoading(true);
    kisanClient(session.access_token).from('kisan_messages').select('*').eq('user_id',user.id).order('created_at',{ascending:true}).then(({data,error:loadError}) => {
      if (!active) return;
      setHistoryLoading(false);
      if (loadError) setError(mr ? 'Chat जतन सेवा उपलब्ध नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.' : 'Chat storage is unavailable. Please try again shortly.');
      else {setMessages(accountMessages(data ?? [],user.id));setHistoryReady(true);}
      focus();
    });
    return () => {active = false;};
  },[user?.id,session?.access_token,revision,mr,focus]);
  useEffect(() => {focus();},[status,focus]);
  useEffect(() => () => {abort.current?.abort();},[]);

  const send = async (question: string) => {
    if (!user || !session || !historyReady || busy.current || !question.trim()) return;
    busy.current = true;
    const requestId = crypto.randomUUID();
    const assistantId = `${requestId}-assistant`;
    setError('');setInput('');setStatus('submitted');
    setMessages(old => [...old,{id:requestId,role:'user',parts:[{type:'text',text:question.trim()}]}]);
    abort.current = new AbortController();
    let result = ''; let finished = false;
    const update = () => setMessages(old => {
      const next: UIMessage = {id:assistantId,role:'assistant',parts:[{type:'text',text:result}]};
      return old.some(m => m.id === assistantId) ? old.map(m => m.id === assistantId ? next : m) : [...old,next];
    });
    try {
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kisan-ai`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({question,language:lang,requestId}),signal:abort.current.signal});
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body && typeof body.error === 'string' ? body.error : text('Kisan AI is unavailable. Please try later.','किसान एआय उपलब्ध नाही. नंतर प्रयत्न करा.'));
      }
      if (response.headers.get('Content-Type')?.includes('application/json')) {
        const body = await response.json();
        if (typeof body.answer !== 'string') throw new Error('Invalid AI response');
        result = body.answer;update();finished = true;
      } else {
        const reader = response.body?.getReader();
        if (!reader) throw new Error('Missing response stream');
        const decoder = new TextDecoder(); let buffer = '';
        const process = (frame:string) => {
          const line = frame.split('\n').find(v => v.startsWith('data: '));
          if (!line) return;
          const event = parseKisanEvent(JSON.parse(line.slice(6)));
          if (!event) return;
          if (event.type === 'delta') {result += event.text;setStatus('streaming');update();}
          if (event.type === 'done') finished = true;
          if (event.type === 'error') {
            if (!event.keepPartial) {result = '';setMessages(old => old.filter(m => m.id !== assistantId));}
            throw new Error(event.error);
          }
        };
        while (true) {
          const chunk = await reader.read();
          buffer += decoder.decode(chunk.value,{stream:!chunk.done});
          let boundary = buffer.indexOf('\n\n');
          while (boundary >= 0) {process(buffer.slice(0,boundary));buffer = buffer.slice(boundary+2);boundary = buffer.indexOf('\n\n');}
          if (chunk.done) break;
        }
        if (!finished) throw new Error(text('The answer was interrupted and may not be saved.','उत्तर थांबले असून जतन झालेले नसू शकते.'));
      }
      setStatus('ready');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {setError(text('Stopped. Partial answer is not saved.','थांबवले. अपूर्ण उत्तर जतन झालेले नाही.'));setStatus('ready');}
      else {setError(err instanceof Error ? err.message : text('Could not complete the answer.','उत्तर पूर्ण झाले नाही.'));setStatus('error');setInput(question);}
    } finally {busy.current = false;abort.current = null;focus();}
  };
  const working = status === 'submitted' || status === 'streaming';
  const suggestions = [
    {icon:Wheat,label:text('Season & crop selection','हंगाम व पीक निवड'),question:text('Which crops are suitable for the rabi season in Maharashtra?','महाराष्ट्रात रब्बी हंगामात कोणती पिके घ्यावीत?')},
    {icon:Sprout,label:text('Planting & soil','लागवड व जमीन'),question:text('How should I prepare soil for onion cultivation?','कांदा लागवडीसाठी जमीन कशी तयार करावी?')},
    {icon:Droplets,label:text('Water & nutrients','पाणी व खत'),question:text('How do I plan irrigation and nutrition for my crop?','माझ्या पिकासाठी पाणी आणि खताचे नियोजन कसे करावे?')},
    {icon:Bug,label:text('Pests & diseases','कीड व रोग'),question:text('My crop leaves are turning yellow. What should I check?','माझ्या पिकाची पाने पिवळी पडत आहेत. काय तपासावे?')}
  ];
  return <div className="min-h-screen bg-background"><Navbar/><main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
    <div className="mb-6 flex items-center gap-4 border-b pb-5">
      <img src={aiImage.url} alt="Kisan AI" className="h-16 w-16 rounded-lg object-cover"/>
      <div className="min-w-0 flex-1"><h1 className="font-display text-3xl font-bold">{text('Kisan AI','किसान एआय')}</h1><p className="mt-1 text-sm text-muted-foreground">{text('Your farming questions, in your language.','शेतीविषयक प्रश्न, तुमच्या भाषेत.')}</p></div>
      <Leaf className="hidden h-8 w-8 text-primary sm:block"/>
    </div>
    {!user ? <section className="py-14 text-center"><Sprout className="mx-auto mb-4 h-12 w-12 text-primary"/><h2 className="font-display text-2xl font-semibold">{text('Let’s talk about your farm','तुमच्या शेतीबद्दल बोलूया')}</h2><p className="my-4 text-muted-foreground">{text('Sign in to ask questions and keep your conversation in your account.','प्रश्न विचारण्यासाठी आणि संभाषण खात्यात जतन करण्यासाठी लॉगिन करा.')}</p><Button asChild disabled={authLoading}><Link to="/auth">{text('Sign in','लॉगिन करा')}</Link></Button></section> : <>
      <Conversation className="h-[min(55dvh,650px)] min-h-72 rounded-none border-b" aria-label={text('Farming conversation','शेतीविषयक संभाषण')}>
        <ConversationContent className="gap-6 px-0 py-5 sm:px-2">
          {historyLoading && <p role="status" className="text-muted-foreground">{text('Loading your conversation…','तुमचा संवाद उघडत आहे…')}</p>}
          {!historyLoading && messages.length === 0 && <section className="py-6"><h2 className="mb-3 font-display text-2xl font-semibold">{text('What are you growing?','तुम्ही कोणते पीक घेणार आहात?')}</h2><p className="mb-6 text-muted-foreground">{text('Tell me your district, soil and water availability.','तुमचा जिल्हा, जमिनीचा प्रकार आणि पाण्याची उपलब्धता सांगा.')}</p><div className="grid gap-3 sm:grid-cols-2">{suggestions.map(s => <Button key={s.label} variant="outline" className="h-auto min-h-14 justify-start whitespace-normal text-left" disabled={!historyReady || working} onClick={() => {setInput(s.question);composer.current?.querySelector('textarea')?.focus();}}><s.icon className="h-5 w-5 shrink-0 text-primary"/>{s.label}</Button>)}</div></section>}
          {messages.map(message => <Message key={message.id} from={message.role}><span className="text-xs font-semibold text-muted-foreground">{message.role === 'user' ? text('You','तुम्ही') : text('Kisan AI','किसान एआय')}</span><MessageContent>{message.parts.map((part,index) => part.type === 'text' ? <MessageResponse key={index}>{part.text}</MessageResponse> : null)}</MessageContent>{message.role === 'assistant' && <Button variant="ghost" size="icon-sm" title={text('Copy answer','उत्तर कॉपी करा')} aria-label={text('Copy answer','उत्तर कॉपी करा')} onClick={async () => {try {await navigator.clipboard.writeText(message.parts.filter(p => p.type === 'text').map(p => p.text).join('\n'));toast.success(text('Copied','कॉपी झाले'));} catch {toast.error(text('Could not copy','कॉपी करता आले नाही'));}}}><Copy/></Button>}</Message>)}
          {status === 'submitted' && <div role="status"><Shimmer className="text-muted-foreground">{text('Kisan AI is thinking…','किसान एआय विचार करत आहे…')}</Shimmer></div>}
        </ConversationContent><ConversationScrollButton/>
      </Conversation>
      {error && <div role="alert" className="my-4 flex flex-wrap items-center gap-3 text-sm text-destructive"><p className="min-w-0 flex-1 break-words">{error}</p>{!working && <Button variant="outline" size="sm" onClick={() => setRevision(r => r+1)}><RefreshCw className="h-4 w-4"/>{text('Reload chat','संवाद पुन्हा उघडा')}</Button>}</div>}
      <div ref={composer} className="mt-5"><PromptInput onSubmit={({text:question}) => send(question)} className="w-full"><PromptInputTextarea autoFocus name="message" value={input} onChange={e => setInput(e.target.value)} maxLength={4000} disabled={historyLoading || !historyReady} placeholder={text('Ask about your crop…','तुमच्या पिकाबद्दल विचारा…')} aria-label={text('Your farming question','तुमचा शेतीविषयक प्रश्न')} className="min-h-24 text-base"/><PromptInputFooter className="justify-between"><span className="text-xs text-muted-foreground">{text('Marathi · English','मराठी · English')}</span><PromptInputSubmit status={status} onStop={() => abort.current?.abort()} disabled={!working && (!input.trim() || !historyReady)} aria-label={working ? text('Stop answer','उत्तर थांबवा') : text('Send question','प्रश्न पाठवा')} className="h-9 w-9 shrink-0">{working ? <Square className="h-4 w-4"/> : <ArrowUp className="h-4 w-4"/>}</PromptInputSubmit></PromptInputFooter></PromptInput></div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{text('AI guidance may be inaccurate. Confirm crop-specific treatments with a local agricultural expert. Live weather and market prices are not connected.','एआय मार्गदर्शनात चुका असू शकतात. पीक उपचारांसाठी स्थानिक कृषी तज्ज्ञांचा सल्ला घ्या. थेट हवामान व बाजारभाव जोडलेले नाहीत.')}</p>
    </>}
  </main></div>;
};
export default KisanAI;
