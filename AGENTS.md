# Project architecture

- New AI inference uses the current `@lovable.dev/ai-gateway` SDK inside Lovable Cloud Edge Functions, never browser code, to keep credentials and workspace billing protected.
- Kisan AI uses one account-owned conversation without a thread list; persist messages in `public.kisan_messages`, enforce owner-only RLS, and load history server-side for inference so callers cannot inject another account's history.