ALTER TABLE businesses ADD COLUMN IF NOT EXISTS public_id CHAR(36) NULL AFTER id;
-- Random (version 4) UUIDs for existing rows. MariaDB's UUID() is predictable.
UPDATE businesses SET public_id = LOWER(CONCAT(HEX(RANDOM_BYTES(4)), '-', HEX(RANDOM_BYTES(2)), '-4',
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', SUBSTR('89ab', 1 + FLOOR(RAND() * 4), 1),
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', HEX(RANDOM_BYTES(6)))) WHERE public_id IS NULL;
ALTER TABLE businesses MODIFY public_id CHAR(36) NOT NULL, ADD UNIQUE KEY IF NOT EXISTS businesses_public_id (public_id);

ALTER TABLE listings ADD COLUMN IF NOT EXISTS public_id CHAR(36) NULL AFTER id;
-- Random (version 4) UUIDs for existing rows. MariaDB's UUID() is predictable.
UPDATE listings SET public_id = LOWER(CONCAT(HEX(RANDOM_BYTES(4)), '-', HEX(RANDOM_BYTES(2)), '-4',
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', SUBSTR('89ab', 1 + FLOOR(RAND() * 4), 1),
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', HEX(RANDOM_BYTES(6)))) WHERE public_id IS NULL;
ALTER TABLE listings MODIFY public_id CHAR(36) NOT NULL, ADD UNIQUE KEY IF NOT EXISTS listings_public_id (public_id);

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS public_id CHAR(36) NULL AFTER id;
-- Random (version 4) UUIDs for existing rows. MariaDB's UUID() is predictable.
UPDATE jobs SET public_id = LOWER(CONCAT(HEX(RANDOM_BYTES(4)), '-', HEX(RANDOM_BYTES(2)), '-4',
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', SUBSTR('89ab', 1 + FLOOR(RAND() * 4), 1),
  SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', HEX(RANDOM_BYTES(6)))) WHERE public_id IS NULL;
ALTER TABLE jobs MODIFY public_id CHAR(36) NOT NULL, ADD UNIQUE KEY IF NOT EXISTS jobs_public_id (public_id);

