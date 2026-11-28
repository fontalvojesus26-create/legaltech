import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const html=read('../public/supabase.html'),js=read('../public/supabase-app.js'),sql=read('../db/proposals/007_v07_mfa_actuaciones_rls_STAGING.sql');
test('portal v0.7 integra controles con IDs reales y no inyecta HTML',()=>{
 const ids=[...js.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
 for(const id of new Set(ids))assert.match(html,new RegExp(`\\bid="${id}"`),`Falta id ${id}`);
 assert.doesNotMatch(js,/innerHTML\s*=/);
 for(const id of ['mfa','mfa-form','event-form','member-form','mfa-cancel'])assert.match(html,new RegExp(`id="${id}"`));
});
test('SQL v0.7 no da UPDATE ni DELETE de actuaciones; el acceso exige coincidencia expediente y clasificación',()=>{
 assert.match(sql,/GRANT SELECT,INSERT ON public\.lt7_events TO authenticated/);
 assert.match(sql,/lt_private\.can_read_document\(case_id,classification\)/);
 assert.match(sql,/lt_private\.can_write_document\(case_id,classification\)/);
 assert.match(sql,/FOREIGN KEY\(firm_id,case_id\) REFERENCES public\.lt6_cases\(firm_id,id\)/);
 assert.doesNotMatch(sql,/GRANT\s+(?:ALL|UPDATE|DELETE)\s+ON public\.lt7_events/);
});
