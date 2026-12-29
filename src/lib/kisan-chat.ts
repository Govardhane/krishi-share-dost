import { createClient } from '@supabase/supabase-js';
import type { UIMessage } from 'ai';

export interface KisanRow { id: string; user_id: string; role: 'user' | 'assistant'; content: string; request_id: string; created_at: string }
type KisanDatabase = { public: { Tables: { kisan_messages: { Row: KisanRow; Insert: Omit<KisanRow,'id'|'created_at'> & {id?:string;created_at?:string}; Update: Partial<KisanRow>; Relationships: [] } }; Views: Record<string,never>; Functions: Record<string,never>; Enums: Record<string,never>; CompositeTypes: Record<string,never> } };
export function kisanClient(token: string) {
  return createClient<KisanDatabase>(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
export function accountMessages(rows: KisanRow[], userId: string): UIMessage[] {
  return rows.filter(row => row.user_id === userId).map(row => ({id:row.id,role:row.role,parts:[{type:'text',text:row.content}]}));
}
export type KisanEvent = {type:'delta';text:string} | {type:'done';id:string} | {type:'error';error:string;keepPartial?:boolean};
export function parseKisanEvent(value: unknown): KisanEvent | null {
  if (!value || typeof value !== 'object' || !('type' in value)) return null;
  if (value.type === 'delta' && 'text' in value && typeof value.text === 'string') return {type:'delta',text:value.text};
  if (value.type === 'done' && 'id' in value && typeof value.id === 'string') return {type:'done',id:value.id};
  if (value.type === 'error' && 'error' in value && typeof value.error === 'string') return {type:'error',error:value.error,keepPartial:'keepPartial' in value && value.keepPartial === true};
  return null;
}
