import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOfficialUrl,normalizeLegalSource,citationText,isCitationCurrent} from '../src/legal-reference.mjs';
import {createRemoteClient} from '../src/remote-client.mjs';
const uid='11111111-1111-4111-8111-111111111111',firm='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const fields={kind:'ley',authority:'legislacion',title:'Norma de ejemplo sintética',identifier:'QA-001',topics:'prueba',summary:'Fuente ficticia para comprobar validación',official_url:'https://www.funcionpublica.gov.co/',locator:'Artículo ficticio',excerpt:'Texto ficticio sin valor jurídico.'};
test('biblioteca: rechaza suplantación de dominio, credenciales y autoridad discordante',()=>{
 for(const url of ['https://funcionpublica.gov.co.evil.invalid/x','https://funcionpublica.gov.co@evil.invalid/x','http://www.funcionpublica.gov.co/','https://www.funcionpublica.gov.co\\@evil.invalid/','https://user:pass@www.funcionpublica.gov.co/','javascript:alert(1)'])assert.throws(()=>validateOfficialUrl(url,'legislacion'));
 assert.throws(()=>validateOfficialUrl('https://www.funcionpublica.gov.co/','corte_suprema'));
 assert.equal(validateOfficialUrl(fields.official_url,'legislacion'),fields.official_url);
});
test('biblioteca: exige localizador para fragmentos y fecha válida para providencias',()=>{
 assert.throws(()=>normalizeLegalSource({...fields,locator:''}),/localizador/);
 assert.throws(()=>normalizeLegalSource({...fields,kind:'sentencia'}),/fecha/);
 assert.throws(()=>normalizeLegalSource({...fields,decision_date:'2026-02-30'}),/inexistente/);
 assert.equal(normalizeLegalSource({...fields,excerpt:'',locator:''}).excerpt,'');
});
test('una cita pendiente o sin constancia personal nunca se presenta como aprobada',()=>{
 const s={...fields,status:'revisada',reviewed_by:uid,reviewed_at:'2026-10-29T12:00:00Z',revision:2};
 assert.throws(()=>citationText({...s,status:'pendiente'}));assert.throws(()=>citationText({...s,reviewed_by:null}));
 const text=citationText(s);assert.ok(text.includes(fields.locator)&&text.includes(fields.official_url)&&text.includes(fields.excerpt));
});
test('una referencia deja de estar al día si cambia revisión, estado o disponibilidad',()=>{
 const ref={source_id:id,source_revision:2},s={id,revision:2,status:'revisada'};
 assert.equal(isCitationCurrent(ref,s),true);assert.equal(isCitationCurrent(ref,{...s,revision:3}),false);assert.equal(isCitationCurrent(ref,{...s,status:'observada'}),false);assert.equal(isCitationCurrent(ref,null),false);
});
function fake(){
 const calls=[],jwt='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({aal:'aal2',sub:uid,role:'authenticated'})).toString('base64url')+'.signature';
 const reply=data=>({ok:true,json:async()=>data});
 const fetchFn=async(url,opts={})=>{calls.push({url,opts});
  if(url.includes('/auth/v1/token'))return reply({access_token:jwt,refresh_token:'r',expires_in:3600,user:{id:uid}});
  if(url.includes('/auth/v1/user'))return reply({id:uid,factors:[{id:'f',factor_type:'totp',status:'verified'}]});
  if(url.endsWith('/challenge'))return reply({id:'challenge'});if(url.endsWith('/verify'))return reply({access_token:jwt,expires_in:3600});
  if(url.includes('/lt6_staff?'))return reply([{user_id:uid,firm_id:firm,role:'abogado',active:true}]);
  if(url.includes('/lt10_sources?'))return reply([]);return reply([]);
 };return {calls,fetchFn};
}
const cfg={url:'https://wwiyzwsgtwctuyxgjyjj.supabase.co',publishableKey:'sb_publishable_fake_test'};
test('sin MFA no consulta fichas ni citas de expedientes',async()=>{
 const f=fake(),c=createRemoteClient(cfg,f.fetchFn);await assert.rejects(c.listLegalSources(),/MFA/);await assert.rejects(c.listCaseCitations(id),/MFA/);assert.equal(f.calls.length,0);
});
test('la búsqueda no convierte texto del usuario en filtros y detecta edición concurrente',async()=>{
 const f=fake(),c=createRemoteClient(cfg,f.fetchFn);await c.signIn('qa@example.invalid','test');await c.verifyMfa('123456');
 await c.listLegalSources({q:'penal &status=eq.revisada',authority:'legislacion',page:1});
 const r=new URL(f.calls.find(v=>v.url.includes('/lt10_sources?')).url);assert.equal(r.searchParams.get('search_vector'),'wfts(spanish).penal &status=eq.revisada');assert.equal(r.searchParams.has('status'),false);assert.equal(r.searchParams.get('offset'),'50');
 await assert.rejects(c.saveLegalSource({id,revision:2,firmId:firm,fields}),/cambió/);
 await assert.rejects(c.reviewLegalSource({id,revision:0,status:'revisada',note:'Nota suficiente para cotejo'}),/incompleta/);
});
