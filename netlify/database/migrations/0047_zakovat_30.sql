-- The school requested 30 XP for Zakovat. Preserve the historical ledger;
-- all future placement awards use the same amount.
UPDATE xp_rules SET xp=30 WHERE code IN ('ZAKOVAT_1','ZAKOVAT_2','ZAKOVAT_3');
