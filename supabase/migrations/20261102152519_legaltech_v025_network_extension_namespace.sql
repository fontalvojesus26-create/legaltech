BEGIN;
DO $$BEGIN IF EXISTS(SELECT 1 FROM net.http_request_queue)OR EXISTS(SELECT 1 FROM lt_private.lt25_runs WHERE status IN('en_cola','consultando'))THEN RAISE EXCEPTION 'Hay tareas en curso; no se cambia la extensión';END IF;IF EXISTS(SELECT 1 FROM net._http_response n WHERE NOT EXISTS(SELECT 1 FROM lt_private.lt25_runs r WHERE r.net_request_id=n.id))THEN RAISE EXCEPTION 'Hay recibos de otro servicio; requiere revisión';END IF;END $$;
UPDATE lt_private.lt25_runs r SET summary=r.summary||jsonb_build_object('transport_http',n.status_code,'transport_received_at',n.created)FROM net._http_response n WHERE n.id=r.net_request_id;
DROP EXTENSION pg_net;
CREATE EXTENSION pg_net WITH SCHEMA extensions;
SELECT setval(pg_get_serial_sequence('net.http_request_queue','id')::regclass,GREATEST(coalesce((SELECT max(net_request_id)FROM lt_private.lt25_runs),0)+1,1),false);
COMMIT;
