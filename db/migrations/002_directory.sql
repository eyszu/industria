ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role ENUM('business','seeker') NOT NULL DEFAULT 'seeker' AFTER password_hash;

CREATE TABLE IF NOT EXISTS businesses (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  name        VARCHAR(120) NOT NULL,
  category    VARCHAR(60)  NOT NULL,
  city        VARCHAR(80)  NOT NULL,
  phone       VARCHAR(30)  NOT NULL,
  description TEXT         NOT NULL,
  UNIQUE KEY (user_id)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS listings (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  business_id INT UNSIGNED  NOT NULL,
  kind        ENUM('product','service') NOT NULL,
  name        VARCHAR(120)  NOT NULL,
  price       DECIMAL(12,2) NOT NULL,
  KEY (business_id)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS jobs (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  business_id INT UNSIGNED NOT NULL,
  title       VARCHAR(120) NOT NULL,
  salary      VARCHAR(80)  NOT NULL,
  description TEXT         NOT NULL,
  is_open     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (business_id)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS applications (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id     INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  message    TEXT         NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (job_id, user_id),
  KEY (user_id)
) ENGINE=Aria TRANSACTIONAL=1 DEFAULT CHARSET=utf8mb4;