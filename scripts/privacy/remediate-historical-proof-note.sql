BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '20s';
DO $repair$
DECLARE r record; affected integer; matches integer; markers integer; replacement text;
BEGIN
 IF (SELECT count(*) FROM public."OperationCommercialOrder"
     WHERE notes ~* 'payment[-_]?proofs|payments/') <> 1 THEN
   RAISE EXCEPTION 'Unexpected remediation scope';
 END IF;
 SELECT co.id,co.notes,o.id AS order_id,o."paymentProofUrl" AS proof
 INTO STRICT r FROM public."OperationCommercialOrder" co
 JOIN public."Order" o ON o.id=co."sourceId"
 WHERE co."sourceType"='checkout' AND co.notes ~* 'payment[-_]?proofs|payments/'
 FOR UPDATE OF co,o;
 SELECT count(*) FILTER (WHERE line='paymentReference:'||r.proof),
        count(*) FILTER (WHERE line ~* 'payment[-_]?proofs|payments/'),
        string_agg(line,E'\n' ORDER BY ord) FILTER (WHERE line IS DISTINCT FROM 'paymentReference:'||r.proof)
 INTO matches,markers,replacement
 FROM unnest(string_to_array(r.notes,E'\n')) WITH ORDINALITY AS lines(line,ord);
 IF r.proof IS NULL OR matches<>1 OR markers<>1 OR replacement IS NULL OR btrim(replacement)='' THEN
   RAISE EXCEPTION 'Ambiguous reference or missing legitimate note';
 END IF;
 UPDATE public."OperationCommercialOrder" SET notes=replacement
 WHERE id=r.id AND notes=r.notes
 AND EXISTS(SELECT 1 FROM public."Order" WHERE id=r.order_id AND "paymentProofUrl"=r.proof);
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>1 OR NOT EXISTS(SELECT 1 FROM public."OperationCommercialOrder" WHERE id=r.id AND notes=replacement)
 OR NOT EXISTS(SELECT 1 FROM public."Order" WHERE id=r.order_id AND "paymentProofUrl"=r.proof) THEN
   RAISE EXCEPTION 'Remediation verification failed';
 END IF;
END $repair$;
SELECT count(*) AS remaining_operational_markers FROM public."OperationCommercialOrder" WHERE notes ~* 'payment[-_]?proofs|payments/';
COMMIT;
