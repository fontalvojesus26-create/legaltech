INSERT INTO auth.users(id,email) VALUES ('a1000000-0000-4000-8000-000000000001','qa-incremental@example.invalid');
INSERT INTO public.lt6_firms(id,name)
 VALUES ('a1000000-0000-4000-8000-000000000002','Firma ficticia incremental');
INSERT INTO public.lt6_staff(user_id,firm_id,display_name,role)
 VALUES ('a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','Cuenta QA','abogado');
INSERT INTO public.lt6_clients(id,firm_id,display_name,created_by)
 VALUES ('a1000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000002','Cliente ficticio','a1000000-0000-4000-8000-000000000001');
INSERT INTO public.lt6_cases(id,firm_id,client_id,title,specialty,owner_id)
 VALUES ('a1000000-0000-4000-8000-000000000004','a1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003','Expediente ficticio','otro','a1000000-0000-4000-8000-000000000001');
INSERT INTO public.lt7_events(id,firm_id,case_id,event_on,kind,summary,classification,created_by)
 VALUES ('a1000000-0000-4000-8000-000000000005','a1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000004','2026-07-10','notificacion','Notificación ficticia','administrativo','a1000000-0000-4000-8000-000000000001');
INSERT INTO public.lt6_deadlines(id,firm_id,case_id,title,trigger_on,due_on,rule_reference,created_by)
 VALUES ('a1000000-0000-4000-8000-000000000006','a1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000004','Término histórico ficticio','2026-07-10','2026-07-13','Control previo','a1000000-0000-4000-8000-000000000001');
