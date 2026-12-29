CREATE TABLE public.kisan_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role text NOT NULL CHECK (role IN ('user','assistant')), content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 60000), request_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,request_id,role));
GRANT SELECT, INSERT ON public.kisan_messages TO authenticated;
GRANT ALL ON public.kisan_messages TO service_role;
ALTER TABLE public.kisan_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY kisan_messages_read ON public.kisan_messages FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY kisan_messages_insert ON public.kisan_messages FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE INDEX kisan_messages_user_created_idx ON public.kisan_messages(user_id,created_at);
