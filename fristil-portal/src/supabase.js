import { createClient } from '@supabase/supabase-js'
// Publishable nøkkel: laget for å ligge i nettleseren. Tilgang styres av reglene i databasen (RLS).
export const supabase = createClient(
  'https://dcalftlpexhcoyarjodo.supabase.co',
  'sb_publishable_W7YbW1iTA0ac2hFyOOjc3Q_fWkaSMZO'
)
