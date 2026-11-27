-- Local development only: a second database for the PHPUnit integration tests.
CREATE DATABASE IF NOT EXISTS bakery_test CHARACTER SET utf8mb4 COLLATE utf8mb4_czech_ci;
GRANT ALL PRIVILEGES ON bakery_test.* TO 'bakery'@'%';
FLUSH PRIVILEGES;
