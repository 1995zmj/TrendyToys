// 离线资源索引。用 npm run catalog 更新。
const themes = [
  {
    "id": "moontide",
    "name": "月潮星愿",
    "pages": [
      {
        "id": "login",
        "name": "登录页",
        "cover": "art/landscape.png",
        "images": [
          {
            "name": "汐月 · 竖屏原画",
            "file": "themes/moontide/pages/login/art/portrait.png",
            "shared": false,
            "width": 941,
            "height": 1672
          },
          {
            "name": "汐月 · 横屏原画",
            "file": "themes/moontide/pages/login/art/landscape.png",
            "shared": false,
            "width": 1672,
            "height": 941
          },
          {
            "name": "潮玩造物屋 · 透明标题",
            "file": "themes/moontide/pages/login/art/title.png",
            "shared": false,
            "width": 2172,
            "height": 724
          },
          {
            "name": "快捷入口圆底",
            "file": "themes/moontide/shared/buttons/controls-round.png",
            "shared": true,
            "width": 160,
            "height": 160
          },
          {
            "name": "主按钮底图",
            "file": "themes/moontide/shared/buttons/nine-enter.png",
            "shared": true,
            "width": 74,
            "height": 74
          },
          {
            "name": "隐藏界面",
            "file": "themes/moontide/shared/icons/icon-eye.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "玩偶",
            "file": "themes/moontide/shared/icons/icon-doll.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "前进箭头",
            "file": "themes/moontide/shared/decorations/decoration-arrows.png",
            "shared": true,
            "width": 160,
            "height": 112
          }
        ]
      },
      {
        "id": "home",
        "name": "主界面",
        "cover": "art/landscape.png",
        "images": [
          {
            "name": "横屏原画",
            "file": "themes/moontide/pages/home/art/landscape.png",
            "shared": false,
            "width": 1672,
            "height": 941
          },
          {
            "name": "横屏边缘遮罩",
            "file": "themes/moontide/pages/home/slices/overlay/overlay-shade-landscape.png",
            "shared": false,
            "width": 1920,
            "height": 1080
          },
          {
            "name": "竖屏原画",
            "file": "themes/moontide/pages/home/art/portrait.png",
            "shared": false,
            "width": 941,
            "height": 1672
          },
          {
            "name": "竖屏边缘遮罩",
            "file": "themes/moontide/pages/home/slices/overlay/overlay-shade-portrait.png",
            "shared": false,
            "width": 750,
            "height": 1334
          },
          {
            "name": "汐月头像",
            "file": "themes/moontide/pages/home/slices/art/art-avatar.png",
            "shared": false,
            "width": 216,
            "height": 216
          },
          {
            "name": "头像金边",
            "file": "themes/moontide/pages/home/slices/decoration/decoration-frame.png",
            "shared": false,
            "width": 162,
            "height": 162
          },
          {
            "name": "经验条填充",
            "file": "themes/moontide/pages/home/slices/controls/controls-progress.png",
            "shared": false,
            "width": 64,
            "height": 5
          },
          {
            "name": "经验条底槽",
            "file": "themes/moontide/pages/home/slices/controls/controls-track.png",
            "shared": false,
            "width": 64,
            "height": 5
          },
          {
            "name": "资源栏底板 · 高 44",
            "file": "themes/moontide/pages/home/slices/controls/nine-wallet-44.png",
            "shared": false,
            "width": 98,
            "height": 76
          },
          {
            "name": "体力",
            "file": "themes/moontide/pages/home/slices/icons/icon-energy.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "资源补充",
            "file": "themes/moontide/pages/home/slices/controls/controls-plus.png",
            "shared": false,
            "width": 108,
            "height": 108
          },
          {
            "name": "金币",
            "file": "themes/moontide/pages/home/slices/icons/icon-coin.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "星钻",
            "file": "themes/moontide/shared/icons/icon-gem.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "公告渐隐底",
            "file": "themes/moontide/pages/home/slices/decoration/decoration-notice.png",
            "shared": false,
            "width": 512,
            "height": 39
          },
          {
            "name": "公告标签",
            "file": "themes/moontide/pages/home/slices/controls/nine-event-tag.png",
            "shared": false,
            "width": 62,
            "height": 62
          },
          {
            "name": "快捷入口圆底",
            "file": "themes/moontide/shared/buttons/controls-round.png",
            "shared": true,
            "width": 160,
            "height": 160
          },
          {
            "name": "主按钮底图",
            "file": "themes/moontide/shared/buttons/nine-enter.png",
            "shared": true,
            "width": 74,
            "height": 74
          },
          {
            "name": "底栏分隔线",
            "file": "themes/moontide/pages/home/slices/decoration/decoration-divider.png",
            "shared": false,
            "width": 960,
            "height": 1
          },
          {
            "name": "公告",
            "file": "themes/moontide/pages/home/slices/icons/icon-bell.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "邮件",
            "file": "themes/moontide/pages/home/slices/icons/icon-mail.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "设置",
            "file": "themes/moontide/pages/home/slices/icons/icon-settings.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "菜单",
            "file": "themes/moontide/pages/home/slices/icons/icon-menu.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "我的小屋",
            "file": "themes/moontide/pages/home/slices/icons/icon-home.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "好友",
            "file": "themes/moontide/pages/home/slices/icons/icon-friends.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "公会",
            "file": "themes/moontide/pages/home/slices/icons/icon-guild.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "每日签到",
            "file": "themes/moontide/pages/home/slices/icons/icon-calendar.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "星语",
            "file": "themes/moontide/pages/home/slices/icons/icon-chat.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "亲密度",
            "file": "themes/moontide/pages/home/slices/icons/icon-heart.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "订单",
            "file": "themes/moontide/pages/home/slices/icons/icon-order.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "通行证",
            "file": "themes/moontide/pages/home/slices/icons/icon-pass.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "限时礼包",
            "file": "themes/moontide/pages/home/slices/icons/icon-gift.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "隐藏界面",
            "file": "themes/moontide/shared/icons/icon-eye.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "祈愿",
            "file": "themes/moontide/pages/home/slices/icons/icon-gacha.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "玩偶",
            "file": "themes/moontide/shared/icons/icon-doll.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "背包",
            "file": "themes/moontide/pages/home/slices/icons/icon-bag.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "开包",
            "file": "themes/moontide/pages/home/slices/icons/icon-pack.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "图鉴",
            "file": "themes/moontide/pages/home/slices/icons/icon-book.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "任务",
            "file": "themes/moontide/pages/home/slices/icons/icon-task.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "成就",
            "file": "themes/moontide/pages/home/slices/icons/icon-trophy.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "活动",
            "file": "themes/moontide/pages/home/slices/icons/icon-event.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "商店",
            "file": "themes/moontide/pages/home/slices/icons/icon-shop.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "合成工坊",
            "file": "themes/moontide/pages/home/slices/icons/icon-workshop.png",
            "shared": false,
            "width": 128,
            "height": 128
          },
          {
            "name": "提醒红点",
            "file": "themes/moontide/pages/home/slices/controls/controls-alert.png",
            "shared": false,
            "width": 52,
            "height": 52
          },
          {
            "name": "数字角标底",
            "file": "themes/moontide/pages/home/slices/controls/controls-count.png",
            "shared": false,
            "width": 100,
            "height": 88
          },
          {
            "name": "角色星级",
            "file": "themes/moontide/pages/home/slices/decoration/decoration-star.png",
            "shared": false,
            "width": 80,
            "height": 80
          },
          {
            "name": "星级尾线",
            "file": "themes/moontide/pages/home/slices/decoration/decoration-trail.png",
            "shared": false,
            "width": 82,
            "height": 1
          },
          {
            "name": "前进箭头",
            "file": "themes/moontide/shared/decorations/decoration-arrows.png",
            "shared": true,
            "width": 160,
            "height": 112
          },
          {
            "name": "月下星愿 · 无字活动图",
            "file": "themes/moontide/pages/home/slices/art/art-banner-1.png",
            "shared": false,
            "width": 640,
            "height": 296
          },
          {
            "name": "星织之约 · 无字活动图",
            "file": "themes/moontide/pages/home/slices/art/art-banner-2.png",
            "shared": false,
            "width": 640,
            "height": 296
          },
          {
            "name": "星夜工坊 · 无字活动图",
            "file": "themes/moontide/pages/home/slices/art/art-banner-3.png",
            "shared": false,
            "width": 640,
            "height": 296
          },
          {
            "name": "活动角标底",
            "file": "themes/moontide/pages/home/slices/controls/nine-time-tag.png",
            "shared": false,
            "width": 70,
            "height": 70
          },
          {
            "name": "轮播选中",
            "file": "themes/moontide/pages/home/slices/controls/controls-current.png",
            "shared": false,
            "width": 96,
            "height": 40
          },
          {
            "name": "轮播未选中",
            "file": "themes/moontide/pages/home/slices/controls/controls-dot.png",
            "shared": false,
            "width": 40,
            "height": 40
          },
          {
            "name": "弹窗底板",
            "file": "themes/moontide/shared/dialog/nine-panel.png",
            "shared": true,
            "width": 86,
            "height": 86,
            "component": "CommonDialog"
          },
          {
            "name": "弹窗主按钮",
            "file": "themes/moontide/shared/dialog/nine-primary.png",
            "shared": true,
            "width": 68,
            "height": 68,
            "component": "CommonDialog"
          },
          {
            "name": "弹窗次按钮",
            "file": "themes/moontide/shared/dialog/nine-secondary.png",
            "shared": true,
            "width": 68,
            "height": 68,
            "component": "CommonDialog"
          },
          {
            "name": "弹窗关闭",
            "file": "themes/moontide/shared/dialog/dialog-close.png",
            "shared": true,
            "width": 124,
            "height": 124,
            "component": "CommonDialog"
          },
          {
            "name": "弹窗暗幕",
            "file": "themes/moontide/shared/dialog/dialog-scrim.png",
            "shared": true,
            "width": 32,
            "height": 32,
            "component": "CommonDialog"
          },
          {
            "name": "标题分隔线",
            "file": "themes/moontide/shared/dialog/dialog-title-line.png",
            "shared": true,
            "width": 384,
            "height": 1,
            "component": "CommonDialog"
          },
          {
            "name": "资源栏底板 · 高 48",
            "file": "themes/moontide/pages/home/slices/controls/nine-wallet-48.png",
            "shared": false,
            "width": 102,
            "height": 80
          }
        ]
      },
      {
        "id": "hotupdate",
        "name": "热更新",
        "cover": "art/landscape.png",
        "images": [
          {
            "name": "竖屏星海",
            "file": "themes/moontide/pages/hotupdate/art/portrait.png",
            "shared": false,
            "width": 941,
            "height": 1672
          },
          {
            "name": "横屏星海",
            "file": "themes/moontide/pages/hotupdate/art/landscape.png",
            "shared": false,
            "width": 1672,
            "height": 941
          },
          {
            "name": "潮玩造物屋 · 启动标志",
            "file": "themes/moontide/pages/hotupdate/slices/decoration/brand.png",
            "shared": false,
            "width": 756,
            "height": 252
          },
          {
            "name": "底部夜色",
            "file": "themes/moontide/pages/hotupdate/slices/overlay/shade.png",
            "shared": false,
            "width": 8,
            "height": 512
          },
          {
            "name": "横屏文字衬底",
            "file": "themes/moontide/pages/hotupdate/slices/overlay/veil.png",
            "shared": false,
            "width": 512,
            "height": 8
          },
          {
            "name": "星轨底槽",
            "file": "themes/moontide/pages/hotupdate/slices/controls/rail.png",
            "shared": false,
            "width": 64,
            "height": 8
          },
          {
            "name": "星轨进度",
            "file": "themes/moontide/pages/hotupdate/slices/controls/stream.png",
            "shared": false,
            "width": 512,
            "height": 8
          },
          {
            "name": "进度指示星",
            "file": "themes/moontide/pages/hotupdate/slices/decoration/spark.png",
            "shared": false,
            "width": 136,
            "height": 136
          },
          {
            "name": "提示标题星饰",
            "file": "themes/moontide/pages/hotupdate/slices/decoration/flourish.png",
            "shared": false,
            "width": 852,
            "height": 60
          },
          {
            "name": "主按钮底图",
            "file": "themes/moontide/shared/buttons/nine-enter.png",
            "shared": true,
            "width": 74,
            "height": 74
          },
          {
            "name": "前进箭头",
            "file": "themes/moontide/shared/decorations/decoration-arrows.png",
            "shared": true,
            "width": 160,
            "height": 112
          }
        ]
      },
      {
        "id": "gacha",
        "name": "祈愿",
        "cover": "../../shared/wish/wish-station.png",
        "images": [
          {
            "name": "隐藏界面",
            "file": "themes/moontide/shared/icons/icon-eye.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "星钻",
            "file": "themes/moontide/shared/icons/icon-gem.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "星海车站",
            "file": "themes/moontide/shared/wish/wish-station.png",
            "shared": true,
            "width": 1672,
            "height": 941
          },
          {
            "name": "四角星",
            "file": "themes/moontide/shared/wish/prayer-star.png",
            "shared": true,
            "width": 64,
            "height": 64
          },
          {
            "name": "扁平按钮",
            "file": "themes/moontide/shared/wish/prayer-flat.png",
            "shared": true,
            "width": 74,
            "height": 74
          },
          {
            "name": "夜色渐变",
            "file": "themes/moontide/shared/wish/prayer-fade.png",
            "shared": true,
            "width": 256,
            "height": 32
          }
        ]
      },
      {
        "id": "book",
        "name": "人物图鉴",
        "cover": "../../shared/wish/wish-station.png",
        "images": [
          {
            "name": "隐藏界面",
            "file": "themes/moontide/shared/icons/icon-eye.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "星钻",
            "file": "themes/moontide/shared/icons/icon-gem.png",
            "shared": true,
            "width": 128,
            "height": 128
          },
          {
            "name": "星海车站",
            "file": "themes/moontide/shared/wish/wish-station.png",
            "shared": true,
            "width": 1672,
            "height": 941
          },
          {
            "name": "四角星",
            "file": "themes/moontide/shared/wish/prayer-star.png",
            "shared": true,
            "width": 64,
            "height": 64
          },
          {
            "name": "扁平按钮",
            "file": "themes/moontide/shared/wish/prayer-flat.png",
            "shared": true,
            "width": 74,
            "height": 74
          },
          {
            "name": "夜色渐变",
            "file": "themes/moontide/shared/wish/prayer-fade.png",
            "shared": true,
            "width": 256,
            "height": 32
          }
        ]
      }
    ],
    "shared": [
      {
        "name": "快捷入口圆底",
        "file": "buttons/controls-round.png"
      },
      {
        "name": "主按钮底图",
        "file": "buttons/nine-enter.png"
      },
      {
        "name": "隐藏界面",
        "file": "icons/icon-eye.png"
      },
      {
        "name": "玩偶",
        "file": "icons/icon-doll.png"
      },
      {
        "name": "前进箭头",
        "file": "decorations/decoration-arrows.png"
      },
      {
        "name": "弹窗底板",
        "file": "dialog/nine-panel.png",
        "component": "CommonDialog"
      },
      {
        "name": "弹窗主按钮",
        "file": "dialog/nine-primary.png",
        "component": "CommonDialog"
      },
      {
        "name": "弹窗次按钮",
        "file": "dialog/nine-secondary.png",
        "component": "CommonDialog"
      },
      {
        "name": "弹窗关闭",
        "file": "dialog/dialog-close.png",
        "component": "CommonDialog"
      },
      {
        "name": "弹窗暗幕",
        "file": "dialog/dialog-scrim.png",
        "component": "CommonDialog"
      },
      {
        "name": "标题分隔线",
        "file": "dialog/dialog-title-line.png",
        "component": "CommonDialog"
      },
      {
        "name": "星钻",
        "file": "icons/icon-gem.png"
      },
      {
        "name": "星海车站",
        "file": "wish/wish-station.png"
      },
      {
        "name": "夜色渐变",
        "file": "wish/prayer-fade.png"
      },
      {
        "name": "四角星",
        "file": "wish/prayer-star.png"
      },
      {
        "name": "扁平按钮",
        "file": "wish/prayer-flat.png"
      }
    ]
  }
];
