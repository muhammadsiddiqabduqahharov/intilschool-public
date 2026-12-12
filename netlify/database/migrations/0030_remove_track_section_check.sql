DO $$ 
DECLARE
    r record;
BEGIN
    FOR r IN 
        SELECT conname 
        FROM pg_constraint 
        WHERE conrelid = 'classes'::regclass 
        AND contype = 'c' 
        AND pg_get_constraintdef(oid) LIKE '%EXACT%'
        AND pg_get_constraintdef(oid) LIKE '%NATURAL%'
        AND pg_get_constraintdef(oid) LIKE '%section%'
    LOOP
        EXECUTE 'ALTER TABLE classes DROP CONSTRAINT IF EXISTS ' || quote_ident(r.conname);
    END LOOP;
END $$;
