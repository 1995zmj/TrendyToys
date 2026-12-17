// 坐标取自设计画布的左上角，图片和按钮以中心点定位。
const loginLayouts = {
    portrait: {
        width: 750, height: 1334, center: 375,
        titleY: 159, titleWidth: 555,
        loginY: 1114, buttonWidth: 456, buttonHeight: 96, font: 36,
        noteSize: 22, eyeInset: 56, versionInset: 30,
    },
    landscape: {
        width: 1920, height: 1080, center: 447,
        titleY: 368, titleWidth: 705,
        loginY: 628, buttonWidth: 430, buttonHeight: 90, font: 34,
        noteSize: 21, eyeInset: 66, versionInset: 48,
    },
};
if (typeof module !== 'undefined') module.exports = loginLayouts;
