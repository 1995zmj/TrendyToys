CREATE TABLE IF NOT EXISTS game_admins (
    admin_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    auth_uid VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    role ENUM('owner', 'operator', 'viewer') NOT NULL DEFAULT 'viewer',
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    per_grant_limit INT UNSIGNED NOT NULL DEFAULT 0,
    daily_grant_limit INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (admin_id),
    UNIQUE KEY uq_admin_auth (auth_uid),
    CONSTRAINT chk_admin_limits CHECK (daily_grant_limit >= per_grant_limit)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
