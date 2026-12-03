-- The web vault picker stores Lucide icon names in vaults.emoji.
-- Some names (for example, GraduationCap) exceed the legacy varchar(10) limit.
ALTER TABLE vaults
  ALTER COLUMN emoji TYPE TEXT;
