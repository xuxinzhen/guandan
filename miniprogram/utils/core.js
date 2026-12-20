var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// .build/core-entry.ts
var core_entry_exports = {};
__export(core_entry_exports, {
  AUTO_GROUP_MODES: () => AUTO_GROUP_MODES,
  BOT_DIFFICULTY_LABELS: () => BOT_DIFFICULTY_LABELS,
  FUNNY_VOICE_LINES: () => FUNNY_VOICE_LINES,
  SEAT_COMPASS: () => SEAT_COMPASS,
  buildAutoColumns: () => buildAutoColumns,
  buildHandColumns: () => buildHandColumns,
  canBeat: () => canBeat,
  createGuandanDeck: () => createGuandanDeck,
  decideBotPlay: () => decideBotPlay,
  decideBotReturnCard: () => decideBotReturnCard,
  decideBotTributeCard: () => decideBotTributeCard,
  evaluateCombo: () => evaluateCombo,
  findAllStraightFlushes: () => findAllStraightFlushes,
  findBeatingPlays: () => findBeatingPlays,
  formatRankLabel: () => formatRankLabel,
  getCardPower: () => getCardPower,
  getComboVoiceText: () => getComboVoiceText,
  getEligibleReturnCardIds: () => getEligibleReturnCardIds,
  getEligibleTributeCardIds: () => getEligibleTributeCardIds,
  getRankPower: () => getRankPower,
  getSeatTeam: () => getSeatTeam,
  getSmartHints: () => getSmartHints,
  getTeammateSeat: () => getTeammateSeat,
  isWildcard: () => isWildcard,
  shuffleCards: () => shuffleCards,
  solveOptimalHand: () => solveOptimalHand,
  sortHand: () => sortHand
});
module.exports = __toCommonJS(core_entry_exports);

// src/shared/types.ts
var FUNNY_VOICE_LINES = [
  { voiceKey: "chat_flower", tag: "\u50AC\u724C", text: "\u5FEB\u70B9\u554A\uFF0C\u7B49\u5F97\u6211\u82B1\u513F\u90FD\u8C22\u4E86\uFF01", mood: "tease" },
  { voiceKey: "chat_tea", tag: "\u5938\u5956", text: "\u4F60\u7684\u724C\u6253\u5F97\u4E5F\u592A\u597D\u4E86\uFF01", mood: "hype" },
  { voiceKey: "chat_dont_go", tag: "\u6311\u8845", text: "\u4E0D\u8981\u8D70\uFF0C\u51B3\u6218\u5230\u5929\u4EAE\uFF01", mood: "hype" },
  { voiceKey: "chat_hurry", tag: "\u50AC\u724C", text: "\u5927\u54E5\u522B\u60F3\u4E86\uFF0C\u518D\u60F3\u5929\u90FD\u8981\u9ED1\u5566\uFF01", mood: "tease" },
  { voiceKey: "chat_bomb_warn", tag: "\u4E1C\u5317\u5473", text: "\u54CE\u5440\u5988\u5440\uFF0C\u70B8\u5F39\u7559\u597D\u522B\u4E71\u6254\u554A\uFF01", mood: "tease" },
  { voiceKey: "chat_cry", tag: "\u5356\u60E8", text: "\u6211\u592A\u96BE\u4E86\uFF0C\u624B\u6C14\u5168\u88AB\u4F60\u4EEC\u5438\u8D70\u4E86\uFF01", mood: "cry" },
  { voiceKey: "chat_boss", tag: "\u5F97\u610F", text: "\u54C8\u54C8\u54C8\u54C8\uFF0C\u8FD9\u628A\u7A33\u4E86\uFF0C\u770B\u6211\u8868\u6F14\uFF01", mood: "hype" },
  { voiceKey: "chat_coop", tag: "\u914D\u5408", text: "\u5408\u4F5C\u6109\u5FEB\uFF0C\u7ED9\u961F\u53CB\u70B9\u4E2A\u8D5E\uFF01", mood: "coop" },
  { voiceKey: "chat_friend", tag: "\u793E\u4EA4", text: "\u4EA4\u4E2A\u670B\u53CB\u5427\uFF0C\u4E0B\u628A\u8FD8\u8DDF\u4F60\u4E00\u4F19\uFF01", mood: "coop" },
  { voiceKey: "chat_jiefeng", tag: "\u914D\u5408", text: "\u63A5\u98CE\u6210\u529F\uFF01\u8FD9\u6CE2\u914D\u5408\u7EDD\u4E86\uFF01", mood: "coop" }
];
var SEAT_COMPASS = {
  0: "\u5357",
  1: "\u4E1C",
  2: "\u5317",
  3: "\u897F"
};
function getSeatTeam(seat) {
  return seat === 0 || seat === 2 ? "red" : "blue";
}
function getTeammateSeat(seat) {
  return (seat + 2) % 4;
}
var BOT_DIFFICULTY_LABELS = {
  easy: {
    name: "\u521D\u7EA7\u673A\u5668\u4EBA",
    short: "\u521D\u7EA7",
    desc: "\u51FA\u724C\u968F\u6027\uFF0C\u9002\u5408\u4F11\u95F2\u7EC3\u624B"
  },
  medium: {
    name: "\u4E2D\u7EA7\u673A\u5668\u4EBA",
    short: "\u4E2D\u7EA7",
    desc: "\u6CE8\u91CD\u724C\u578B\u7EC4\u5408\uFF0C\u5177\u5907\u57FA\u7840\u914D\u5408\u610F\u8BC6"
  },
  hard: {
    name: "\u9AD8\u7EA7\u673A\u5668\u4EBA",
    short: "\u5927\u5E08",
    desc: "\u7CBE\u7B97\u9022\u4EBA\u914D\u4E0E\u70B8\u5F39\u65F6\u673A\uFF0C\u4E3B\u52A8\u9001\u724C\u9876\u724C"
  }
};
function formatRankLabel(rank) {
  if (rank >= 2 && rank <= 10) return String(rank);
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  if (rank === 14) return "A";
  if (rank === 15) return "\u5C0F\u738B";
  if (rank === 16) return "\u5927\u738B";
  return String(rank);
}

// src/shared/guandanRules.ts
var NORMAL_SUITS = ["spades", "hearts", "clubs", "diamonds"];
var NORMAL_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
function createGuandanDeck() {
  const deck = [];
  for (const d of [0, 1]) {
    for (const suit of NORMAL_SUITS) {
      for (const rank of NORMAL_RANKS) {
        deck.push({
          id: `${d}-${suit}-${rank}`,
          suit,
          rank,
          deck: d
        });
      }
    }
    deck.push({ id: `${d}-joker-15`, suit: "joker", rank: 15, deck: d });
    deck.push({ id: `${d}-joker-16`, suit: "joker", rank: 16, deck: d });
  }
  return deck;
}
function shuffleCards(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function isWildcard(card, levelRank) {
  return card.suit === "hearts" && card.rank === levelRank;
}
function getRankPower(rank, levelRank) {
  if (rank === 16) return 17;
  if (rank === 15) return 16;
  if (rank === levelRank) return 15;
  return rank;
}
function getCardPower(card, levelRank) {
  return getRankPower(card.rank, levelRank);
}
var STRAIGHT_SEQUENCES = [
  { ranks: [14, 2, 3, 4, 5], high: 5 },
  { ranks: [2, 3, 4, 5, 6], high: 6 },
  { ranks: [3, 4, 5, 6, 7], high: 7 },
  { ranks: [4, 5, 6, 7, 8], high: 8 },
  { ranks: [5, 6, 7, 8, 9], high: 9 },
  { ranks: [6, 7, 8, 9, 10], high: 10 },
  { ranks: [7, 8, 9, 10, 11], high: 11 },
  { ranks: [8, 9, 10, 11, 12], high: 12 },
  { ranks: [9, 10, 11, 12, 13], high: 13 },
  { ranks: [10, 11, 12, 13, 14], high: 14 }
];
var TUBE_SEQUENCES = [
  { ranks: [14, 2, 3], high: 3 },
  { ranks: [2, 3, 4], high: 4 },
  { ranks: [3, 4, 5], high: 5 },
  { ranks: [4, 5, 6], high: 6 },
  { ranks: [5, 6, 7], high: 7 },
  { ranks: [6, 7, 8], high: 8 },
  { ranks: [7, 8, 9], high: 9 },
  { ranks: [8, 9, 10], high: 10 },
  { ranks: [9, 10, 11], high: 11 },
  { ranks: [10, 11, 12], high: 12 },
  { ranks: [11, 12, 13], high: 13 },
  { ranks: [12, 13, 14], high: 14 }
];
var PLATE_SEQUENCES = [
  { ranks: [14, 2], high: 2 },
  { ranks: [2, 3], high: 3 },
  { ranks: [3, 4], high: 4 },
  { ranks: [4, 5], high: 5 },
  { ranks: [5, 6], high: 6 },
  { ranks: [6, 7], high: 7 },
  { ranks: [7, 8], high: 8 },
  { ranks: [8, 9], high: 9 },
  { ranks: [9, 10], high: 10 },
  { ranks: [10, 11], high: 11 },
  { ranks: [11, 12], high: 12 },
  { ranks: [12, 13], high: 13 },
  { ranks: [13, 14], high: 14 }
];
function isBetterInterpretation(a, b) {
  if (a.bombTier !== b.bombTier) return a.bombTier > b.bombTier;
  return a.primaryRank > b.primaryRank;
}
function evaluateCombo(cards, levelRank) {
  var _a, _b, _c;
  const n = cards.length;
  if (n === 0) return null;
  const wilds = cards.filter((c) => isWildcard(c, levelRank));
  const normals = cards.filter((c) => !isWildcard(c, levelRank));
  const wildCount = wilds.length;
  const hasJoker = normals.some((c) => c.suit === "joker");
  if (n === 1) {
    const c = cards[0];
    return {
      type: "single",
      cards,
      primaryRank: getCardPower(c, levelRank),
      bombTier: 0,
      label: `\u5355\u5F20 ${formatRankLabel(c.rank)}`
    };
  }
  if (n === 4 && wildCount === 0 && normals.every((c) => c.suit === "joker")) {
    const smalls = normals.filter((c) => c.rank === 15).length;
    const bigs = normals.filter((c) => c.rank === 16).length;
    if (smalls === 2 && bigs === 2) {
      return {
        type: "four_jokers",
        cards,
        primaryRank: 100,
        bombTier: 100,
        label: "\u5929\u738B\u70B8"
      };
    }
    return null;
  }
  if (n === 2) {
    if (hasJoker) {
      if (wildCount === 0 && normals[0].rank === normals[1].rank) {
        return {
          type: "pair",
          cards,
          primaryRank: getCardPower(normals[0], levelRank),
          bombTier: 0,
          label: `\u5BF9${formatRankLabel(normals[0].rank)}`
        };
      }
      return null;
    }
    if (wildCount === 2) {
      return {
        type: "pair",
        cards,
        primaryRank: getRankPower(levelRank, levelRank),
        bombTier: 0,
        label: `\u5BF9${formatRankLabel(levelRank)}`
      };
    }
    if (wildCount === 1) {
      const r = normals[0].rank;
      return {
        type: "pair",
        cards,
        primaryRank: getRankPower(r, levelRank),
        bombTier: 0,
        label: `\u5BF9${formatRankLabel(r)}`
      };
    }
    if (normals[0].rank === normals[1].rank) {
      return {
        type: "pair",
        cards,
        primaryRank: getRankPower(normals[0].rank, levelRank),
        bombTier: 0,
        label: `\u5BF9${formatRankLabel(normals[0].rank)}`
      };
    }
    return null;
  }
  if (hasJoker) return null;
  const rankCounts = /* @__PURE__ */ new Map();
  for (const c of normals) {
    rankCounts.set(c.rank, ((_a = rankCounts.get(c.rank)) != null ? _a : 0) + 1);
  }
  const distinctRanks = Array.from(rankCounts.keys());
  let best = null;
  const consider = (combo) => {
    if (!best || isBetterInterpretation(combo, best)) {
      best = combo;
    }
  };
  if (n === 3 && distinctRanks.length <= 1) {
    const r = distinctRanks.length === 1 ? distinctRanks[0] : levelRank;
    consider({
      type: "triple",
      cards,
      primaryRank: getRankPower(r, levelRank),
      bombTier: 0,
      label: `\u4E09\u5F20 ${formatRankLabel(r)}`
    });
  }
  if (n >= 4 && distinctRanks.length <= 1) {
    const r = distinctRanks.length === 1 ? distinctRanks[0] : levelRank;
    consider({
      type: "bomb",
      cards,
      primaryRank: getRankPower(r, levelRank),
      bombTier: n,
      label: `${n}\u5F20\u70B8\u5F39 ${formatRankLabel(r)}`
    });
  }
  if (n === 5) {
    const noDupNormals = distinctRanks.length === normals.length;
    if (noDupNormals) {
      const suits = new Set(normals.map((c) => c.suit));
      const sameSuit = suits.size <= 1;
      for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i--) {
        const seq = STRAIGHT_SEQUENCES[i];
        const seqSet = new Set(seq.ranks);
        if (distinctRanks.every((r) => seqSet.has(r))) {
          if (sameSuit) {
            consider({
              type: "straight_flush",
              cards,
              primaryRank: seq.high,
              bombTier: 5.5,
              label: `\u540C\u82B1\u987A (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[4])})`
            });
          } else {
            consider({
              type: "straight",
              cards,
              primaryRank: seq.high,
              bombTier: 0,
              label: `\u987A\u5B50 (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[4])})`
            });
          }
          break;
        }
      }
    }
    if (distinctRanks.length === 2) {
      const [r1, r2] = distinctRanks;
      const c1 = rankCounts.get(r1);
      const c2 = rankCounts.get(r2);
      const p1 = getRankPower(r1, levelRank);
      const p2 = getRankPower(r2, levelRank);
      if (c1 <= 3 && c2 <= 2 && 3 - c1 + (2 - c2) === wildCount) {
        consider({
          type: "full_house",
          cards,
          primaryRank: p1,
          bombTier: 0,
          label: `\u4E09\u5E26\u4E8C (${formatRankLabel(r1)}\u5E26${formatRankLabel(r2)})`
        });
      }
      if (c2 <= 3 && c1 <= 2 && 3 - c2 + (2 - c1) === wildCount) {
        consider({
          type: "full_house",
          cards,
          primaryRank: p2,
          bombTier: 0,
          label: `\u4E09\u5E26\u4E8C (${formatRankLabel(r2)}\u5E26${formatRankLabel(r1)})`
        });
      }
    }
  }
  if (n === 6) {
    for (let i = TUBE_SEQUENCES.length - 1; i >= 0; i--) {
      const seq = TUBE_SEQUENCES[i];
      const seqSet = new Set(seq.ranks);
      let valid = distinctRanks.every((r) => seqSet.has(r));
      let needed = 0;
      if (valid) {
        for (const r of seq.ranks) {
          const cnt = (_b = rankCounts.get(r)) != null ? _b : 0;
          if (cnt > 2) {
            valid = false;
            break;
          }
          needed += 2 - cnt;
        }
      }
      if (valid && needed === wildCount) {
        consider({
          type: "tube",
          cards,
          primaryRank: seq.high,
          bombTier: 0,
          label: `\u4E09\u8FDE\u5BF9 (${formatRankLabel(seq.ranks[0])}-${formatRankLabel(seq.ranks[2])})`
        });
        break;
      }
    }
    for (let i = PLATE_SEQUENCES.length - 1; i >= 0; i--) {
      const seq = PLATE_SEQUENCES[i];
      const seqSet = new Set(seq.ranks);
      let valid = distinctRanks.every((r) => seqSet.has(r));
      let needed = 0;
      if (valid) {
        for (const r of seq.ranks) {
          const cnt = (_c = rankCounts.get(r)) != null ? _c : 0;
          if (cnt > 3) {
            valid = false;
            break;
          }
          needed += 3 - cnt;
        }
      }
      if (valid && needed === wildCount) {
        consider({
          type: "plate",
          cards,
          primaryRank: seq.high,
          bombTier: 0,
          label: `\u94A2\u677F (${formatRankLabel(seq.ranks[0])}${formatRankLabel(seq.ranks[1])})`
        });
        break;
      }
    }
  }
  return best;
}
function canBeat(play, target) {
  if (!target) return true;
  if (play.bombTier > 0 && target.bombTier === 0) return true;
  if (play.bombTier === 0 && target.bombTier > 0) return false;
  if (play.bombTier > 0 && target.bombTier > 0) {
    if (play.bombTier !== target.bombTier) {
      return play.bombTier > target.bombTier;
    }
    return play.primaryRank > target.primaryRank;
  }
  if (play.type !== target.type || play.cards.length !== target.cards.length) {
    return false;
  }
  return play.primaryRank > target.primaryRank;
}
function findBeatingPlays(hand, target, levelRank) {
  var _a;
  const results = [];
  const seenKeys = /* @__PURE__ */ new Set();
  const wilds = hand.filter((c) => isWildcard(c, levelRank));
  const normals = hand.filter((c) => !isWildcard(c, levelRank));
  const byRank = /* @__PURE__ */ new Map();
  for (const c of normals) {
    const list = (_a = byRank.get(c.rank)) != null ? _a : [];
    list.push(c);
    byRank.set(c.rank, list);
  }
  const naturalSFIds = /* @__PURE__ */ new Set();
  for (const suit of NORMAL_SUITS) {
    const suitByRank = /* @__PURE__ */ new Map();
    for (const c of normals) {
      if (c.suit === suit && !suitByRank.has(c.rank)) suitByRank.set(c.rank, c);
    }
    for (const seq of STRAIGHT_SEQUENCES) {
      if (seq.ranks.every((r) => suitByRank.has(r))) {
        for (const r of seq.ranks) naturalSFIds.add(suitByRank.get(r).id);
      }
    }
  }
  for (const [r, list] of byRank.entries()) {
    list.sort((a, b) => {
      const aSF = naturalSFIds.has(a.id) ? 1 : 0;
      const bSF = naturalSFIds.has(b.id) ? 1 : 0;
      if (aSF !== bSF) return aSF - bSF;
      return a.deck - b.deck;
    });
    byRank.set(r, list);
  }
  const normalRanksSorted = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(a, levelRank) - getRankPower(b, levelRank)
  );
  const addIfValid = (cards, extraKey = "") => {
    const combo = evaluateCombo(cards, levelRank);
    if (!combo) return;
    if (!canBeat(combo, target)) return;
    const wildUsed = cards.filter((c) => isWildcard(c, levelRank)).length;
    const key = `${combo.type}:${combo.bombTier}:${combo.primaryRank}:${combo.cards.length}:w${wildUsed}:${extraKey}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      results.push(combo);
    }
  };
  const genSingles = () => {
    for (const r of normalRanksSorted) {
      const list = byRank.get(r);
      addIfValid([list[0]]);
    }
    if (wilds.length > 0) {
      addIfValid([wilds[0]]);
    }
  };
  const genPairs = () => {
    for (const r of normalRanksSorted) {
      const list = byRank.get(r);
      if (list.length >= 2) {
        addIfValid(list.slice(0, 2));
      } else if (list.length === 1 && r < 15 && wilds.length >= 1) {
        addIfValid([list[0], wilds[0]]);
      }
    }
    if (wilds.length >= 2) {
      addIfValid(wilds.slice(0, 2));
    }
  };
  const genTriples = () => {
    for (const r of normalRanksSorted) {
      if (r >= 15) continue;
      const list = byRank.get(r);
      if (list.length >= 3) {
        addIfValid(list.slice(0, 3));
      } else if (list.length + wilds.length >= 3) {
        addIfValid([...list, ...wilds.slice(0, 3 - list.length)]);
      }
    }
  };
  const genFullHouses = () => {
    const nonJokerRanks = normalRanksSorted.filter((r) => r < 15);
    for (const triRank of nonJokerRanks) {
      const triList = byRank.get(triRank);
      const needForTri = Math.max(0, 3 - triList.length);
      if (needForTri > wilds.length) continue;
      const triCards = [...triList.slice(0, 3), ...wilds.slice(0, needForTri)];
      const remWilds = wilds.slice(needForTri);
      const exactPairs = nonJokerRanks.filter(
        (r) => {
          var _a2, _b;
          return r !== triRank && ((_b = (_a2 = byRank.get(r)) == null ? void 0 : _a2.length) != null ? _b : 0) === 2;
        }
      );
      const triplePairs = nonJokerRanks.filter(
        (r) => {
          var _a2, _b;
          return r !== triRank && ((_b = (_a2 = byRank.get(r)) == null ? void 0 : _a2.length) != null ? _b : 0) === 3;
        }
      );
      const singlePlusWild = remWilds.length >= 1 ? nonJokerRanks.filter((r) => {
        var _a2, _b;
        return r !== triRank && ((_b = (_a2 = byRank.get(r)) == null ? void 0 : _a2.length) != null ? _b : 0) === 1;
      }) : [];
      const bombPairs = nonJokerRanks.filter(
        (r) => {
          var _a2, _b;
          return r !== triRank && ((_b = (_a2 = byRank.get(r)) == null ? void 0 : _a2.length) != null ? _b : 0) >= 4;
        }
      );
      let addedClean = 0;
      for (const pairRank of exactPairs) {
        const pairCards = byRank.get(pairRank).slice(0, 2);
        addIfValid([...triCards, ...pairCards], `p${pairRank}`);
        addedClean++;
      }
      if (addedClean <= 1 && triplePairs.length > 0) {
        for (const pairRank of triplePairs.slice(0, 2)) {
          addIfValid([...triCards, ...byRank.get(pairRank).slice(0, 2)], `p${pairRank}`);
        }
      }
      if (addedClean === 0 && singlePlusWild.length > 0) {
        for (const pairRank of singlePlusWild.slice(0, 2)) {
          addIfValid([...triCards, byRank.get(pairRank)[0], remWilds[0]], `pw${pairRank}`);
        }
      }
      if (addedClean === 0 && triplePairs.length === 0 && singlePlusWild.length === 0 && bombPairs.length > 0) {
        const pairRank = bombPairs[0];
        addIfValid([...triCards, ...byRank.get(pairRank).slice(0, 2)], `pb${pairRank}`);
      }
    }
  };
  const genStraights = (flushOnly) => {
    var _a2, _b;
    for (const seq of STRAIGHT_SEQUENCES) {
      if (flushOnly) {
        for (const suit of NORMAL_SUITS) {
          const picked = [];
          let missing = 0;
          for (const r of seq.ranks) {
            const match = ((_a2 = byRank.get(r)) != null ? _a2 : []).find((c) => c.suit === suit);
            if (match) {
              picked.push(match);
            } else {
              missing++;
            }
          }
          if (missing <= wilds.length) {
            addIfValid([...picked, ...wilds.slice(0, missing)], `sf_${suit}`);
          }
        }
      } else {
        const picked = [];
        let missing = 0;
        for (const r of seq.ranks) {
          const list = byRank.get(r);
          if (list && list.length > 0) {
            picked.push(list[0]);
          } else {
            missing++;
          }
        }
        if (missing <= wilds.length) {
          const suitsUsed = new Set(picked.map((c) => c.suit));
          if (suitsUsed.size === 1) {
            const altPicked = [...picked];
            let swapped = false;
            for (let i = 0; i < seq.ranks.length; i++) {
              const list = (_b = byRank.get(seq.ranks[i])) != null ? _b : [];
              const diffSuit = list.find((c) => c.suit !== picked[0].suit);
              if (diffSuit) {
                altPicked[i] = diffSuit;
                swapped = true;
                break;
              }
            }
            if (swapped) {
              addIfValid([...altPicked, ...wilds.slice(0, missing)], "mix");
            }
          }
          addIfValid([...picked, ...wilds.slice(0, missing)]);
        }
      }
    }
  };
  const genTubes = () => {
    var _a2;
    for (const seq of TUBE_SEQUENCES) {
      const picked = [];
      let missing = 0;
      for (const r of seq.ranks) {
        const list = (_a2 = byRank.get(r)) != null ? _a2 : [];
        const take = Math.min(2, list.length);
        picked.push(...list.slice(0, take));
        missing += 2 - take;
      }
      if (missing <= wilds.length) {
        addIfValid([...picked, ...wilds.slice(0, missing)]);
      }
    }
  };
  const genPlates = () => {
    var _a2;
    for (const seq of PLATE_SEQUENCES) {
      const picked = [];
      let missing = 0;
      for (const r of seq.ranks) {
        const list = (_a2 = byRank.get(r)) != null ? _a2 : [];
        const take = Math.min(3, list.length);
        picked.push(...list.slice(0, take));
        missing += 3 - take;
      }
      if (missing <= wilds.length) {
        addIfValid([...picked, ...wilds.slice(0, missing)]);
      }
    }
  };
  const genBombs = () => {
    var _a2, _b;
    for (const r of normalRanksSorted) {
      if (r >= 15) continue;
      const list = byRank.get(r);
      const maxLen = list.length + wilds.length;
      if (maxLen >= 4) {
        const minLen = Math.max(4, list.length);
        for (let len = minLen; len <= maxLen; len++) {
          const wNeed = Math.max(0, len - list.length);
          addIfValid([...list.slice(0, len - wNeed), ...wilds.slice(0, wNeed)]);
        }
      }
    }
    genStraights(true);
    const smallJokers = (_a2 = byRank.get(15)) != null ? _a2 : [];
    const bigJokers = (_b = byRank.get(16)) != null ? _b : [];
    if (smallJokers.length === 2 && bigJokers.length === 2) {
      addIfValid([...smallJokers, ...bigJokers]);
    }
  };
  if (!target) {
    genSingles();
    genPairs();
    genTriples();
    genFullHouses();
    genStraights(false);
    genTubes();
    genPlates();
    genBombs();
  } else {
    if (target.bombTier === 0) {
      switch (target.type) {
        case "single":
          genSingles();
          break;
        case "pair":
          genPairs();
          break;
        case "triple":
          genTriples();
          break;
        case "full_house":
          genFullHouses();
          break;
        case "straight":
          genStraights(false);
          break;
        case "tube":
          genTubes();
          break;
        case "plate":
          genPlates();
          break;
      }
    }
    genBombs();
  }
  results.sort((a, b) => {
    const aIsBomb = a.bombTier > 0 ? 1 : 0;
    const bIsBomb = b.bombTier > 0 ? 1 : 0;
    if (aIsBomb !== bIsBomb) return aIsBomb - bIsBomb;
    if (a.bombTier !== b.bombTier) return a.bombTier - b.bombTier;
    if (a.primaryRank !== b.primaryRank) return a.primaryRank - b.primaryRank;
    return a.cards.length - b.cards.length;
  });
  return results;
}
var SUIT_ORDER = {
  joker: 5,
  hearts: 4,
  spades: 3,
  diamonds: 2,
  clubs: 1
};
function sortHand(cards, levelRank, mode = "rank") {
  const copy = [...cards];
  if (mode === "suit") {
    copy.sort((a, b) => {
      const aWild = isWildcard(a, levelRank) ? 1 : 0;
      const bWild = isWildcard(b, levelRank) ? 1 : 0;
      if (aWild !== bWild) return bWild - aWild;
      if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
        return SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit];
      }
      return b.rank - a.rank;
    });
    return copy;
  }
  copy.sort((a, b) => {
    const pa = getCardPower(a, levelRank);
    const pb = getCardPower(b, levelRank);
    if (pa !== pb) return pb - pa;
    const wa = isWildcard(a, levelRank) ? 1 : 0;
    const wb = isWildcard(b, levelRank) ? 1 : 0;
    if (wa !== wb) return wb - wa;
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
      return SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit];
    }
    return a.deck - b.deck;
  });
  return copy;
}
function getEligibleTributeCardIds(hand, levelRank) {
  const nonWilds = hand.filter((c) => !isWildcard(c, levelRank));
  if (nonWilds.length === 0) return hand.map((c) => c.id);
  let maxPower = -1;
  for (const c of nonWilds) {
    const p = getCardPower(c, levelRank);
    if (p > maxPower) maxPower = p;
  }
  return nonWilds.filter((c) => getCardPower(c, levelRank) === maxPower).map((c) => c.id);
}
function getEligibleReturnCardIds(hand, levelRank) {
  const eligible = hand.filter(
    (c) => !isWildcard(c, levelRank) && c.suit !== "joker" && c.rank <= 10 && c.rank !== levelRank
  );
  if (eligible.length > 0) return eligible.map((c) => c.id);
  const nonWilds = hand.filter((c) => !isWildcard(c, levelRank));
  return (nonWilds.length > 0 ? nonWilds : hand).map((c) => c.id);
}

// src/shared/handSolver.ts
var NORMAL_SUITS2 = ["hearts", "spades", "diamonds", "clubs"];
var STRAIGHT_SEQS = [
  [10, 11, 12, 13, 14],
  [9, 10, 11, 12, 13],
  [8, 9, 10, 11, 12],
  [7, 8, 9, 10, 11],
  [6, 7, 8, 9, 10],
  [5, 6, 7, 8, 9],
  [4, 5, 6, 7, 8],
  [3, 4, 5, 6, 7],
  [2, 3, 4, 5, 6],
  [14, 2, 3, 4, 5]
];
var TUBE_SEQS = [
  [12, 13, 14],
  [11, 12, 13],
  [10, 11, 12],
  [9, 10, 11],
  [8, 9, 10],
  [7, 8, 9],
  [6, 7, 8],
  [5, 6, 7],
  [4, 5, 6],
  [3, 4, 5],
  [2, 3, 4],
  [14, 2, 3]
];
var PLATE_SEQS = [
  [13, 14],
  [12, 13],
  [11, 12],
  [10, 11],
  [9, 10],
  [8, 9],
  [7, 8],
  [6, 7],
  [5, 6],
  [4, 5],
  [3, 4],
  [2, 3],
  [14, 2]
];
var SOLUTION_CACHE = /* @__PURE__ */ new Map();
var MAX_CACHE_ENTRIES = 2400;
function makeCacheKey(hand, levelRank, bombsOnly) {
  const ids = hand.map((c) => c.id).sort();
  return `${levelRank}:${bombsOnly ? "b" : "a"}:${ids.join(",")}`;
}
function getCachedSolution(key) {
  const hit = SOLUTION_CACHE.get(key);
  if (!hit) return void 0;
  SOLUTION_CACHE.delete(key);
  SOLUTION_CACHE.set(key, hit);
  return hit;
}
function setCachedSolution(key, sol) {
  if (SOLUTION_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = SOLUTION_CACHE.keys().next().value;
    if (oldest !== void 0) SOLUTION_CACHE.delete(oldest);
  }
  SOLUTION_CACHE.set(key, sol);
}
function removeByIds(cards, used) {
  const s = new Set(used.map((c) => c.id));
  return cards.filter((c) => !s.has(c.id));
}
function countWilds(cards, levelRank) {
  let n = 0;
  for (const c of cards) {
    if (isWildcard(c, levelRank)) n++;
  }
  return n;
}
function bombScore(combo, levelRank) {
  const w = countWilds(combo.cards, levelRank);
  if (combo.type === "four_jokers") return 122;
  if (combo.type === "straight_flush") {
    const base = 70 + combo.primaryRank * 0.5;
    return base - w * 3.5;
  }
  if (combo.type === "bomb") {
    const n = combo.cards.length;
    if (n === 4) {
      let base = 36 + combo.primaryRank * 0.55;
      if (w === 1) {
        base -= combo.primaryRank <= 9 ? 5.5 : 2.5;
      } else if (w >= 2) {
        if (combo.primaryRank <= 10) base -= 26;
        else if (combo.primaryRank <= 13) base -= 15;
        else base -= 6;
      }
      return base;
    }
    if (n === 5) {
      return 55 + combo.primaryRank * 0.55 - w * 2.2;
    }
    if (n === 6) {
      return 82 + combo.primaryRank * 0.55 - w * 1.5;
    }
    return 98 + (n - 7) * 16 + combo.primaryRank * 0.55 - w * 1.2;
  }
  return 0;
}
function groupNormalsByRank(cards, levelRank) {
  var _a;
  const wilds = [];
  const byRank = /* @__PURE__ */ new Map();
  for (const c of cards) {
    if (isWildcard(c, levelRank)) {
      wilds.push(c);
    } else {
      const list = (_a = byRank.get(c.rank)) != null ? _a : [];
      list.push(c);
      byRank.set(c.rank, list);
    }
  }
  return { wilds, byRank };
}
function finishTail(pool, levelRank) {
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  const remWilds = [...wilds];
  const triples = [];
  const pairs = [];
  const singles = [];
  const ranksAsc = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(a, levelRank) - getRankPower(b, levelRank)
  );
  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 3 && r < 15) {
      triples.push([...list]);
    } else if (list.length === 2) {
      pairs.push([...list]);
    } else if (list.length === 1) {
      singles.push([...list]);
    } else if (list.length >= 4 && r < 15) {
      triples.push([...list]);
    }
  }
  while (remWilds.length > 0) {
    const nonJokerSingles = singles.filter((s) => s[0].rank < 15);
    const nonJokerPairs = pairs.filter((p) => p[0].rank < 15);
    const smallNonJokerPairs = nonJokerPairs.filter((p) => getCardPower(p[0], levelRank) <= 13);
    if (triples.length > pairs.length && nonJokerSingles.length > 0) {
      const lowest = nonJokerSingles[0];
      if (getCardPower(lowest[0], levelRank) <= 12 || pool.length <= 8) {
        const idx = singles.indexOf(lowest);
        singles.splice(idx, 1);
        pairs.push([lowest[0], remWilds.pop()]);
        continue;
      }
    }
    if (nonJokerPairs.length >= 2 && triples.length === 0) {
      const carrierPool = smallNonJokerPairs.length >= 2 ? smallNonJokerPairs : nonJokerPairs;
      const highPair = carrierPool[carrierPool.length - 1];
      const lowPair = nonJokerPairs[0];
      if (highPair !== lowPair && getCardPower(lowPair[0], levelRank) <= 12) {
        const idx = pairs.indexOf(highPair);
        pairs.splice(idx, 1);
        triples.push([...highPair, remWilds.pop()]);
        continue;
      }
    }
    if (remWilds.length === 2) {
      pairs.push([remWilds.pop(), remWilds.pop()]);
      continue;
    }
    if (nonJokerSingles.length > 0 && pool.length <= 6 && getCardPower(nonJokerSingles[0][0], levelRank) <= 11) {
      const target = nonJokerSingles[0];
      const idx = singles.indexOf(target);
      singles.splice(idx, 1);
      pairs.push([target[0], remWilds.pop()]);
      continue;
    }
    singles.push([remWilds.pop()]);
  }
  const fullHouses = [];
  const remainingTriples = [];
  const usedPairIndices = /* @__PURE__ */ new Set();
  triples.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));
  pairs.sort((a, b) => getCardPower(a[0], levelRank) - getCardPower(b[0], levelRank));
  for (const tri of triples) {
    if (tri.length >= 4) {
      remainingTriples.push(tri);
      continue;
    }
    const triPower = getCardPower(tri[0], levelRank);
    let matchedIdx = -1;
    for (let i = 0; i < pairs.length; i++) {
      if (usedPairIndices.has(i)) continue;
      const p = pairs[i];
      if (p[0].suit === "joker") continue;
      const pPower = getCardPower(p[0], levelRank);
      if (pPower >= 15 && pool.length > 7) continue;
      if (pPower === 14 && triPower <= 10 && pool.length > 9) continue;
      matchedIdx = i;
      break;
    }
    if (matchedIdx !== -1) {
      usedPairIndices.add(matchedIdx);
      const combo = evaluateCombo([...tri, ...pairs[matchedIdx]], levelRank);
      if (combo) fullHouses.push(combo);
      else remainingTriples.push(tri);
    } else {
      remainingTriples.push(tri);
    }
  }
  const tailCombos = [];
  let weakSingles = 0;
  let controlScore = 0;
  for (const tri of remainingTriples) {
    const combo = evaluateCombo(tri, levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (combo.primaryRank >= 15) controlScore += 12;
      else if (combo.primaryRank === 14) controlScore += 6;
    }
  }
  for (let i = 0; i < pairs.length; i++) {
    if (usedPairIndices.has(i)) continue;
    const combo = evaluateCombo(pairs[i], levelRank);
    if (combo) {
      tailCombos.push(combo);
      const wInPair = countWilds(pairs[i], levelRank);
      if (wInPair === 2) controlScore += 22;
      else if (combo.primaryRank === 17) controlScore += 20;
      else if (combo.primaryRank === 16) controlScore += 15;
      else if (combo.primaryRank === 15) controlScore += 11;
      else if (combo.primaryRank === 14) controlScore += 5.5;
    }
  }
  for (const s of singles) {
    const combo = evaluateCombo(s, levelRank);
    if (combo) {
      tailCombos.push(combo);
      if (isWildcard(s[0], levelRank)) {
        controlScore += 19;
      } else if (combo.primaryRank === 17) {
        controlScore += 17;
      } else if (combo.primaryRank === 16) {
        controlScore += 12;
      } else if (combo.primaryRank === 15) {
        controlScore += 7.5;
      } else if (combo.primaryRank === 14) {
        controlScore += 3.8;
      } else if (combo.primaryRank <= 9) {
        weakSingles += 1;
      } else if (combo.primaryRank <= 11) {
        weakSingles += 0.45;
      }
    }
  }
  return { tailCombos, fullHouses, weakSingles, controlScore };
}
function buildSolution(bombs, multiExtracted, tailPool, levelRank) {
  const { tailCombos, fullHouses, weakSingles, controlScore: tailControl } = finishTail(
    tailPool,
    levelRank
  );
  const finalBombs = [...bombs];
  const finalTail = [];
  for (const c of tailCombos) {
    if (c.bombTier > 0) finalBombs.push(c);
    else finalTail.push(c);
  }
  finalBombs.sort((a, b) => {
    if (a.bombTier !== b.bombTier) return b.bombTier - a.bombTier;
    return b.primaryRank - a.primaryRank;
  });
  const multiCombos = [...multiExtracted, ...fullHouses];
  const turns = finalBombs.length + multiCombos.length + finalTail.length;
  let bombValue = 0;
  let controlScore = tailControl;
  const bombCardIds = /* @__PURE__ */ new Set();
  for (const b of finalBombs) {
    const bv = bombScore(b, levelRank);
    bombValue += bv;
    controlScore += Math.max(0, bv) * 0.52;
    for (const c of b.cards) bombCardIds.add(c.id);
  }
  const multiCardIds = /* @__PURE__ */ new Set();
  let multiBonus = 0;
  for (const m of multiCombos) {
    for (const c of m.cards) multiCardIds.add(c.id);
    const wUsed = countWilds(m.cards, levelRank);
    if (m.type === "plate") {
      multiBonus += 11 + (m.primaryRank >= 12 ? 3 : 0) - wUsed * 7;
    } else if (m.type === "tube") {
      multiBonus += 10 + (m.primaryRank >= 12 ? 2.5 : 0) - wUsed * 7;
    } else if (m.type === "straight") {
      multiBonus += 8 + (m.primaryRank >= 13 ? 2.5 : 0) - wUsed * 8;
    } else if (m.type === "full_house") {
      multiBonus += 6.5 + (m.primaryRank >= 13 ? 2 : 0) - wUsed * 6;
    }
  }
  let lowTailPenalty = 0;
  for (const t of finalTail) {
    if (t.type === "pair" && t.primaryRank <= 7) lowTailPenalty += 3.8;
    if (t.type === "triple" && t.primaryRank <= 7) lowTailPenalty += 3.2;
  }
  const score = -turns * 25 + bombValue + multiBonus + controlScore * 0.56 - weakSingles * 8 - lowTailPenalty;
  return {
    combos: [...finalBombs, ...multiCombos, ...finalTail],
    bombs: finalBombs,
    multiCombos,
    tailCombos: finalTail,
    turns,
    bombValue,
    weakSingles,
    controlScore,
    score,
    bombCardIds,
    multiCardIds
  };
}
function generateBranchMoves(pool, levelRank, allowMulti) {
  var _a, _b;
  const { wilds, byRank } = groupNormalsByRank(pool, levelRank);
  const sfMoves = [];
  const bombMoves = [];
  const plateMoves = [];
  const tubeMoves = [];
  const straightMoves = [];
  const seen = /* @__PURE__ */ new Set();
  const pushSingle = (bucket, cards, tag, category, priority) => {
    if (seen.has(tag)) return;
    const combo = evaluateCombo(cards, levelRank);
    if (!combo) return;
    seen.add(tag);
    bucket.push({ combos: [combo], cards: combo.cards, category, priority });
  };
  for (const suit of NORMAL_SUITS2) {
    const suitByRank = /* @__PURE__ */ new Map();
    for (const c of pool) {
      if (c.suit === suit && !isWildcard(c, levelRank) && !suitByRank.has(c.rank)) {
        suitByRank.set(c.rank, c);
      }
    }
    for (const seq of STRAIGHT_SEQS) {
      const picked = [];
      let missing = 0;
      for (const r of seq) {
        const m = suitByRank.get(r);
        if (m) picked.push(m);
        else missing++;
      }
      if (missing <= wilds.length) {
        const cards = [...picked, ...wilds.slice(0, missing)];
        const high = seq[4] === 5 && seq[0] === 14 ? 5 : seq[4];
        pushSingle(
          sfMoves,
          cards,
          `sf_${suit}_${seq[0]}_w${missing}`,
          "sf",
          74 + high * 0.5 - missing * 6
        );
      }
    }
  }
  for (const [r, list] of byRank.entries()) {
    if (r >= 15) continue;
    const p = getRankPower(r, levelRank);
    if (list.length >= 4) {
      pushSingle(
        bombMoves,
        list,
        `b_${r}_n${list.length}_w0`,
        "bomb",
        list.length * 16 + p * 0.6
      );
      for (let w = 1; w <= wilds.length; w++) {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, w)],
          `b_${r}_n${list.length}_w${w}`,
          "bomb",
          (list.length + w) * 16 + p * 0.6 - w * 3
        );
      }
    } else if (list.length + wilds.length >= 4) {
      const need = 4 - list.length;
      if (need === 2 && p <= 10 && pool.length > 7) {
      } else {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, need)],
          `b_${r}_n${list.length}_w${need}`,
          "bomb",
          4 * 15 + p * 0.6 - need * 8
        );
      }
      if (need + 1 <= wilds.length) {
        pushSingle(
          bombMoves,
          [...list, ...wilds.slice(0, need + 1)],
          `b_${r}_n${list.length}_w${need + 1}`,
          "bomb",
          5 * 16 + p * 0.6 - (need + 1) * 4
        );
      }
    }
  }
  if (!allowMulti) {
    sfMoves.sort((a, b) => b.priority - a.priority);
    bombMoves.sort((a, b) => b.priority - a.priority);
    return [...sfMoves.slice(0, 6), ...bombMoves.slice(0, 8)];
  }
  const maxWildForMulti = pool.length <= 9 ? Math.min(2, wilds.length) : Math.min(1, wilds.length);
  for (const seq of PLATE_SEQS) {
    const a = (_a = byRank.get(seq[0])) != null ? _a : [];
    const b = (_b = byRank.get(seq[1])) != null ? _b : [];
    if (a.length >= 4 || b.length >= 4) continue;
    const takeA = Math.min(3, a.length);
    const takeB = Math.min(3, b.length);
    const missing = 6 - (takeA + takeB);
    if (missing <= maxWildForMulti && takeA >= 1 && takeB >= 1 && takeA + takeB >= 4) {
      const cards = [...a.slice(0, takeA), ...b.slice(0, takeB), ...wilds.slice(0, missing)];
      pushSingle(
        plateMoves,
        cards,
        `pl_${seq[0]}_w${missing}`,
        "plate",
        44 - missing * 11 + (takeA === 3 ? 4 : 0) + (takeB === 3 ? 4 : 0)
      );
    }
  }
  for (const seq of TUBE_SEQS) {
    const lists = seq.map((r) => {
      var _a2;
      return (_a2 = byRank.get(r)) != null ? _a2 : [];
    });
    if (lists.some((l) => l.length >= 4)) continue;
    const picked = [];
    let missing = 0;
    let exactPairs = 0;
    for (const l of lists) {
      const t = Math.min(2, l.length);
      picked.push(...l.slice(0, t));
      missing += 2 - t;
      if (l.length === 2) exactPairs++;
    }
    if (missing <= maxWildForMulti && picked.length >= 4) {
      pushSingle(
        tubeMoves,
        [...picked, ...wilds.slice(0, missing)],
        `tb_${seq[0]}_w${missing}`,
        "tube",
        40 - missing * 10 + exactPairs * 4
      );
    }
  }
  for (const seq of STRAIGHT_SEQS) {
    const lists = seq.map((r) => {
      var _a2;
      return (_a2 = byRank.get(r)) != null ? _a2 : [];
    });
    if (lists.some((l) => l.length < 2 || l.length >= 4)) continue;
    const s1Cards = lists.map((l) => l[0]);
    const s2Cards = lists.map((l) => l[1]);
    const c1 = evaluateCombo(s1Cards, levelRank);
    const c2 = evaluateCombo(s2Cards, levelRank);
    if (c1 && c2 && c1.bombTier === 0 && c2.bombTier === 0) {
      const tag = `dst_${seq[0]}`;
      if (!seen.has(tag)) {
        seen.add(tag);
        const exactPairHits = lists.filter((l) => l.length === 2).length;
        straightMoves.push({
          combos: [c1, c2],
          cards: [...s1Cards, ...s2Cards],
          category: "straight",
          priority: 52 + exactPairHits * 4
        });
      }
    }
  }
  for (const seq of STRAIGHT_SEQS) {
    const lists = seq.map((r) => {
      var _a2;
      return (_a2 = byRank.get(r)) != null ? _a2 : [];
    });
    if (lists.some((l) => l.length >= 4)) continue;
    const picked = [];
    let missing = 0;
    let singletonHits = 0;
    let tripleHits = 0;
    for (const l of lists) {
      if (l.length >= 1) {
        picked.push(l[0]);
        if (l.length === 1) singletonHits++;
        else if (l.length === 3) tripleHits++;
      } else {
        missing++;
      }
    }
    if (missing === 0 && (singletonHits >= 1 || tripleHits <= 1)) {
      pushSingle(
        straightMoves,
        picked,
        `st_${seq[0]}_w0`,
        "straight",
        26 + singletonHits * 6 - tripleHits * 3
      );
    } else if (missing === 1 && wilds.length >= 1 && (singletonHits >= 2 || pool.length <= 7)) {
      pushSingle(
        straightMoves,
        [...picked, wilds[0]],
        `st_${seq[0]}_w1`,
        "straight",
        18 + singletonHits * 5
      );
    }
  }
  sfMoves.sort((a, b) => b.priority - a.priority);
  bombMoves.sort((a, b) => b.priority - a.priority);
  plateMoves.sort((a, b) => b.priority - a.priority);
  tubeMoves.sort((a, b) => b.priority - a.priority);
  straightMoves.sort((a, b) => b.priority - a.priority);
  return [
    ...sfMoves.slice(0, 4),
    ...bombMoves.slice(0, 5),
    ...plateMoves.slice(0, 3),
    ...tubeMoves.slice(0, 3),
    ...straightMoves.slice(0, 5)
  ];
}
function solveOptimalHand(hand, levelRank, options) {
  if (hand.length === 0) {
    return {
      combos: [],
      bombs: [],
      multiCombos: [],
      tailCombos: [],
      turns: 0,
      bombValue: 0,
      weakSingles: 0,
      controlScore: 120,
      score: 1600,
      bombCardIds: /* @__PURE__ */ new Set(),
      multiCardIds: /* @__PURE__ */ new Set()
    };
  }
  const bombsOnly = Boolean(options == null ? void 0 : options.bombsOnly);
  const fast = Boolean(options == null ? void 0 : options.fast) && hand.length >= 14;
  const cacheKey = makeCacheKey(hand, levelRank, bombsOnly) + (fast ? ":f" : "");
  const cached = getCachedSolution(cacheKey);
  if (cached) return cached;
  if (hand.length <= 10) {
    const whole = evaluateCombo(hand, levelRank);
    if (whole) {
      const isBomb = whole.bombTier > 0;
      const bv = isBomb ? bombScore(whole, levelRank) : 0;
      const ids = new Set(hand.map((c) => c.id));
      const sol = {
        combos: [whole],
        bombs: isBomb ? [whole] : [],
        multiCombos: !isBomb && hand.length >= 5 ? [whole] : [],
        tailCombos: !isBomb && hand.length < 5 ? [whole] : [],
        turns: 1,
        bombValue: bv,
        weakSingles: 0,
        controlScore: 42 + Math.max(0, bv),
        score: 62 + bv,
        bombCardIds: isBomb ? ids : /* @__PURE__ */ new Set(),
        multiCardIds: !isBomb && hand.length >= 5 ? ids : /* @__PURE__ */ new Set()
      };
      setCachedSolution(cacheKey, sol);
      return sol;
    }
  }
  let initialPool = [...hand];
  const fixedBombs = [];
  const bigJ = initialPool.filter((c) => c.suit === "joker" && c.rank === 16);
  const smallJ = initialPool.filter((c) => c.suit === "joker" && c.rank === 15);
  if (bigJ.length === 2 && smallJ.length === 2) {
    const fj = evaluateCombo([...bigJ, ...smallJ], levelRank);
    fixedBombs.push(fj);
    initialPool = removeByIds(initialPool, fj.cards);
  }
  const allowMulti = !bombsOnly;
  const baseSol = buildSolution(fixedBombs, [], initialPool, levelRank);
  let bestSol = baseSol;
  let frontier = [
    {
      pool: initialPool,
      bombs: fixedBombs,
      multis: [],
      solution: baseSol
    }
  ];
  const MAX_DEPTH = fast ? 4 : 7;
  const BEAM_WIDTH = fast ? 5 : 14;
  const visitedSigs = /* @__PURE__ */ new Set();
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const nextStates = [];
    for (const st of frontier) {
      const rawMoves = generateBranchMoves(st.pool, levelRank, allowMulti);
      if (rawMoves.length === 0) continue;
      const moves = fast ? rawMoves.slice(0, 8) : rawMoves;
      for (const mv of moves) {
        const nextPool = removeByIds(st.pool, mv.cards);
        const nextBombs = [...st.bombs];
        const nextMultis = [...st.multis];
        for (const c of mv.combos) {
          if (c.bombTier > 0) nextBombs.push(c);
          else nextMultis.push(c);
        }
        const remSig = nextPool.map((c) => c.id).sort().join(",") + "|" + nextBombs.length + "|" + nextMultis.length;
        if (visitedSigs.has(remSig)) continue;
        visitedSigs.add(remSig);
        const sol = buildSolution(nextBombs, nextMultis, nextPool, levelRank);
        if (sol.score > bestSol.score) {
          bestSol = sol;
        }
        if (sol.score >= st.solution.score - (fast ? 24 : 32) && nextPool.length >= 4) {
          nextStates.push({
            pool: nextPool,
            bombs: nextBombs,
            multis: nextMultis,
            solution: sol
          });
        }
      }
    }
    if (nextStates.length === 0) break;
    nextStates.sort((a, b) => b.solution.score - a.solution.score);
    frontier = nextStates.slice(0, BEAM_WIDTH);
  }
  setCachedSolution(cacheKey, bestSol);
  return bestSol;
}

// src/shared/botAI.ts
var STRAIGHT_SEQS2 = [
  { ranks: [14, 2, 3, 4, 5], high: 5 },
  { ranks: [2, 3, 4, 5, 6], high: 6 },
  { ranks: [3, 4, 5, 6, 7], high: 7 },
  { ranks: [4, 5, 6, 7, 8], high: 8 },
  { ranks: [5, 6, 7, 8, 9], high: 9 },
  { ranks: [6, 7, 8, 9, 10], high: 10 },
  { ranks: [7, 8, 9, 10, 11], high: 11 },
  { ranks: [8, 9, 10, 11, 12], high: 12 },
  { ranks: [9, 10, 11, 12, 13], high: 13 },
  { ranks: [10, 11, 12, 13, 14], high: 14 }
];
var TUBE_SEQS2 = [
  { ranks: [14, 2, 3], high: 3 },
  { ranks: [2, 3, 4], high: 4 },
  { ranks: [3, 4, 5], high: 5 },
  { ranks: [4, 5, 6], high: 6 },
  { ranks: [5, 6, 7], high: 7 },
  { ranks: [6, 7, 8], high: 8 },
  { ranks: [7, 8, 9], high: 9 },
  { ranks: [8, 9, 10], high: 10 },
  { ranks: [9, 10, 11], high: 11 },
  { ranks: [10, 11, 12], high: 12 },
  { ranks: [11, 12, 13], high: 13 },
  { ranks: [12, 13, 14], high: 14 }
];
var PLATE_SEQS2 = [
  { ranks: [14, 2], high: 2 },
  { ranks: [2, 3], high: 3 },
  { ranks: [3, 4], high: 4 },
  { ranks: [4, 5], high: 5 },
  { ranks: [5, 6], high: 6 },
  { ranks: [6, 7], high: 7 },
  { ranks: [7, 8], high: 8 },
  { ranks: [8, 9], high: 9 },
  { ranks: [9, 10], high: 10 },
  { ranks: [10, 11], high: 11 },
  { ranks: [11, 12], high: 12 },
  { ranks: [12, 13], high: 13 },
  { ranks: [13, 14], high: 14 }
];
function removeCards(hand, toRemove) {
  const removeIds = new Set(toRemove.map((c) => c.id));
  return hand.filter((c) => !removeIds.has(c.id));
}
function usesWildcardCount(cards, levelRank) {
  let n = 0;
  for (const c of cards) {
    if (isWildcard(c, levelRank)) n++;
  }
  return n;
}
function cardSetSignature(cards) {
  return cards.map((c) => c.id).sort().join(",");
}
function buildCardCounter(hand, levelRank, maxOppHand, playedCards, remainingRankCounts) {
  var _a, _b, _c, _d, _e, _f, _g;
  const unseenByRank = {};
  let unseenWilds = 0;
  if (remainingRankCounts) {
    for (let r = 2; r <= 16; r++) {
      unseenByRank[r] = Math.max(0, (_a = remainingRankCounts[r]) != null ? _a : 0);
    }
    const myWilds = usesWildcardCount(hand, levelRank);
    const playedWilds = playedCards ? usesWildcardCount(playedCards, levelRank) : 0;
    unseenWilds = Math.min(
      Math.max(0, 2 - myWilds - playedWilds),
      (_b = unseenByRank[levelRank]) != null ? _b : 0
    );
  } else {
    const seenByRank = {};
    let seenWilds = 0;
    for (const c of playedCards != null ? playedCards : []) {
      seenByRank[c.rank] = ((_c = seenByRank[c.rank]) != null ? _c : 0) + 1;
      if (isWildcard(c, levelRank)) seenWilds++;
    }
    for (const c of hand) {
      seenByRank[c.rank] = ((_d = seenByRank[c.rank]) != null ? _d : 0) + 1;
      if (isWildcard(c, levelRank)) seenWilds++;
    }
    for (let r = 2; r <= 16; r++) {
      const total = r >= 15 ? 2 : 8;
      unseenByRank[r] = Math.max(0, total - ((_e = seenByRank[r]) != null ? _e : 0));
    }
    unseenWilds = Math.max(0, 2 - seenWilds);
  }
  let maxPossibleOppBombTier = 0;
  let clusters4Plus = 0;
  if (maxOppHand >= 4) {
    if (unseenByRank[15] >= 2 && unseenByRank[16] >= 2) {
      maxPossibleOppBombTier = 100;
      clusters4Plus += 1.5;
    }
    for (let r = 2; r <= 14; r++) {
      const cnt = (_f = unseenByRank[r]) != null ? _f : 0;
      const nonWildCnt = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
      const maxLen = Math.min(maxOppHand, nonWildCnt + unseenWilds);
      if (maxLen >= 4) {
        if (maxLen > maxPossibleOppBombTier) maxPossibleOppBombTier = maxLen;
        if (cnt >= 5) clusters4Plus += 0.6;
        else if (cnt >= 4) clusters4Plus += 0.28;
      }
    }
    if (maxOppHand >= 5 && maxPossibleOppBombTier < 5.5) {
      for (const seq of STRAIGHT_SEQS2) {
        let missing = 0;
        for (const r of seq.ranks) {
          if (((_g = unseenByRank[r]) != null ? _g : 0) === 0) missing++;
        }
        if (missing <= unseenWilds) {
          maxPossibleOppBombTier = 5.5;
          break;
        }
      }
    }
  }
  const oppBombDanger = maxOppHand < 4 ? 0 : Math.min(1, clusters4Plus * Math.min(1, maxOppHand / 14) / 3.2);
  return {
    unseenByRank,
    unseenWilds,
    maxOppHand,
    maxPossibleOppBombTier,
    oppBombDanger
  };
}
function isTopControlPlay(combo, counter, levelRank) {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const { unseenByRank, unseenWilds, maxOppHand } = counter;
  if (combo.type === "four_jokers") return true;
  if (combo.bombTier > 0) {
    if (maxOppHand < 4) return true;
    if (combo.bombTier > counter.maxPossibleOppBombTier) return true;
    if (combo.bombTier < counter.maxPossibleOppBombTier) return false;
    if (combo.type === "straight_flush") {
      for (const seq of STRAIGHT_SEQS2) {
        if (seq.high <= combo.primaryRank) continue;
        let missing = 0;
        for (const r of seq.ranks) {
          if (((_a = unseenByRank[r]) != null ? _a : 0) === 0) missing++;
        }
        if (missing <= unseenWilds) return false;
      }
      return true;
    }
    if (combo.type === "bomb") {
      const tier = combo.bombTier;
      for (let r = 2; r <= 14; r++) {
        if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
        const cnt = (_b = unseenByRank[r]) != null ? _b : 0;
        const nonWild = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
        if (nonWild + unseenWilds >= tier) return false;
      }
      return true;
    }
    return false;
  }
  if (maxOppHand < combo.cards.length) return true;
  if (combo.type === "single") {
    for (let r = 2; r <= 16; r++) {
      if (getRankPower(r, levelRank) > combo.primaryRank && ((_c = unseenByRank[r]) != null ? _c : 0) > 0) {
        return false;
      }
    }
    return true;
  }
  if (combo.type === "pair") {
    if (unseenWilds >= 2 && 15 > combo.primaryRank) return false;
    for (let r = 2; r <= 16; r++) {
      if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
      const cnt = (_d = unseenByRank[r]) != null ? _d : 0;
      if (cnt >= 2) return false;
      if (r < 15 && cnt === 1 && unseenWilds >= 1) return false;
    }
    return true;
  }
  if (combo.type === "triple" || combo.type === "full_house") {
    for (let r = 2; r <= 14; r++) {
      if (getRankPower(r, levelRank) <= combo.primaryRank) continue;
      const cnt = (_e = unseenByRank[r]) != null ? _e : 0;
      const nonWild = r === levelRank ? Math.max(0, cnt - unseenWilds) : cnt;
      if (nonWild + unseenWilds >= 3) return false;
    }
    return true;
  }
  if (combo.type === "straight") {
    for (const seq of STRAIGHT_SEQS2) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        if (((_f = unseenByRank[r]) != null ? _f : 0) === 0) missing++;
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }
  if (combo.type === "tube") {
    for (const seq of TUBE_SEQS2) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        missing += Math.max(0, 2 - ((_g = unseenByRank[r]) != null ? _g : 0));
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }
  if (combo.type === "plate") {
    for (const seq of PLATE_SEQS2) {
      if (seq.high <= combo.primaryRank) continue;
      let missing = 0;
      for (const r of seq.ranks) {
        missing += Math.max(0, 3 - ((_h = unseenByRank[r]) != null ? _h : 0));
      }
      if (missing <= unseenWilds) return false;
    }
    return true;
  }
  return false;
}
function inferFromHistory(seat, trickHistory) {
  var _a, _b;
  const oppWeakTypes = /* @__PURE__ */ new Set();
  const teammateLeadTypes = /* @__PURE__ */ new Set();
  if (!trickHistory || trickHistory.length === 0) {
    return { oppWeakTypes, teammateLeadTypes };
  }
  const myTeam = getSeatTeam(seat);
  const teammate = getTeammateSeat(seat);
  let lastPlay = null;
  let consecutivePasses = 0;
  for (const ev of trickHistory) {
    if (ev.type === "play") {
      if (ev.seat === teammate && (!lastPlay || consecutivePasses >= 2) && ev.comboType) {
        teammateLeadTypes.add(ev.comboType);
      }
      lastPlay = ev;
      consecutivePasses = 0;
    } else if (ev.type === "pass") {
      consecutivePasses++;
      if (lastPlay && lastPlay.comboType && ((_a = lastPlay.bombTier) != null ? _a : 0) === 0 && getSeatTeam(ev.seat) !== myTeam && ((_b = lastPlay.primaryRank) != null ? _b : 15) <= 11) {
        oppWeakTypes.add(lastPlay.comboType);
      }
    }
  }
  return { oppWeakTypes, teammateLeadTypes };
}
function evaluateCandidatesMaster(params) {
  var _a, _b, _c, _d, _e;
  const {
    seat,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    remainingRankCounts,
    finishOrder,
    trickHistory,
    useCardCounting
  } = params;
  const isLeading = lastCombo === null || lastComboSeat === seat;
  const target = isLeading ? null : lastCombo;
  const myTeam = getSeatTeam(seat);
  const teammate = getTeammateSeat(seat);
  const nextSeat = (seat + 1) % 4;
  const prevSeat = (seat + 3) % 4;
  const teammateActive = !seatFinished[teammate];
  const teammateCount = teammateActive ? seatCardCounts[teammate] : 0;
  const opp1Active = !seatFinished[nextSeat];
  const opp2Active = !seatFinished[prevSeat];
  const opp1Count = opp1Active ? seatCardCounts[nextSeat] : 99;
  const opp2Count = opp2Active ? seatCardCounts[prevSeat] : 99;
  const minOppCount = Math.min(opp1Count, opp2Count);
  const maxOppHand = Math.max(opp1Active ? opp1Count : 0, opp2Active ? opp2Count : 0);
  const actorCount = !isLeading && lastComboSeat !== null ? seatCardCounts[lastComboSeat] : 99;
  const trickHeldByTeammate = !isLeading && lastComboSeat === teammate;
  let roundState = "all_active";
  if (finishOrder && finishOrder.length > 0) {
    roundState = getSeatTeam(finishOrder[0]) === myTeam ? "ally_first" : "opp_first";
  } else if (!teammateActive) {
    roundState = "ally_first";
  } else if (!opp1Active || !opp2Active) {
    roundState = "opp_first";
  }
  const baseSol = solveOptimalHand(hand, levelRank);
  const counter = buildCardCounter(
    hand,
    levelRank,
    maxOppHand,
    playedCards,
    remainingRankCounts
  );
  const inference = inferFromHistory(seat, trickHistory);
  const isSupportRole = teammateActive && (teammateCount <= 4 || teammateCount <= 6 && baseSol.turns >= 5 && hand.length >= teammateCount + 4 || roundState === "opp_first" && teammateCount <= 6 && hand.length >= teammateCount + 3);
  const isSprintRole = roundState === "ally_first" || baseSol.turns <= 3 || hand.length <= 8 && (!teammateActive || hand.length <= teammateCount) || roundState === "opp_first" && !isSupportRole;
  const targetIsTopControl = target !== null && useCardCounting && isTopControlPlay(target, counter, levelRank);
  const teammateHoldsStrong = trickHeldByTeammate && target !== null && (target.bombTier > 0 || target.cards.length >= 5 || target.type === "single" && target.primaryRank >= 12 || target.type === "pair" && target.primaryRank >= 11 || target.type === "triple" && target.primaryRank >= 10 || teammateCount <= 4 || isSupportRole || !opp1Active || // 下家已经走完，对家稳拿牌权！
  targetIsTopControl);
  const rawCandidates = findBeatingPlays(hand, target, levelRank);
  if (rawCandidates.length === 0) {
    return {
      isLeading,
      trickHeldByTeammate,
      teammateHoldsStrong,
      isSupportRole,
      isSprintRole,
      roundState,
      minOppCount,
      opp1Count,
      actorCount,
      teammateCount,
      teammateActive,
      baseSol,
      counter,
      scored: []
    };
  }
  const plannedNonBombSigs = new Set(
    [...baseSol.multiCombos, ...baseSol.tailCombos].map((c) => cardSetSignature(c.cards))
  );
  const plannedBombSigs = new Set(baseSol.bombs.map((c) => cardSetSignature(c.cards)));
  const rankCounts = /* @__PURE__ */ new Map();
  for (const c of hand) {
    if (!isWildcard(c, levelRank)) {
      rankCounts.set(c.rank, ((_a = rankCounts.get(c.rank)) != null ? _a : 0) + 1);
    }
  }
  const useFastRem = hand.length >= 15 && rawCandidates.length > 14;
  const scoredAll = [];
  const hasLowSingleFeed = baseSol.tailCombos.some(
    (c) => c.type === "single" && c.primaryRank <= 10 && usesWildcardCount(c.cards, levelRank) === 0
  );
  const hasLowPairFeed = baseSol.tailCombos.some(
    (c) => c.type === "pair" && c.primaryRank <= 10 && usesWildcardCount(c.cards, levelRank) === 0
  );
  const fhEvaluatedPerTri = /* @__PURE__ */ new Map();
  const fhPlannedSigs = new Set(
    baseSol.multiCombos.filter((c) => c.type === "full_house").map((c) => cardSetSignature(c.cards))
  );
  for (const cand of rawCandidates) {
    const candSig = cardSetSignature(cand.cards);
    if (isLeading && cand.bombTier > 0 && hand.length >= 14) {
      scoredAll.push({
        combo: cand,
        score: -160 - cand.bombTier * 10,
        reason: "\u70B8\u5F39\u5907\u9009\uFF08\u5EFA\u8BAE\u4FDD\u7559\uFF09",
        breaksOptimalBomb: false,
        breaksNaturalGroup: false,
        wildsUsed: usesWildcardCount(cand.cards, levelRank),
        turnDelta: 1,
        dedupKey: `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`,
        guaranteedWinSteps: 0,
        isTopControl: false,
        isExactPlanned: plannedBombSigs.has(candSig)
      });
      continue;
    }
    if (hand.length >= 14 && cand.bombTier === 0 && baseSol.bombCardIds.size > 0 && cand.cards.some((c) => baseSol.bombCardIds.has(c.id))) {
      scoredAll.push({
        combo: cand,
        score: -210 - cand.primaryRank,
        reason: "\u4F1A\u62C6\u70B8\u5F39/\u540C\u82B1\u987A",
        breaksOptimalBomb: true,
        breaksNaturalGroup: true,
        wildsUsed: usesWildcardCount(cand.cards, levelRank),
        turnDelta: -1,
        dedupKey: `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`,
        guaranteedWinSteps: 0,
        isTopControl: false,
        isExactPlanned: false
      });
      continue;
    }
    if (isLeading && hand.length >= 14 && cand.type === "full_house" && !fhPlannedSigs.has(candSig)) {
      const prevCnt = (_b = fhEvaluatedPerTri.get(cand.primaryRank)) != null ? _b : 0;
      const touchesMulti = cand.cards.some((c) => baseSol.multiCardIds.has(c.id));
      if (prevCnt >= 2 || prevCnt >= 1 && touchesMulti) {
        continue;
      }
      fhEvaluatedPerTri.set(cand.primaryRank, prevCnt + 1);
    }
    const rem = removeCards(hand, cand.cards);
    const isWinNow = rem.length === 0;
    const remSol = isWinNow ? null : solveOptimalHand(rem, levelRank, { fast: useFastRem });
    const wildsUsed = usesWildcardCount(cand.cards, levelRank);
    const isExactPlanned = cand.bombTier > 0 ? plannedBombSigs.has(candSig) : plannedNonBombSigs.has(candSig);
    const bombValueLost = isWinNow ? 0 : cand.bombTier === 0 ? Math.max(0, baseSol.bombValue - remSol.bombValue) : 0;
    const breaksOptimalBomb = cand.bombTier === 0 && bombValueLost >= 16;
    const turnDelta = isWinNow ? baseSol.turns : baseSol.turns - remSol.turns;
    const topControl = useCardCounting && isTopControlPlay(cand, counter, levelRank);
    let guaranteedWinSteps = 0;
    let isBombAnchorBait = false;
    if (isWinNow) {
      guaranteedWinSteps = 1;
    } else if (remSol.turns === 1) {
      const lastPiece = remSol.combos[0];
      if (cand.bombTier > 0 || topControl) {
        guaranteedWinSteps = 2;
      } else if (isLeading && lastPiece && lastPiece.bombTier > 0 && minOppCount > cand.cards.length) {
        guaranteedWinSteps = 2;
        isBombAnchorBait = true;
      }
    } else if (remSol.turns >= 2 && remSol.turns <= 4 && (cand.bombTier > 0 || topControl)) {
      let remControlCount = 0;
      for (const rc of remSol.combos) {
        if (rc.bombTier > 0 || useCardCounting && isTopControlPlay(rc, counter, levelRank)) {
          remControlCount++;
        }
      }
      if (remControlCount >= remSol.turns - 1) {
        guaranteedWinSteps = remSol.turns + 1;
      }
    }
    let breaksNaturalGroup = false;
    if (cand.type === "single" && wildsUsed === 0) {
      const cnt = (_c = rankCounts.get(cand.cards[0].rank)) != null ? _c : 1;
      if (cnt >= 2) breaksNaturalGroup = true;
    } else if (cand.type === "pair") {
      for (const c of cand.cards) {
        if (!isWildcard(c, levelRank) && ((_d = rankCounts.get(c.rank)) != null ? _d : 0) === 3) {
          breaksNaturalGroup = true;
          break;
        }
      }
    }
    let score = 0;
    let reason = "\u63A8\u8350\u51FA\u724C";
    if (guaranteedWinSteps === 1) {
      score = 1e4;
      reason = "\u4E00\u624B\u6E05\u573A\uFF0C\u76F4\u63A5\u8D70\u724C\uFF01";
    } else if (guaranteedWinSteps === 2) {
      if (isBombAnchorBait) {
        const baitBonus = counter.oppBombDanger >= 0.25 ? 25 : -15;
        score = 5400 + baitBonus - cand.primaryRank * 2;
        reason = "\u5148\u8D70\u5C0F\u724C\u8BF1\u654C\uFF0C\u7559\u70B8\u5F39\u7EDD\u6740\u6536\u5C3E\uFF01";
      } else {
        score = 5420 + (cand.bombTier === 0 ? 220 : 0) - cand.bombTier * 8;
        reason = cand.bombTier > 0 ? "\u70B8\u5F39\u62A2\u6743\uFF0C\u4E0B\u8F6E\u4E00\u624B\u6E05\uFF01" : "\u8BB0\u724C\u9876\u5F20\u63A7\u573A\uFF0C\u4E0B\u8F6E\u4E00\u624B\u8D62\uFF01";
      }
    } else if (guaranteedWinSteps >= 3 && (!trickHeldByTeammate || cand.bombTier === 0) && (guaranteedWinSteps === 3 || isSprintRole || minOppCount <= 6 || !isLeading)) {
      score = 4200 - guaranteedWinSteps * 320 + (cand.bombTier === 0 ? 220 : 0) - cand.bombTier * 9;
      reason = cand.bombTier > 0 ? `\u70B8\u5F39\u5F3A\u653B\uFF0C${guaranteedWinSteps}\u624B\u8FDE\u63A7\u5FC5\u80DC\uFF01` : `\u5927\u724C\u8FDE\u63A7\uFF0C${guaranteedWinSteps}\u624B\u6E05\u573A\uFF01`;
    } else {
      score = remSol.score - baseSol.score;
      score += turnDelta * 18;
      score += cand.cards.length * 4.5;
      score -= cand.primaryRank * 1.75;
      if (isExactPlanned && cand.bombTier === 0) {
        score += 20;
      }
      if (breaksOptimalBomb) {
        score -= 185 + bombValueLost;
      }
      if (breaksNaturalGroup) {
        if (cand.type === "single") {
          const cnt = (_e = rankCounts.get(cand.cards[0].rank)) != null ? _e : 2;
          score -= cnt === 2 ? 18 : 30;
        } else {
          score -= 24;
        }
      }
      if (wildsUsed > 0) {
        if (cand.type === "straight_flush" || cand.bombTier >= 6) {
          score += 20;
        } else if (cand.bombTier >= 4) {
          score += actorCount <= 4 || minOppCount <= 4 || remSol.turns <= 2 ? 12 : -26;
        } else if (remSol.turns <= 2) {
          score += 14;
        } else {
          score -= wildsUsed * 52;
        }
      }
      if (isLeading) {
        if (cand.bombTier > 0) {
          score -= 135 + cand.bombTier * 8;
          reason = "\u70B8\u5F39\u5907\u9009\uFF08\u5EFA\u8BAE\u4FDD\u7559\uFF09";
        } else {
          if (cand.cards.length >= 5) {
            const multiTypeBonus = cand.type === "plate" ? 34 : cand.type === "tube" ? 32 : cand.type === "straight" ? 28 : 25;
            score += multiTypeBonus;
            if (cand.primaryRank <= 11) score += 9;
            else if (cand.primaryRank >= 14 && remSol.turns >= 3) score -= 11;
            if (cand.type === "plate") reason = "\u5927\u5E08\u62C6\u724C\xB7\u94A2\u677F\u9AD8\u6548\u6E05\u724C";
            else if (cand.type === "tube") reason = "\u5927\u5E08\u62C6\u724C\xB7\u4E09\u8FDE\u5BF9\u9AD8\u6548\u6E05\u724C";
            else if (cand.type === "straight") reason = "\u5927\u5E08\u62C6\u724C\xB7\u987A\u5B50\u9AD8\u6548\u6E05\u724C";
            else if (cand.type === "full_house") reason = "\u5927\u5E08\u62C6\u724C\xB7\u4E09\u5E26\u4E8C\u987A\u624B\u8D70\u724C";
          } else if (cand.type === "triple") {
            score += 13;
            reason = "\u4E09\u5F20\u6E05\u624B\u724C";
          } else if (cand.type === "pair") {
            score += isExactPlanned ? 14 : 2;
            if (cand.primaryRank >= 15 && remSol.turns >= 3) score -= 18;
            reason = isExactPlanned ? "\u81EA\u7136\u5BF9\u5B50\u7A33\u5065\u8D70\u724C" : "\u62C6\u724C\u51FA\u5BF9";
          } else if (cand.type === "single") {
            if (isExactPlanned && !breaksNaturalGroup && wildsUsed === 0) {
              score += 6;
              reason = "\u51FA\u5B64\u5355\u724C\uFF0C\u4E0D\u62C6\u597D\u724C";
            } else {
              reason = "\u62C6\u724C\u51FA\u5355";
            }
            if (cand.primaryRank >= 15 && remSol.turns >= 3 && opp1Count > 1) {
              score -= cand.primaryRank >= 16 ? 38 : 20;
            }
          }
          if (inference.oppWeakTypes.has(cand.type) && cand.primaryRank <= 12) {
            score += 14;
            if (cand.cards.length >= 2) reason = `\u9488\u5BF9\u5BF9\u624B\u65AD\u95E8\xB7\u9886\u51FA${cand.label.split(" ")[0]}`;
          }
          if (teammateActive && !breaksOptimalBomb && wildsUsed === 0) {
            if (teammateCount === 1 && opp1Count > 1) {
              if (cand.type === "single" && cand.primaryRank <= 12) {
                score += 250 - cand.primaryRank * 5;
                reason = "\u961F\u53CB\u62A5\u5355\uFF0C\u7CBE\u51C6\u9001\u5C0F\u5355\uFF01";
              }
            } else if (teammateCount === 2 && opp1Count > 2) {
              if (cand.type === "pair" && cand.primaryRank <= 12) {
                score += 240 - cand.primaryRank * 5;
                reason = "\u961F\u53CB\u62A5\u53CC\uFF0C\u7CBE\u51C6\u9001\u5C0F\u5BF9\uFF01";
              }
            } else if (teammateCount === 3 && opp1Count > 3) {
              if (cand.type === "triple" && cand.primaryRank <= 12) {
                score += 165 - cand.primaryRank * 4;
                reason = "\u961F\u53CB\u52693\u5F20\uFF0C\u7CBE\u51C6\u9001\u4E09\u5F20\uFF01";
              } else if (cand.type === "pair" && cand.primaryRank <= 9 && turnDelta >= 1) {
                score += 45;
                reason = "\u52A9\u653B\u9001\u5C0F\u5BF9\uFF0C\u52A9\u961F\u53CB\u51B2\u523A";
              }
            } else if (teammateCount === 5 && isSupportRole && opp1Count > 5) {
              if ((cand.type === "full_house" || cand.type === "straight") && cand.primaryRank <= 11) {
                score += 85;
                reason = "\u52A9\u653B\u90015\u5F20\u724C\u578B\uFF0C\u52A9\u961F\u53CB\u4E00\u624B\u6E05\uFF01";
              }
            } else if (isSupportRole) {
              if (inference.teammateLeadTypes.has(cand.type) && cand.primaryRank <= 10 && turnDelta >= 1) {
                score += 32;
                reason = "\u987A\u961F\u53CB\u724C\u8DEF\uFF0C\u7CBE\u51C6\u4F20\u724C";
              } else if (cand.cards.length <= 2 && cand.primaryRank <= 9 && turnDelta >= 1) {
                score += 20;
                reason = "\u52A9\u653B\u63A9\u62A4\uFF0C\u4F20\u5C0F\u724C\u7ED9\u961F\u53CB";
              }
            }
          }
          if (opp1Count === 1) {
            if (cand.type === "single" && !topControl && cand.primaryRank <= 14) {
              score -= 145;
              reason = "\u5371\u9669\uFF1A\u4F1A\u9001\u4E0B\u5BB6\u5355\u5F20\u8D70\u724C";
            } else if (cand.cards.length >= 2) {
              score += 54;
              reason = "\u4E0B\u5BB6\u62A5\u5355\uFF0C\u51FA\u591A\u5F20\u9632\u8D70\u724C\uFF01";
            } else if (cand.type === "single" && (topControl || cand.primaryRank >= 15)) {
              score += 36;
              reason = "\u4E0B\u5BB6\u62A5\u5355\uFF0C\u5927\u5355\u9876\u724C\u5C01\u9501\uFF01";
            }
          } else if (opp1Count === 2) {
            if (cand.type === "pair" && !topControl && cand.primaryRank <= 12) {
              score -= 90;
              reason = "\u5371\u9669\uFF1A\u4F1A\u9001\u4E0B\u5BB6\u5BF9\u5B50\u8D70\u724C";
            } else if (cand.cards.length >= 3) {
              score += 32;
              reason = "\u4E0B\u5BB6\u62A5\u53CC\uFF0C\u51FA\u591A\u5F20\u9632\u8D70\u724C";
            }
          } else if (opp1Count === 3 && cand.type === "triple" && !topControl && cand.primaryRank <= 11) {
            score -= 45;
          }
        }
      } else {
        if (cand.bombTier > 0) {
          if (trickHeldByTeammate) {
            score -= 290;
            reason = "\u4E0D\u70B8\u961F\u53CB\u724C";
          } else {
            const highTierSavePenalty = cand.bombTier >= 6 && minOppCount >= 5 ? 24 : cand.type === "four_jokers" && minOppCount >= 4 ? 32 : 0;
            if (actorCount <= 2) {
              score += 118 - cand.bombTier * 4 - highTierSavePenalty * 0.3;
              reason = "\u51FA\u724C\u5BF9\u624B\u62A5\u5371\uFF0C\u679C\u65AD\u70B8\u5F39\u62E6\u622A\uFF01";
            } else if (actorCount <= 4 && target && (target.cards.length >= 2 || target.primaryRank >= 10)) {
              score += 72 - cand.bombTier * 4 - highTierSavePenalty * 0.5;
              reason = "\u5BF9\u624B\u5FEB\u8D70\u5B8C\uFF0C\u70B8\u5F39\u5F3A\u52BF\u62E6\u622A\uFF01";
            } else if (roundState === "ally_first" && actorCount <= 6) {
              score += 58 - cand.bombTier * 4 - highTierSavePenalty * 0.5;
              reason = "\u51B2\u53CC\u4E0B\u5173\u952E\u624B\uFF0C\u70B8\u5F39\u62A2\u6743\uFF01";
            } else if (roundState === "opp_first" && actorCount <= 5) {
              score += 68 - cand.bombTier * 4 - highTierSavePenalty * 0.4;
              reason = "\u9632\u53CC\u4E0B\u4FDD\u4E8C\u6E38\uFF0C\u679C\u65AD\u70B8\u5F39\u62E6\u622A\uFF01";
            } else if (isSupportRole && teammateCount <= 3 && actorCount <= 7) {
              score += 48 - cand.bombTier * 4;
              reason = "\u70B8\u5F39\u62A4\u822A\uFF0C\u4FDD\u961F\u53CB\u62A2\u5934\u6E38\uFF01";
            } else if (target && target.bombTier > 0 && (actorCount <= 7 || isSprintRole || roundState !== "all_active")) {
              score += 36 - cand.bombTier * 3;
              reason = "\u5927\u70B8\u53CD\u538B\uFF0C\u593A\u56DE\u724C\u6743\uFF01";
            } else if (remSol.turns <= 2 && baseSol.turns <= 4 && target && target.cards.length >= 2) {
              score += 44 - cand.bombTier * 5;
              reason = "\u624B\u724C\u6781\u987A\uFF0C\u70B8\u5F39\u62A2\u6743\u51B2\u523A\uFF01";
            } else {
              score -= 108 + cand.bombTier * 8 + highTierSavePenalty;
              reason = "\u70B8\u5F39\u538B\u724C\uFF08\u5EFA\u8BAE\u5148\u4FDD\u7559\uFF09";
            }
          }
        } else {
          if (turnDelta >= 1 && !breaksOptimalBomb && !breaksNaturalGroup && wildsUsed === 0) {
            score += 34;
            reason = topControl ? "\u4E0D\u62C6\u724C\u578B\xB7\u8BB0\u724C\u9876\u5F20\u7A33\u62FF\u724C\u6743" : "\u4E0D\u62C6\u724C\u578B\uFF0C\u6700\u5C0F\u4EE3\u4EF7\u538B\u724C";
          } else if (!breaksOptimalBomb && wildsUsed === 0) {
            score += turnDelta >= 0 ? 8 : -16;
            reason = turnDelta < 0 ? "\u4F1A\u62C6\u8FDE\u724C\uFF0C\u8C28\u614E\u538B\u724C" : breaksNaturalGroup ? "\u8F7B\u62C6\u5BF9\u5B50/\u4E09\u5F20\u538B\u724C" : "\u7A33\u5065\u538B\u724C";
          } else if (wildsUsed > 0) {
            reason = "\u9700\u52A8\u7528\u9022\u4EBA\u914D";
          } else {
            reason = "\u88AB\u8FEB\u62C6\u70B8\u5F39";
          }
          if (trickHeldByTeammate && !teammateHoldsStrong && opp1Active) {
            const isSmallMatePlay = target !== null && (target.type === "single" && target.primaryRank <= 9 || target.type === "pair" && target.primaryRank <= 8);
            if (isSmallMatePlay && !breaksOptimalBomb && !breaksNaturalGroup && wildsUsed === 0 && turnDelta >= 1 && cand.primaryRank >= 11 && cand.primaryRank <= 15) {
              score += opp1Count <= 7 ? 38 : 20;
              reason = "\u5BF9\u5BB6\u51FA\u5C0F\u724C\uFF0C\u987A\u52BF\u9876\u5927\u9632\u4E0B\u5BB6\uFF01";
            }
          }
          if (opp1Count === 1 && cand.type === "single" && !trickHeldByTeammate) {
            if (topControl || cand.primaryRank >= 14) {
              score += 56;
              reason = "\u4E0B\u5BB6\u62A5\u5355\uFF0C\u5927\u5355\u9876\u724C\u9632\u8D70\u724C\uFF01";
            } else if (cand.primaryRank <= 11) {
              score -= 42;
            }
          } else if (opp1Count === 2 && cand.type === "pair" && !trickHeldByTeammate) {
            if (topControl || cand.primaryRank >= 13) {
              score += 42;
              reason = "\u4E0B\u5BB6\u62A5\u53CC\uFF0C\u5927\u5BF9\u9876\u724C\u9632\u8D70\u724C\uFF01";
            } else if (cand.primaryRank <= 10) {
              score -= 30;
            }
          }
          if (!trickHeldByTeammate && topControl && !breaksOptimalBomb) {
            const canFeedMate = teammateActive && (teammateCount === 1 && opp1Count > 1 && hasLowSingleFeed || teammateCount === 2 && opp1Count > 2 && hasLowPairFeed);
            if (canFeedMate) {
              score += 56;
              reason = "\u8BB0\u724C\u9876\u5F20\u62A2\u6743\uFF0C\u4E0B\u8F6E\u9001\u961F\u53CB\u62A2\u5934\u6E38\uFF01";
            } else if (remSol.multiCombos.length >= 1 || remSol.turns <= 4) {
              score += 22;
              reason = "\u8BB0\u724C\u9876\u5F20\u7A33\u62A2\u724C\u6743\uFF0C\u987A\u52BF\u8D70\u8FDE\u724C\uFF01";
            }
          }
          if (cand.type === "single" && cand.primaryRank >= 16 && target && target.primaryRank <= 11 && actorCount >= 6 && opp1Count >= 4 && !isSprintRole && !(teammateActive && teammateCount <= 2)) {
            score -= 28;
          }
        }
      }
    }
    const dedupKey = `${cand.type}:${cand.cards.length}:${cand.primaryRank}:${cand.bombTier}`;
    scoredAll.push({
      combo: cand,
      score,
      reason,
      breaksOptimalBomb,
      breaksNaturalGroup,
      wildsUsed,
      turnDelta,
      dedupKey,
      guaranteedWinSteps,
      isTopControl: topControl,
      isExactPlanned
    });
  }
  const bestByKey = /* @__PURE__ */ new Map();
  for (const item of scoredAll) {
    const prev = bestByKey.get(item.dedupKey);
    if (!prev || item.score > prev.score) {
      bestByKey.set(item.dedupKey, item);
    }
  }
  let deduped = Array.from(bestByKey.values()).sort((a, b) => b.score - a.score);
  const safe = deduped.filter((d) => !d.breaksOptimalBomb);
  if (safe.length > 0) {
    deduped = safe;
  }
  return {
    isLeading,
    trickHeldByTeammate,
    teammateHoldsStrong,
    isSupportRole,
    isSprintRole,
    roundState,
    minOppCount,
    opp1Count,
    actorCount,
    teammateCount,
    teammateActive,
    baseSol,
    counter,
    scored: deduped
  };
}
function decideBotPlay(ctx) {
  const {
    seat,
    difficulty,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    finishOrder,
    trickHistory
  } = ctx;
  if (hand.length === 0) return null;
  if (difficulty === "easy") {
    const isLeading = lastCombo === null || lastComboSeat === seat;
    const target = isLeading ? null : lastCombo;
    const raw = findBeatingPlays(hand, target, levelRank);
    if (raw.length === 0) return null;
    const winNow = raw.find((c) => c.cards.length === hand.length);
    if (winNow) return winNow;
    const teammate = getTeammateSeat(seat);
    const trickHeldByTeammate = !isLeading && lastComboSeat === teammate;
    if (trickHeldByTeammate && Math.random() < 0.72) {
      return null;
    }
    const nonBombs = raw.filter((c) => c.bombTier === 0);
    if (isLeading) {
      const pool = nonBombs.length > 0 ? nonBombs : raw;
      const slice = pool.slice(0, Math.min(6, pool.length));
      return slice[Math.floor(Math.random() * slice.length)];
    }
    if (nonBombs.length > 0) {
      if (Math.random() < 0.18 && target && target.primaryRank >= 13) return null;
      return nonBombs[Math.floor(Math.random() * Math.min(2, nonBombs.length))];
    }
    const bombs = raw.filter((c) => c.bombTier > 0);
    if (bombs.length > 0 && !trickHeldByTeammate && Math.random() < 0.35) {
      return bombs[0];
    }
    return null;
  }
  const isHard = difficulty === "hard";
  const analysis = evaluateCandidatesMaster({
    seat,
    hand,
    levelRank,
    lastCombo,
    lastComboSeat,
    seatCardCounts,
    seatFinished,
    playedCards,
    finishOrder,
    trickHistory: isHard ? trickHistory : void 0,
    useCardCounting: isHard
  });
  if (analysis.scored.length === 0) return null;
  const best = analysis.scored[0];
  if (best.guaranteedWinSteps === 1) {
    return best.combo;
  }
  if (best.guaranteedWinSteps >= 2 && !(analysis.trickHeldByTeammate && best.combo.bombTier > 0) && !(analysis.trickHeldByTeammate && analysis.teammateCount <= 2 && best.guaranteedWinSteps >= 3)) {
    return best.combo;
  }
  if (analysis.trickHeldByTeammate) {
    if (analysis.teammateHoldsStrong || analysis.isSupportRole) {
      return null;
    }
    const canSmartBlockNextOpp = isHard && analysis.opp1Count < 99 && best.combo.bombTier === 0 && !best.breaksOptimalBomb && !best.breaksNaturalGroup && best.wildsUsed === 0 && best.turnDelta >= 1 && best.combo.primaryRank >= 11 && best.combo.primaryRank <= 15 && (analysis.opp1Count <= 7 || best.score >= 28);
    if (canSmartBlockNextOpp) {
      return best.combo;
    }
    return null;
  }
  if (analysis.isLeading) {
    if (!isHard && analysis.scored.length >= 2) {
      const second = analysis.scored[1];
      if (second.combo.bombTier === 0 && best.score - second.score <= 4 && Math.random() < 0.2) {
        return second.combo;
      }
    }
    return best.combo;
  }
  if (best.combo.bombTier > 0) {
    if (analysis.actorCount <= 2 || analysis.actorCount <= 4 && best.score >= 4 || best.score >= 12) {
      return best.combo;
    }
    return null;
  }
  const urgentBlock = analysis.actorCount <= 2 || analysis.opp1Count === 1 && (lastCombo == null ? void 0 : lastCombo.type) === "single" || analysis.opp1Count === 2 && (lastCombo == null ? void 0 : lastCombo.type) === "pair";
  const passThreshold = urgentBlock ? -95 : analysis.actorCount <= 4 || analysis.roundState !== "all_active" ? -38 : analysis.isSprintRole ? -18 : isHard ? -6 : -12;
  if (best.score >= passThreshold) {
    return best.combo;
  }
  return null;
}
function getSmartHints(ctx) {
  var _a;
  if (ctx.hand.length === 0) return [];
  const analysis = evaluateCandidatesMaster({
    seat: ctx.seat,
    hand: ctx.hand,
    levelRank: ctx.levelRank,
    lastCombo: ctx.lastCombo,
    lastComboSeat: ctx.lastComboSeat,
    seatCardCounts: ctx.seatCardCounts,
    seatFinished: ctx.seatFinished,
    playedCards: ctx.playedCards,
    remainingRankCounts: ctx.remainingRankCounts,
    finishOrder: ctx.finishOrder,
    trickHistory: ctx.trickHistory,
    useCardCounting: true
  });
  if (analysis.scored.length === 0) return [];
  const top = analysis.scored[0];
  const winNow = top.guaranteedWinSteps === 1;
  const forcedWin = top.guaranteedWinSteps >= 2;
  const advisePass = !analysis.isLeading && !winNow && !forcedWin && (analysis.teammateHoldsStrong || analysis.trickHeldByTeammate && top.score < 22 || top.combo.bombTier > 0 && analysis.actorCount > 4 && top.score < 8 || top.score < -14 && analysis.actorCount > 4 && analysis.opp1Count > 2);
  const picked = [];
  const seenTypes = /* @__PURE__ */ new Map();
  for (const item of analysis.scored) {
    if (picked.length >= 8) break;
    if (picked.length >= 2 && item.score < -85 && analysis.isLeading) continue;
    const typeKey = item.combo.bombTier > 0 ? `bomb_${item.combo.bombTier}` : item.combo.type;
    const cnt = (_a = seenTypes.get(typeKey)) != null ? _a : 0;
    if (analysis.isLeading && cnt >= 2 && analysis.scored.length > 6) continue;
    seenTypes.set(typeKey, cnt + 1);
    picked.push(item);
  }
  return picked.map((item, idx) => {
    let reason = item.reason;
    if (idx === 0 && advisePass) {
      if (analysis.teammateHoldsStrong || analysis.trickHeldByTeammate) {
        reason = "\u961F\u53CB\u5DF2\u63A7\u573A\uFF0C\u5EFA\u8BAE\u70B9\u300C\u4E0D\u51FA\u300D\u8BA9\u724C";
      } else if (item.combo.bombTier > 0) {
        reason = "\u5BF9\u624B\u724C\u8FD8\u591A\uFF0C\u5EFA\u8BAE\u7559\u70B8\u5F39\u5148\u8FC7";
      } else {
        reason = "\u538B\u724C\u4F1A\u62C6\u597D\u724C\uFF0C\u5EFA\u8BAE\u5148\u300C\u4E0D\u51FA\u300D\u5FCD\u4E00\u624B";
      }
    }
    return {
      combo: item.combo,
      reason,
      preferPass: advisePass
    };
  });
}
function decideBotTributeCard(hand, levelRank) {
  const eligibleIds = getEligibleTributeCardIds(hand, levelRank);
  if (eligibleIds.length <= 1) return eligibleIds[0];
  const eligibleCards = hand.filter((c) => eligibleIds.includes(c.id));
  let bestId = eligibleCards[0].id;
  let bestScore = -Infinity;
  for (const card of eligibleCards) {
    const rem = removeCards(hand, [card]);
    const sol = solveOptimalHand(rem, levelRank);
    if (sol.score > bestScore) {
      bestScore = sol.score;
      bestId = card.id;
    }
  }
  return bestId;
}
function decideBotReturnCard(hand, levelRank, difficulty) {
  const eligibleIds = getEligibleReturnCardIds(hand, levelRank);
  const eligibleCards = hand.filter((c) => eligibleIds.includes(c.id));
  if (difficulty === "easy") {
    return eligibleCards[Math.floor(Math.random() * eligibleCards.length)].id;
  }
  let bestId = eligibleCards[0].id;
  let bestScore = -Infinity;
  for (const card of eligibleCards) {
    const rem = removeCards(hand, [card]);
    const sol = solveOptimalHand(rem, levelRank);
    const pivotPenalty = card.rank === 5 || card.rank === 10 ? 7.5 : 0;
    const score = sol.score - getCardPower(card, levelRank) * 1.45 - pivotPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestId = card.id;
    }
  }
  return bestId;
}

// src/shared/handGrouping.ts
var AUTO_GROUP_MODES = [
  { mode: "rank", label: "\u6309\u70B9\u6570\u7AD6\u6392", short: "\u70B9\u6570" },
  { mode: "smart_bombs", label: "\u70B8\u5F39\u540C\u82B1\u987A\u6700\u4F18", short: "\u667A\u80FD\u70B8\u5F39" },
  { mode: "smart_combos", label: "\u5927\u5E08\u5168\u5C40\u7406\u724C", short: "\u5927\u5E08\u7406\u724C" },
  { mode: "suit", label: "\u6309\u82B1\u8272\u5206\u5217", short: "\u82B1\u8272" }
];
var NORMAL_SUITS3 = ["hearts", "spades", "diamonds", "clubs"];
var SUIT_LABEL = {
  hearts: "\u2665\u7EA2\u6843",
  spades: "\u2660\u9ED1\u6843",
  diamonds: "\u2666\u65B9\u5757",
  clubs: "\u2663\u6885\u82B1",
  joker: "\u738B\u724C"
};
var STRAIGHT_SEQS3 = [
  [10, 11, 12, 13, 14],
  [9, 10, 11, 12, 13],
  [8, 9, 10, 11, 12],
  [7, 8, 9, 10, 11],
  [6, 7, 8, 9, 10],
  [5, 6, 7, 8, 9],
  [4, 5, 6, 7, 8],
  [3, 4, 5, 6, 7],
  [2, 3, 4, 5, 6],
  [14, 2, 3, 4, 5]
];
function extractFromPool(pool, chosen) {
  const chosenIds = new Set(chosen.map((c) => c.id));
  return pool.filter((c) => !chosenIds.has(c.id));
}
function buildRankMap(cards, levelRank) {
  var _a;
  const wilds = [];
  const byRank = /* @__PURE__ */ new Map();
  for (const c of cards) {
    if (isWildcard(c, levelRank)) {
      wilds.push(c);
    } else {
      const list = (_a = byRank.get(c.rank)) != null ? _a : [];
      list.push(c);
      byRank.set(c.rank, list);
    }
  }
  return { wilds, byRank };
}
function bombBadgeForCount(count) {
  var _a;
  const map = {
    4: "\u56DB\u70B8",
    5: "\u4E94\u70B8",
    6: "\u516D\u70B8",
    7: "\u4E03\u70B8",
    8: "\u516B\u70B8",
    9: "\u4E5D\u70B8",
    10: "\u5341\u70B8"
  };
  return (_a = map[count]) != null ? _a : `${count}\u70B8`;
}
function badgeForCombo(combo) {
  if (combo.type === "four_jokers") return "\u5929\u738B\u70B8";
  if (combo.type === "straight_flush") return "\u540C\u82B1\u987A";
  if (combo.type === "bomb") return bombBadgeForCount(combo.cards.length);
  if (combo.type === "plate") return "\u94A2\u677F";
  if (combo.type === "tube") return "\u4E09\u8FDE\u5BF9";
  if (combo.type === "straight") return "\u987A\u5B50";
  if (combo.type === "full_house") return "\u4E09\u5E26\u4E8C";
  return combo.label.split(" ")[0] || "";
}
function orderCardsInComboColumn(combo, levelRank) {
  var _a, _b, _c;
  const copy = [...combo.cards];
  if (combo.type === "straight" || combo.type === "straight_flush" || combo.type === "tube" || combo.type === "plate") {
    const wilds = copy.filter((c) => isWildcard(c, levelRank));
    const normals = copy.filter((c) => !isWildcard(c, levelRank));
    const isLowAce = combo.type === "straight" || combo.type === "straight_flush" ? combo.primaryRank === 5 : combo.type === "tube" ? combo.primaryRank === 3 : combo.primaryRank === 2;
    const seqLen = combo.type === "plate" ? 2 : combo.type === "tube" ? 3 : 5;
    const perRank = combo.type === "plate" ? 3 : combo.type === "tube" ? 2 : 1;
    const seqRanksDesc = [];
    for (let i = 0; i < seqLen; i++) {
      let r = combo.primaryRank - i;
      if (isLowAce && r === 1) r = 14;
      seqRanksDesc.push(r);
    }
    const byRank = /* @__PURE__ */ new Map();
    for (const c of normals) {
      const list = (_a = byRank.get(c.rank)) != null ? _a : [];
      list.push(c);
      byRank.set(c.rank, list);
    }
    const ordered = [];
    let wIdx = 0;
    for (const r of seqRanksDesc) {
      const list = (_b = byRank.get(r)) != null ? _b : [];
      for (const c of list) ordered.push(c);
      const missing = Math.max(0, perRank - list.length);
      for (let m = 0; m < missing && wIdx < wilds.length; m++) {
        ordered.push(wilds[wIdx++]);
      }
    }
    while (wIdx < wilds.length) ordered.push(wilds[wIdx++]);
    return ordered.length === copy.length ? ordered : copy;
  }
  if (combo.type === "full_house") {
    const counts = /* @__PURE__ */ new Map();
    for (const c of copy) {
      if (!isWildcard(c, levelRank)) {
        counts.set(c.rank, ((_c = counts.get(c.rank)) != null ? _c : 0) + 1);
      }
    }
    copy.sort((a, b) => {
      var _a2, _b2;
      const aIsTri = !isWildcard(a, levelRank) && getCardPower(a, levelRank) === combo.primaryRank;
      const bIsTri = !isWildcard(b, levelRank) && getCardPower(b, levelRank) === combo.primaryRank;
      const aScore = aIsTri ? 3 : isWildcard(a, levelRank) ? 2 : 1;
      const bScore = bIsTri ? 3 : isWildcard(b, levelRank) ? 2 : 1;
      if (aScore !== bScore) return bScore - aScore;
      const ca = (_a2 = counts.get(a.rank)) != null ? _a2 : 0;
      const cb = (_b2 = counts.get(b.rank)) != null ? _b2 : 0;
      if (ca !== cb) return cb - ca;
      return getCardPower(b, levelRank) - getCardPower(a, levelRank);
    });
    return copy;
  }
  return sortHand(copy, levelRank, "rank");
}
function buildRankColumns(cards, levelRank, idPrefix = "rk") {
  var _a;
  if (cards.length === 0) return [];
  const cols = [];
  let pool = [...cards];
  const bigJ = pool.filter((c) => c.suit === "joker" && c.rank === 16);
  const smallJ = pool.filter((c) => c.suit === "joker" && c.rank === 15);
  if (bigJ.length === 2 && smallJ.length === 2) {
    cols.push({
      id: `${idPrefix}_4jokers`,
      badge: "\u5929\u738B\u70B8",
      kind: "bomb",
      cards: [...bigJ, ...smallJ]
    });
    pool = extractFromPool(pool, [...bigJ, ...smallJ]);
  }
  const byRank = /* @__PURE__ */ new Map();
  const wilds = [];
  for (const c of pool) {
    if (isWildcard(c, levelRank)) {
      wilds.push(c);
    } else {
      const list = (_a = byRank.get(c.rank)) != null ? _a : [];
      list.push(c);
      byRank.set(c.rank, list);
    }
  }
  const sortedRanks = Array.from(byRank.keys()).sort(
    (a, b) => getRankPower(b, levelRank) - getRankPower(a, levelRank)
  );
  let wildInserted = false;
  for (const r of sortedRanks) {
    if (!wildInserted && wilds.length > 0 && getRankPower(r, levelRank) <= 15) {
      cols.push({
        id: `${idPrefix}_wild`,
        badge: "\u9022\u4EBA\u914D",
        kind: "rank",
        cards: wilds
      });
      wildInserted = true;
    }
    const list = sortHand(byRank.get(r), levelRank, "rank");
    const isBomb = r < 15 && list.length >= 4;
    cols.push({
      id: `${idPrefix}_r${r}`,
      badge: isBomb ? bombBadgeForCount(list.length) : "",
      kind: isBomb ? "bomb" : "rank",
      cards: list
    });
  }
  if (!wildInserted && wilds.length > 0) {
    cols.push({
      id: `${idPrefix}_wild`,
      badge: "\u9022\u4EBA\u914D",
      kind: "rank",
      cards: wilds
    });
  }
  return cols;
}
function findAllStraightFlushes(hand, levelRank) {
  var _a;
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  const { wilds, byRank } = buildRankMap(hand, levelRank);
  for (const suit of NORMAL_SUITS3) {
    for (const seq of STRAIGHT_SEQS3) {
      const picked = [];
      let missing = 0;
      for (const r of seq) {
        const match = ((_a = byRank.get(r)) != null ? _a : []).find((c) => c.suit === suit);
        if (match) picked.push(match);
        else missing++;
      }
      if (missing <= wilds.length) {
        const full = [...picked, ...wilds.slice(0, missing)];
        const key = `${suit}:${seq.join("-")}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ suit, cards: full, wildsUsed: missing, high: seq[4] });
        }
      }
    }
  }
  results.sort((a, b) => {
    if (a.wildsUsed !== b.wildsUsed) return a.wildsUsed - b.wildsUsed;
    return b.high - a.high;
  });
  return results.map(({ suit, cards }) => ({ suit, cards }));
}
function buildAutoColumns(cards, levelRank, mode) {
  if (cards.length === 0) return [];
  if (mode === "rank") {
    return buildRankColumns(cards, levelRank, "rk");
  }
  if (mode === "suit") {
    const cols = [];
    const jokers = cards.filter((c) => c.suit === "joker").sort((a, b) => b.rank - a.rank);
    const wilds = cards.filter((c) => isWildcard(c, levelRank));
    if (jokers.length > 0) {
      cols.push({ id: "suit_jokers", badge: "\u5927\u5C0F\u738B", kind: "suit", cards: jokers });
    }
    if (wilds.length > 0) {
      cols.push({ id: "suit_wilds", badge: "\u9022\u4EBA\u914D", kind: "suit", cards: wilds });
    }
    for (const s of NORMAL_SUITS3) {
      const sc = cards.filter((c) => c.suit === s && !isWildcard(c, levelRank)).sort((a, b) => b.rank - a.rank);
      if (sc.length > 0) {
        if (sc.length > 6) {
          const mid = Math.ceil(sc.length / 2);
          cols.push({ id: `suit_${s}_1`, badge: SUIT_LABEL[s], kind: "suit", cards: sc.slice(0, mid) });
          cols.push({ id: `suit_${s}_2`, badge: SUIT_LABEL[s], kind: "suit", cards: sc.slice(mid) });
        } else {
          cols.push({ id: `suit_${s}`, badge: SUIT_LABEL[s], kind: "suit", cards: sc });
        }
      }
    }
    return cols;
  }
  const solution = solveOptimalHand(cards, levelRank, {
    bombsOnly: mode === "smart_bombs"
  });
  const leftCols = [];
  let pool = [...cards];
  let idx = 0;
  for (const bomb of solution.bombs) {
    leftCols.push({
      id: `sb_${idx++}`,
      badge: badgeForCombo(bomb),
      kind: "bomb",
      cards: orderCardsInComboColumn(bomb, levelRank)
    });
    pool = extractFromPool(pool, bomb.cards);
  }
  if (mode === "smart_combos") {
    const comboPriority = {
      plate: 4,
      tube: 3,
      straight: 2,
      full_house: 1
    };
    const sortedMultis = [...solution.multiCombos].sort((a, b) => {
      var _a, _b;
      const pa = (_a = comboPriority[a.type]) != null ? _a : 0;
      const pb = (_b = comboPriority[b.type]) != null ? _b : 0;
      if (pa !== pb) return pb - pa;
      return a.primaryRank - b.primaryRank;
    });
    for (const mc of sortedMultis) {
      leftCols.push({
        id: `sc_${idx++}`,
        badge: badgeForCombo(mc),
        kind: "combo",
        cards: orderCardsInComboColumn(mc, levelRank)
      });
      pool = extractFromPool(pool, mc.cards);
    }
  }
  const rightCols = buildRankColumns(pool, levelRank, "rem");
  return [...leftCols, ...rightCols];
}
function buildHandColumns(hand, levelRank, manualColumnIds, autoMode) {
  const cardById = new Map(hand.map((c) => [c.id, c]));
  const usedIds = /* @__PURE__ */ new Set();
  const manualCols = [];
  manualColumnIds.forEach((idList, idx) => {
    const cards = [];
    for (const id of idList) {
      const c = cardById.get(id);
      if (c && !usedIds.has(id)) {
        cards.push(c);
        usedIds.add(id);
      }
    }
    if (cards.length > 0) {
      const combo = evaluateCombo(cards, levelRank);
      const ordered = combo ? orderCardsInComboColumn(combo, levelRank) : [...cards].sort((a, b) => getCardPower(b, levelRank) - getCardPower(a, levelRank));
      const badge = combo ? badgeForCombo(combo) : `\u81EA\u7EC4(${cards.length})`;
      manualCols.push({
        id: `manual_${idx}`,
        badge,
        kind: "manual",
        cards: ordered
      });
    }
  });
  const remaining = hand.filter((c) => !usedIds.has(c.id));
  const autoCols = buildAutoColumns(remaining, levelRank, autoMode);
  return [...manualCols, ...autoCols];
}
function getComboVoiceText(combo) {
  var _a, _b;
  const rankWord = (r) => {
    if (r === 16) return "\u5927\u738B";
    if (r === 15) return "\u5C0F\u738B";
    if (r === 14) return "\u5C16";
    if (r === 13) return "\u8001K";
    if (r === 12) return "\u5708";
    if (r === 11) return "\u94A9";
    return formatRankLabel(r);
  };
  if (combo.type === "four_jokers") return "\u5929\u738B\u70B8\uFF01";
  if (combo.type === "straight_flush") return "\u540C\u82B1\u987A\uFF01";
  if (combo.type === "bomb") return "\u70B8\uFF01";
  if (combo.type === "full_house") return "\u4E09\u5E26\u4E8C";
  if (combo.type === "straight") return "\u987A\u5B50";
  if (combo.type === "tube") return "\u4E09\u8FDE\u5BF9";
  if (combo.type === "plate") return "\u94A2\u677F";
  const sampleRank = (_b = (_a = combo.cards[0]) == null ? void 0 : _a.rank) != null ? _b : 2;
  if (combo.type === "single") {
    if (sampleRank === 16) return "\u5927\u738B";
    if (sampleRank === 15) return "\u5C0F\u738B";
    return rankWord(sampleRank);
  }
  if (combo.type === "pair") {
    return `\u5BF9${rankWord(sampleRank)}`;
  }
  if (combo.type === "triple") {
    return `\u4E09\u4E2A${rankWord(sampleRank)}`;
  }
  return "";
}
