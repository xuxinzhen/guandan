const core = require('../miniprogram/utils/core.js');
const { GameEngine } = require('../miniprogram/utils/gameEngine.js');
let engine;
let targetRound = 2;
let acted = {};
const st0 = () => engine.getState();
engine = new GameEngine({ playerName: 'T', difficulty: 'medium', enableTribute: true, startingLevel: 2, speed: 0.002 }, (state) => onState(state));
function onState(state) {
  if (!engine || engine.destroyed) return;
  if (state.phase === 'match_over' || state.phase === 'round_over') {
    if (state.phase === 'match_over') { console.log('match over', state.lastRoundResult); engine.destroy(); return; }
    if (state.roundNumber === 2) { console.log('round2 over, stopping'); engine.destroy(); return; }
    const token = 'ro:' + state.roundNumber;
    if (!acted[token]) { acted[token] = 1; setTimeout(() => engine.nextRound(), 5); }
    return;
  }
  if (state.phase === 'tribute') {
    const t = state.tribute;
    if (!t || t.resisted) return;
    const req = t.requirements.find(r => r.fromSeat === 0 && r.status === 'waiting_tribute');
    const allT = t.requirements.every(r => r.tributeCard !== undefined);
    const ret = allT ? t.requirements.find(r => r.toSeat === 0 && r.status === 'waiting_return') : null;
    if (req || ret) {
      const token = 'tr:' + state.roundNumber + ':' + (req ? 't' : 'r') + ':' + t.requirements.map(r => r.status).join(',');
      if (acted[token]) return; acted[token] = 1;
      const ids = req ? core.getEligibleTributeCardIds(state.myHand, state.currentLevelRank) : core.getEligibleReturnCardIds(state.myHand, state.currentLevelRank);
      setTimeout(() => { const r = engine.tributeAction(ids[0]); if (!r.ok) console.log('tribute fail', r.error); }, 3);
    }
    return;
  }
  if (state.phase === 'playing' && state.currentTurn === 0) {
    const token = 'play:' + state.roundNumber + ':' + state.playedCardCount + ':' + state.passCountSinceLastPlay + ':' + state.finishOrder.length + ':' + state.seats.map(s => s.cardCount).join(',');
    if (acted[token]) return; acted[token] = 1;
    setTimeout(() => {
      const st = engine.getState();
      if (st.phase !== 'playing' || st.currentTurn !== 0) { console.log('human turn skipped due to state change'); return; }
      const isLeading = st.lastCombo === null || st.lastComboSeat === 0;
      const seatCardCounts = {}; const seatFinished = {};
      for (let i = 0; i < 4; i++) { seatCardCounts[i] = st.seats[i].cardCount; seatFinished[i] = st.seats[i].finishedOrder !== null; }
      const hints = core.getSmartHints({ seat: 0, hand: st.myHand, levelRank: st.currentLevelRank, lastCombo: isLeading ? null : st.lastCombo, lastComboSeat: isLeading ? null : st.lastComboSeat, seatCardCounts, seatFinished, remainingRankCounts: st.remainingRankCounts });
      let r;
      if (hints.length === 0) {
        if (isLeading) { console.log('ERROR no hint while leading', st.myHand.map(c => c.id)); process.exit(1); }
        r = engine.pass();
      } else {
        const pick = hints[0];
        r = engine.playCards(pick.combo.cards.map(c => c.id));
      }
      if (!r.ok) { console.log('ACTION FAILED', r.error); process.exit(1); }
    }, 3);
  }
}
setTimeout(() => { try { onState(engine.getState()); } catch (e) { console.error(e); } }, 1);
process.on('beforeExit', () => {
  const st = engine.getState();
  console.log('BEFOREEXIT phase', st.phase, 'round', st.roundNumber, 'turn', st.currentTurn, 'hand', st.myHand.length, 'seats', st.seats.map(s => `${s.occupiedBy}:${s.cardCount}:f${s.finishedOrder}:m${s.isManaged}`).join(' | '), 'lastAction', JSON.stringify(st.seats.map(s => s.lastAction && s.lastAction.type)));
});
setInterval(() => { const st = engine.getState(); console.log('[tick]', st.phase, st.roundNumber, st.currentTurn, st.seats.map(s=>s.cardCount).join('/')); }, 1000).unref();
