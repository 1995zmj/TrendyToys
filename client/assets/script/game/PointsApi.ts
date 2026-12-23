import { NetworkError, type NetworkManager } from '../network/NetworkManager';
import { readBalance, type PlayerSession } from './AuthService';

export interface PointsEntry {
    ledger_id: string;
    delta: number;
    balance_before: number;
    balance_after: number;
    created_at: string;
    reason: string;
}

export interface PointsPage {
    balance: number;
    items: PointsEntry[];
    next_before: string | null;
}

const LIMIT = 5;
const MAX_ID = '18446744073709551615';

// API 保留原有无符号 64 位十进制游标范围。按位数和字典序比较，避免转成 Number 后丢失精度。
function validId(id: string): boolean {
    return typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id)
        && (id.length < MAX_ID.length || id <= MAX_ID);
}

function check(valid: unknown): asserts valid {
    if (!valid) throw new NetworkError('response', 'INVALID_RESPONSE');
}

// 旧流水可能没有原因。保留完整文本，换行和制表符按一个空格展示。
function readReason(value: unknown): string {
    if (typeof value !== 'string') return '';
    return value.replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim();
}

export class PointsApi {
    constructor(
        private readonly net: Pick<NetworkManager, 'get'>,
        private readonly session: Pick<PlayerSession, 'token'>,
    ) {}

    async history(before?: string): Promise<PointsPage> {
        if (before !== undefined && !validId(before)) throw new NetworkError('config', 'INVALID_REQUEST');
        const path = '/v1/points/history?limit=' + LIMIT + (before ? '&before=' + before : '');
        const data = await this.net.get<PointsPage>(path, { token: this.session.token });
        check(readBalance(data?.balance) !== undefined && Array.isArray(data.items) && data.items.length <= LIMIT);

        const items: PointsEntry[] = [];
        let previous = before;
        for (const row of data.items) {
            check(validId(row?.ledger_id));
            const { ledger_id, delta, balance_before, balance_after, created_at } = row;
            check(!previous || ledger_id.length < previous.length
                || (ledger_id.length === previous.length && ledger_id < previous));
            check(readBalance(balance_before) !== undefined && readBalance(balance_after) !== undefined
                && delta !== 0 && delta === balance_after - balance_before);
            check(typeof created_at === 'string' && Number.isFinite(Date.parse(created_at))
                && new Date(created_at).toISOString() === created_at);
            items.push({ ledger_id, delta, balance_before, balance_after, created_at, reason: readReason(row.reason) });
            previous = ledger_id;
        }
        check(data.next_before === null || (items.length === LIMIT && data.next_before === previous));
        // 翻页时仍返回当前余额，不能用历史记录的变动后余额替代。
        return { balance: data.balance, items, next_before: data.next_before };
    }
}
