export const GameEvents = {
    READY: 'game:ready',
    PLAYER_LOGIN: 'player:login',
    PLAYER_LOGOUT: 'player:logout',
    SCORE_CHANGED: 'score:changed',
} as const;

export type GameEventName = (typeof GameEvents)[keyof typeof GameEvents];
