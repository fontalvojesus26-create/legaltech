CREATE OR REPLACE FUNCTION public.lt11_import_summary()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $summary$
  WITH available_documents AS (
    SELECT firm_id, case_id, document_kind
    FROM public.lt11_judgments
    WHERE storage_status = 'disponible'
  ),
  cases_with_sentence AS (
    SELECT DISTINCT firm_id, case_id
    FROM available_documents
    WHERE document_kind = 'sentencia'
  )
  SELECT jsonb_build_object(
    'visible_cases', (SELECT count(*) FROM public.lt11_case_registry),
    'with_full_docket', (SELECT count(*) FROM public.lt11_case_registry WHERE cardinality(dockets) > 0),
    'judgments', (SELECT count(*) FROM available_documents WHERE document_kind = 'sentencia'),
    'documents', (SELECT count(*) FROM available_documents),
    'pending', (
      SELECT count(*)
      FROM public.lt11_case_registry AS registry
      WHERE NOT EXISTS (
        SELECT 1
        FROM cases_with_sentence AS filed
        WHERE filed.firm_id = registry.firm_id AND filed.case_id = registry.case_id
      )
    )
  );
$summary$;
