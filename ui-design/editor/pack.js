'use strict';

// 一轮预览按固定次序展示三张样卡。退出预览时丢弃进度，不写入布局。
class PackPreview {
    cards = ['rabbit','bear','cat'];
    collected = 0;
    pending = false;
    bonus = 0;
    repeats = 0;
    view = 'sealed';

    constructor(view = 'sealed') {
        if (view === 'album') this.view = view;
        if (this.cards.includes(view)) {
            this.collected = this.cards.indexOf(view);
            this.act('open');
        }
    }
    get remaining() { return this.cards.length + this.bonus - this.collected - this.repeats - Number(this.pending); }
    get nextCard() { return this.cards[(this.collected+this.repeats)%this.cards.length]; }
    get reviewing() { return this.cards.includes(this.view) && (!this.pending || this.view !== this.nextCard); }

    act(action) {
        if (action === 'open' && this.view === 'sealed' && this.remaining) {
            this.pending = true;
            this.view = this.nextCard;
        } else if (action === 'collect' && this.cards.includes(this.view)) {
            if (this.pending && !this.reviewing) {
                if (this.collected === this.cards.length) this.repeats++;
                else this.collected++;
                this.pending = false;
            }
            this.view = 'album';
        } else if (action === 'album') {
            this.view = 'album';
        } else if (action === 'packs' || action === 'next') {
            if (this.pending) this.view = this.nextCard;
            else if (this.remaining) this.view = 'sealed';
            else if (action === 'next') return 'home';
            else this.view = 'album';
        } else if (this.cards.slice(0,this.collected).includes(action)) {
            this.view = action;
        }
        return 'pack';
    }
}
if (typeof module !== 'undefined') module.exports = { PackPreview };
