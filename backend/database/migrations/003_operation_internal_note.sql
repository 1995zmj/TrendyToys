-- 仅用于尚无 internal_note 的 game_operations。原 reason 保留在后台。
-- NULL 表示旧记录未区分公开原因和内部备注，禁止批量回填为空字符串。
ALTER TABLE game_operations
    ADD COLUMN internal_note VARCHAR(500) NULL DEFAULT NULL AFTER reason;
