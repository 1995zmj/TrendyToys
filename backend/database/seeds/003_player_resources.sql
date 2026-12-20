-- Generated from Resource.xlsx and WishSkin.xlsx. Catalog only, no player grants.
INSERT INTO game_items (item_id, name, point_price, enabled) VALUES
    ('resource.energy', '体力', 1, FALSE),
    ('resource.coin', '金币', 1, FALSE),
    ('resource.gem', '星钻', 1, FALSE),
    ('resource.packs', '月下星愿卡包', 1, FALSE),
    ('resource.toys', '雪绒兔玩偶', 1, FALSE),
    ('resource.cards', '雪绒兔卡片', 1, FALSE),
    ('resource.char001001', '霜蓝剑阵', 1, FALSE),
    ('resource.char001002', '红莲剑舞', 1, FALSE),
    ('resource.char001004', '破浪远航', 1, FALSE),
    ('resource.char001006', '浅湾拾贝', 1, FALSE),
    ('resource.char001092', '花灯夜游', 1, FALSE),
    ('resource.char003601', '银刃誓约', 1, FALSE),
    ('resource.char003602', '鎏金面纱', 1, FALSE),
    ('resource.char003603', '鸦羽之夜', 1, FALSE),
    ('resource.char003604', '暮色邀约', 1, FALSE),
    ('resource.char000701', '星幕低语', 1, FALSE),
    ('resource.char000706', '午夜酒会', 1, FALSE),
    ('resource.char000707', '暮光海岸', 1, FALSE),
    ('resource.char000708', '白蔷誓约', 1, FALSE)
ON DUPLICATE KEY UPDATE item_id = item_id;
