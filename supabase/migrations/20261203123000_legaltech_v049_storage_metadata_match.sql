BEGIN;

-- The signed-in download must agree with validated document metadata, using
-- the size and MIME recorded by Storage (not user_metadata supplied by a client).
-- Keep the vendor schema intact and retain all other existing policies.
CREATE POLICY lt49_private_object_match ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (bucket_id <> '777-legaltech-v06' OR EXISTS (
  SELECT 1 FROM public.lt6_documents d
  WHERE d.object_path=storage.objects.name
    AND storage.objects.metadata->>'size'=d.size_bytes::text
    AND storage.objects.metadata->>'mimetype'=d.mime_type
 ));

COMMIT;
