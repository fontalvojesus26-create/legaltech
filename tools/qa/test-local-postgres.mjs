import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const install=process.env.LT_PGLITE;
if (!install) throw Error('Instale PGlite en un directorio temporal y configure LT_PGLITE.');
const { PGlite } = await import(pathToFileURL(join(install,'node_modules/@electric-sql/pglite/dist/index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(install,'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')).href);
const {prepareStagingSchema}=await import('./staging-schema.mjs');
const id = (n) => '10101010-0000-4000-8000-' + String(n).padStart(12,'0');
const db=await PGlite.create({extensions:{pgcrypto}});
try{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA vault; CREATE SCHEMA extensions;
 CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,created_at timestamptz DEFAULT now(),email_confirmed_at timestamptz,banned_until timestamptz,raw_app_meta_data jsonb DEFAULT '{}');
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),aal text,not_after timestamptz,ip inet,user_agent text);
 CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),status text,factor_type text);
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT (auth.jwt()->>'sub')::uuid$$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT auth.jwt()->>'role'$$;
 GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role; GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean DEFAULT false,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,metadata jsonb DEFAULT '{}',owner uuid);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 CREATE TABLE vault.decrypted_secrets (id uuid,decrypted_secret text);
 GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
 `);
 const steps=await prepareStagingSchema();
 for (const step of steps) {
   try{await db.exec(step.sql)}catch(e){throw Error(step.name+': '+e.message,{cause:e});}
 }
 {
   console.log('Installed', steps.length, 'local PostgreSQL migration steps');
   const q=await db.query("SELECT (SELECT count(*) FROM public.lt6_firms)::int AS firms,(SELECT count(*) FROM storage.buckets WHERE public)::int AS public_buckets,(SELECT count(*) FROM pg_policies WHERE schemaname='public')::int AS policies");
   assert.equal(q.rows[0].firms,0);assert.equal(q.rows[0].public_buckets,0);assert.ok(q.rows[0].policies>0);
   console.log(q.rows[0]);
   await acceptRoles(db);
   const snapshot = await db.dumpDataDir('gzip');
   const restored = await PGlite.create({loadDataDir:snapshot,extensions:{pgcrypto}});
   try {
     assert.equal((await restored.query('SELECT count(*)::int AS n FROM public.lt6_cases')).rows[0].n,2);
     assert.equal((await restored.query('SELECT count(*)::int AS n FROM public.lt6_documents')).rows[0].n,4);
     assert.equal((await restored.query('SELECT count(*)::int AS n FROM lt_private.lt21_access_events')).rows[0].n,10);
   } finally { await restored.close(); }
   console.log('Restauración local: dos expedientes, cuatro documentos de prueba y diez eventos conservados.');
 }
}finally{await db.close()}


async function acceptRoles(db) {
  const roles = [[1,10,'abogado'],[2,10,'auxiliar'],[3,10,'secretaria'],[4,10,'abogado'],[5,20,'abogado']];
  for (const number of [10,20]) await db.query('INSERT INTO public.lt6_firms(id,name) VALUES ($1,$2)',[id(number),'Firma ficticia '+number]);
  for (const [user,firm,role] of roles){
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[id(user),'qa'+user+'@example.invalid']);
    await db.query('INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role) VALUES($1,$2,$3,$4)',[id(user),id(firm),'Cuenta ficticia '+user,role]);
    for (const [offset,aal] of [[100,'aal1'],[200,'aal2']])
      await db.query("INSERT INTO auth.sessions(id,user_id,aal,ip,user_agent) VALUES($1,$2,$3,'192.0.2.5','QA local')",[id(user+offset),id(user),aal]);
  }
  for (const [number,firm,owner] of [[30,10,1],[40,20,5]]){
    await db.query('INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by) VALUES($1,$2,$3,$4)',[id(number+1),id(firm),'Cliente ficticio '+number,id(owner)]);
    await db.query("INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id) VALUES($1,$2,$3,$4,'otro',$5)",[id(number),id(firm),id(number+1),'Expediente ficticio '+number,id(owner)]);
    for(const member of (firm===10?[1,2,3]:[5]))
      await db.query('INSERT INTO public.lt6_members(firm_id,case_id,user_id,assigned_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[id(firm),id(number),id(member),id(owner)]);
  }
  const classes=['administrativo','trabajo','reservado','secreto_profesional'];
  for (const [offset,classification] of classes.entries()){
    const document=id(50+offset);
    const path=[id(10),id(30),document,'prueba.pdf'].join('/');
    await db.query("INSERT INTO public.lt6_documents(id,firm_id,case_id,title,classification,object_path,mime_type,size_bytes,sha256,created_by) VALUES($1,$2,$3,$4,$5,$6,'application/pdf',20,repeat('a',64),$7)",[document,id(10),id(30),'Documento ficticio '+offset,classification,path,id(1)]);
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('777-legaltech-v06',$1)",[path]);
  }

  async function asUser(user,offset,aal){
    await db.exec('RESET ROLE; SET ROLE authenticated;');
    await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(user),session_id:id(offset+user),role:'authenticated',aal})]);
  }
  for (const [user,expectedCases,expectedDocs] of [[1,1,4],[2,1,2],[3,1,1],[4,0,0],[5,1,0]]){
    await asUser(user,100,'aal1');
    const opening=(await db.query('SELECT public.lt21_open_portal() AS data')).rows[0].data;
    assert.equal(opening.user_id,id(user));
    assert.equal((await db.query('SELECT id FROM public.lt6_cases')).rows.length,0);
    await asUser(user,200,'aal2');
    assert.equal((await db.query('SELECT id FROM public.lt6_cases')).rows.length,0);
    const entry=(await db.query('SELECT public.lt21_enter_workspace($1) AS data',[opening.event_id])).rows[0].data;
    assert.equal(entry.user_id,id(user));
    const cases=(await db.query('SELECT id FROM public.lt6_cases')).rows.map(r=>r.id);
    assert.equal(cases.length,expectedCases);
    if(expectedCases)assert.equal(cases[0],id(user===5?40:30));
    const documents=(await db.query('SELECT classification FROM public.lt6_documents ORDER BY id')).rows.map(r=>r.classification);
    assert.deepEqual(documents,classes.slice(0,expectedDocs));
    assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,expectedDocs);
  }
  await db.exec('RESET ROLE;');
  console.log('Cinco perfiles ficticios verificados por firma, asignación, doble acceso y clasificación documental.');
}
