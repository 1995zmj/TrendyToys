'use strict';

const layout = 'Layout/';
const download = layout + 'downloadCard/';
const confirm = layout + 'confirmCard/';
const retry = layout + 'retryCard/';

module.exports = {
    HotUpdateBinding: {
        layout: 'Layout',
        background: layout + 'Background',
        glow: layout + 'Background/wishGlow',
        shade: layout + 'shade',
        promptShade: layout + 'promptShade',
        version: 'Label:' + layout + 'version',
        brand: layout + 'brand',
        download: layout + 'downloadCard',
        status: 'Label:' + download + 'status',
        percent: 'Label:' + download + 'percent',
        hint: 'Label:' + download + 'hint',
        track: 'UITransform:' + download + 'barBg',
        fill: download + 'barBg/barFill',
        pin: download + 'barBg/progressPin',
        confirm: layout + 'confirmCard',
        confirmDesc: 'Label:' + confirm + 'confirmDesc',
        updateBtn: confirm + 'updateBtn',
        retry: layout + 'retryCard',
        retryTitle: 'Label:' + retry + 'title',
        retryText: 'Label:' + retry + 'retryBtn/Text',
        retryDesc: 'Label:' + retry + 'retryDesc',
        retryBtn: retry + 'retryBtn',
    },
};
