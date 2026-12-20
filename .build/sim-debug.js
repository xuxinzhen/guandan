const core = require('../miniprogram/utils/core.js');
const { GameEngine } = require('../miniprogram/utils/gameEngine.js');

function runMatch(difficulty, enableTribute, startingLevel, maxRounds) {
  return new Promise((resolve, reject) => {
    let rounds = 0;
    let lastPhase = '';
    let actions = 0;
    let engine;
    const seen = { tributeRounds: 0, passes: 0, plays: 0, bombs: 0, jiefeng: 0 };

    const act = (state) => { console.log('ACT', state.phase, state.currentTurn, 'engine?', !!engine);
      if (!engine || engine.destroyed) return;
      if (state.phase === 'match_over') {
        engine.destroy();
        resolve({ rounds, actions, seen, finalLevels: state.teamLevels, matchWinner: state.lastRoundResult.matchWinner });
        return;
      }
      if (state.phase === 'round_over') {
        if (state.roundNumber !== rounds) {
          rounds = state.roundNumber;
          if (rounds >= maxRounds) {
            engine.destroy();
            resolve({ rounds, actions, seen, finalLevels: state.teamLevels, matchWinner: null });
            return;
          }
          setTimeout(() => { try { engine.nextRound(); } catch (e) { reject(e); } }, 5);
        }
        return;
      }
      if (state.phase === 'tribute' && state.tribute) {
        if (state.roundNumber !== seen.tributeRounds) {
          seen.tributeRounds = state.roundNumber;
          if (!state.tribute.resisted) {
            const req = state.tribute.requirements.find(r => r.fromSeat === 0 && r.status === 'waiting_tribute');
            if (req) {
              const ids = core.getEligibleTributeCardIds(state.myHand, state.currentLevelRank);
              setTimeout(() => { engine.tributeAction(ids[0]); }, 2);
              return;
            }
            const allT = state.tribute.requirements.every(r => r.tributeCard !== undefined);
            const ret = allT && state.tribute.requirements.find(r => r.toSeat === 0 && r.status === 'waiting_return');
            if (ret) {
              const ids = core.getEligibleReturnCardIds(state.myHand, state.currentLevelRank);
              setTimeout(() => { engine.tributeAction(ids[0]); }, 2);
              return;
            }
          }
        }
        return;
      }
      if (state.phase === 'playing' && state.currentTurn === 0) {
        {
          const token = state.roundNumber + ':' + state.playedCardCount + ':' + state.passCountSinceLastPlay + ':' + state.finishOrder.length + ':' + state.seats.map(s => s.cardCount).join(',');
          if (act.lastToken === token) return;
          act.lastToken = token;
          setTimeout(() => {
            const st = engine.getState();
            if (st.phase !== 'playing' || st.currentTurn !== 0) return;
            const isLeading = st.lastCombo === null || st.lastComboSeat === 0;
            const seatCardCounts = {}; const seatFinished = {};
            for (let i = 0; i < 4; i++) { seatCardCounts[i] = st.seats[i].cardCount; seatFinished[i] = st.seats[i].finishedOrder !== null; }
            const hints = core.getSmartHints({
              seat: 0, hand: st.myHand, levelRank: st.currentLevelRank,
              lastCombo: isLeading ? null : st.lastCombo, lastComboSeat: isLeading ? null : st.lastComboSeat,
              seatCardCounts, seatFinished, remainingRankCounts: st.remainingRankCounts,
            });
            actions++;
            if (hints.length === 0) {
              if (isLeading && st.myHand.length > 0) { reject(new Error('no hint while leading')); return; }
              seen.passes++;
              const r = engine.pass();
              if (!r.ok) reject(new Error('pass failed: ' + r.error));
            } else {
              const pick = hints[Math.floor(Math.random() * Math.min(2, hints.length))];
              seen.plays++;
              if (pick.combo.bombTier > 0) seen.bombs++;
              const r = engine.playCards(pick.combo.cards.map(c => c.id));
              if (!r.ok) { reject(new Error('play failed: ' + r.error + ' combo=' + pick.combo.label)); }
            }
          }, 3);
        }
      }
    };

    engine = new GameEngine({ playerName: '测试员', difficulty, enableTribute, startingLevel, speed: 0.002 }, (state) => {
      if (state.jiefengNotice) seen.jiefeng++;
      try { act(state); } catch (e) { reject(e); }
    });
    setTimeout(() => { try { act(engine.getState()); } catch (e) { reject(e); } }, 1);
  });
}

(async () => {
  for (const cfg of [['easy', true, 2], ['medium', true, 2], ['hard', true, 13], ['hard', false, 2]]) {
    const t0 = Date.now();
    const res = await runMatch(cfg[0], cfg[1], cfg[2], 12);
    console.log(cfg.join('/'), '=>', JSON.stringify(res), 'elapsed', Date.now() - t0 + 'ms');
  }
  console.log('ALL SIMULATIONS PASSED');
})().catch((e) => { console.error('SIM FAILED', e); process.exit(1); });
