CREATE TABLE IF NOT EXISTS users (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name              VARCHAR(80)  NOT NULL,
  email             VARCHAR(190) NOT NULL UNIQUE,
  password_hash     VARCHAR(255) NOT NULL,
  is_verified       TINYINT(1)   NOT NULL DEFAULT 0,
  verify_token      CHAR(64)     NULL UNIQUE,
  verification_link VARCHAR(500) NULL,
  verify_expires_at DATETIME     NULL,
  verified_at       DATETIME     NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  id         CHAR(64)     PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  expires_at DATETIME     NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS blog (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  title      VARCHAR(160) NOT NULL,
  body       TEXT         NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (user_id),
  KEY (created_at)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;
-- Aria has no foreign keys or transactions; the app only inserts a verified user's id.
CREATE TABLE IF NOT EXISTS blog (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  title      VARCHAR(160) NOT NULL,
  body       TEXT         NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (user_id),
  KEY (created_at)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;
