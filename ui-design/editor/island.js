'use strict';

// 仅用于交互预览。每轮从设计稿取棋盘和余额，所有操作都留在内存中。
class IslandPreview {
    chains = [['yarn','spool','scarf','toy'],['cotton','cloth','bow','plush']];
    orders = [];
    done = new Set();
    goals = [2,1,1,1];
    points = [0,0,0,0];
    claimed = new Set();
    options = [true,true,true];
    signed = false;
    refilled = false;
    guided = false;
    selected = null;
    reward = null;
    constructor(layout) {
        const get = (list,id) => list.find(x => x.id === id);
        const board = get(layout.workshop,'board').children;
        this.board = board.map(cell => {
            const item = cell.children[0];
            return item.hidden ? null : item.icon;
        });
        for (let i=0;i<3;i++) {
            const parts = get(layout.orders,'ticket'+i).children;
            this.orders.push({ icon:get(parts,'need'+i).icon, coins:Number(get(parts,'price'+i).text.replace(/\D/g,'')) });
        }
        const text = (parent,id) => get(get(layout.home,parent).children,id).text;
        const energy=text('stamina','energyValue').match(/\d+/g);
        [this.energy,this.max] = energy?.length===2 ? energy.map(Number) : [68,80];
        this.coins = Number(text('wallet','balance').replace(/\D/g,''));
    }
    move(from,to) {
        const a=this.board[from], b=this.board[to];
        if (!a || from===to || !Number.isInteger(to) || to<0 || to>=this.board.length) return;
        if (a!==b) {
            [this.board[from],this.board[to]]=[b,a];
            return b ? '已交换位置' : '已移动物品';
        }
        const chain = this.chains.find(c=>c.includes(a));
        const upgrade = chain?.[chain.indexOf(a)+1];
        if (!upgrade) return '已经是最高级，可以去交付订单';
        this.board[from]=null;
        this.board[to]=upgrade;
        this.points[1]++;
        return '合成成功！';
    }
    produce(type) {
        if (!this.energy) return 'energy';
        const i = this.board.indexOf(null);
        if (i<0) return '格子满了，先合成或交付订单';
        this.board[i]=type;
        this.points[0]++;
        this.energy--;
        return i;
    }
    submit(i) {
        if (this.done.has(i)) return '已交付';
        const order=this.orders[i], slot=this.board.indexOf(order.icon);
        if (slot<0) return 'workshop';
        this.board[slot]=null;
        this.done.add(i);
        this.points[2]++;
        this.coins+=order.coins;
        this.reward={ message:'订单已交付',coins:order.coins };
        return 'reward';
    }
    receive(type,index) {
        if (this.energy>=this.max) return '体力已满，先去工坊使用吧';
        let amount,message;
        if (type==='claim') {
            if (this.claimed.has(index)) return '奖励已领取';
            if (this.points[index]<this.goals[index]) return ['workshop','workshop','orders','packs'][index];
            this.claimed.add(index);
            amount=[5,5,10,10][index];
            message='任务完成';
        } else if (type==='sign') {
            if (this.signed) return '今天已经签过到了';
            this.signed=true;
            amount=10;
            message='已连续签到 3 天';
        } else {
            if (this.refilled) return '今日补给已领取';
            this.refilled=true;
            amount=10;
            message='补给已领取';
        }
        amount=Math.min(this.max-this.energy,amount);
        this.energy+=amount;
        this.reward={message,amount};
        return 'reward';
    }
}
if (typeof module !== 'undefined') module.exports = { IslandPreview };
